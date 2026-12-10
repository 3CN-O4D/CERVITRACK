import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, resolveUserScope, forbidden } from '@/lib/api-auth';
import { appointmentErrorResponse } from '@/lib/appointment-errors';
const UUID_RE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const APPOINTMENT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const APPOINTMENT_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

async function resolveClinicianUserId(provider: any): Promise<string | null> {
  const email = provider?.email;
  if (!email) return null;
  const { data } = await supabaseAdmin
    .from('users')
    .select('id')
    .ilike('email', email)
    .maybeSingle();
  return data?.id ?? null;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getRequestUser(request);
    if (!user) return forbidden();

    const body = await request.json();
    const { user_id: claimed, provider_id, date, time, title: requestedTitle, notes, custom_text, method, reminder_phone } = body;

    const scopedId = resolveUserScope(user, claimed);
    if (!scopedId) return forbidden();

    if (
      typeof date !== 'string' ||
      !APPOINTMENT_DATE_RE.test(date) ||
      Number.isNaN(new Date(`${date}T00:00:00.000Z`).getTime()) ||
      new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date ||
      typeof time !== 'string' ||
      !APPOINTMENT_TIME_RE.test(time)
    ) {
      return NextResponse.json({ error: 'Choose a valid date and time' }, { status: 400 });
    }

    let provider: any = null;
    if (provider_id && UUID_RE.test(String(provider_id))) {
      const { data, error: providerError } = await supabaseAdmin
        .from('providers')
        .select('id, name, email, hospital, county')
        .eq('id', provider_id)
        .maybeSingle();
      if (providerError) throw providerError;
      provider = data;
    }

    // "Any available" — pick a provider near the patient's county so the
    // request is routable instead of dead-ending with a null provider.
    if (!provider && method === 'next_available') {
      const { data: patientRow } = await supabaseAdmin
        .from('users')
        .select('county')
        .eq('id', scopedId)
        .maybeSingle();
      const base = supabaseAdmin
        .from('providers')
        .select('id, name, email, hospital, county')
        .eq('approval_status', 'approved');
      const q = patientRow?.county ? base.eq('county', patientRow.county) : base;
      const { data } = await q.order('name', { ascending: true }).limit(1).maybeSingle();
      provider = data || null;
      if (!provider) {
        const { data: fallback } = await supabaseAdmin
          .from('providers')
          .select('id, name, email, hospital, county')
          .eq('approval_status', 'approved')
          .order('name', { ascending: true })
          .limit(1)
          .maybeSingle();
        provider = fallback;
      }
    }

    if (user.role === 'patient' && !provider) {
      return NextResponse.json(
        { error: method === 'next_available' ? 'No approved clinicians are available yet' : 'Select a valid clinician' },
        { status: 400 },
      );
    }

    const clinicianUserId = await resolveClinicianUserId(provider) ||
      (['clinician', 'provider'].includes(user.role) ? user.userId : null);
    const { data: patient } = await supabaseAdmin
      .from('users')
      .select('name')
      .eq('id', scopedId)
      .maybeSingle();

    const title = requestedTitle || (provider?.name ? 'Appointment with ' + provider.name : 'Appointment');

    const { data, error } = await supabaseAdmin
      .from('appointments')
      .insert({
        user_id: scopedId,
        clinician_id: clinicianUserId,
        provider_id: provider?.id ?? null,
        title,
        facility_name: provider?.hospital ?? '',
        facility_location: provider?.county ?? '',
        date,
        time,
        notes: notes || '',
        custom_text: (custom_text || '') + ' | method:' + (method || 'doctor'),
        reminder_phone: reminder_phone || '',
        status: user.role === 'patient' ? 'pending' : 'upcoming',
      })
      .select()
      .single();

    if (error) throw error;

    await supabaseAdmin.from('notifications').insert({
      user_id: scopedId,
      title: user.role === 'patient' ? 'Appointment Requested' : 'Appointment Booked',
      message: user.role === 'patient'
        ? `Your appointment request for ${date} at ${time} has been sent.`
        : `Your appointment with ${provider?.name || 'your clinician'} is booked for ${date} at ${time}.`,
      type: 'appointment',
      read: false,
    });

    if (clinicianUserId && clinicianUserId !== user.userId) {
      await supabaseAdmin.from('notifications').insert({
        user_id: clinicianUserId,
        title: 'New Appointment Request',
        message: `${patient?.name || 'A patient'} requested an appointment on ${date} at ${time}.`,
        type: 'appointment',
        read: false,
      });
    }

    return NextResponse.json(data, { status: 201 });
  } catch (error: unknown) {
    return appointmentErrorResponse(error, 'Could not create appointment');
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getRequestUser(request);
    if (!user) return forbidden();
    const params = request.nextUrl.searchParams;
    const claimed = params.get('user_id');
    const providerId = params.get('provider_id');

    // Staff viewing appointments assigned to their provider record.
    if (user.role !== 'patient' && !claimed) {
      const { data: providers, error: providerError } = await supabaseAdmin
        .from('providers')
        .select('id, name')
        .ilike('email', user.email);
      if (providerError) throw providerError;
      const providerIds = (providers || []).map((provider) => provider.id);
      if (providerId && !providerIds.includes(providerId)) {
        return NextResponse.json({ error: 'Provider not found for this account' }, { status: 403 });
      }
      const conditions = [
        `clinician_id.eq.${user.userId}`,
        `granted_clinician_id.eq.${user.userId}`,
        ...providerIds.map((id) => `provider_id.eq.${id}`),
      ];
      const { data, error } = await supabaseAdmin
        .from('appointments')
        .select('*, users:user_id(name, patient_id)')
        .or(conditions.join(','))
        .order('date', { ascending: false });
      let assignedAppointments = data || [];
      if (error) {
        console.warn('Appointment query with grants failed; retrying with direct assignments', error.message);
        const directConditions = [
          `clinician_id.eq.${user.userId}`,
          ...providerIds.map((id) => `provider_id.eq.${id}`),
        ];
        const { data: directData, error: directError } = await supabaseAdmin
          .from('appointments')
          .select('*, users:user_id(name, patient_id)')
          .or(directConditions.join(','))
          .order('date', { ascending: false });
        if (directError) throw directError;
        assignedAppointments = directData || [];
      }

      const providerNames = new Set((providers || []).map((provider) => `Appointment with ${provider.name}`.trim().toLowerCase()));
      if (providerNames.size) {
        const { data: legacyAppointments, error: legacyError } = await supabaseAdmin
          .from('appointments')
          .select('*, users:user_id(name, patient_id)')
          .is('clinician_id', null)
          .is('provider_id', null)
          .eq('status', 'pending');
        if (legacyError) throw legacyError;
        assignedAppointments = [
          ...assignedAppointments,
          ...(legacyAppointments || []).filter((appointment) => providerNames.has((appointment.title || '').trim().toLowerCase())),
        ];
      }

      const uniqueAppointments = Array.from(
        new Map(assignedAppointments.map((appointment) => [appointment.id, appointment])).values()
      );
      return NextResponse.json(uniqueAppointments.map((appointment) => ({
        ...appointment,
        patient_name: appointment.users?.name || '',
        patient_id: appointment.users?.patient_id || '',
      })), { status: 200 });
    }

    const scopedId = resolveUserScope(user, claimed);
    if (!scopedId) return forbidden();

    const { data, error } = await supabaseAdmin
      .from('appointments')
      .select('*, users:user_id(name, patient_id)')
      .eq('user_id', scopedId)
      .order('date', { ascending: false });

    if (error) throw error;

    return NextResponse.json((data || []).map((appointment) => ({
      ...appointment,
      patient_name: appointment.users?.name || '',
      patient_id: appointment.users?.patient_id || '',
    })), { status: 200 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}
