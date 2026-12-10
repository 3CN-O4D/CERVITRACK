import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, resolveUserScope, forbidden } from '@/lib/api-auth';
import { appointmentErrorResponse } from '@/lib/appointment-errors';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APPOINTMENT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const APPOINTMENT_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

function isValidAppointmentDate(value: unknown): value is string {
  if (typeof value !== 'string' || !APPOINTMENT_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getRequestUser(request);
    if (!user) return forbidden();
    const body = await request.json();
    const {
      user_id,
      provider_id,
      clinician_id,
      title,
      facility_name,
      facility_location,
      date,
      time,
      notes,
      custom_text,
      status,
    } = body;

    const scopedId = resolveUserScope(user, user_id);
    if (!scopedId) return forbidden();
    if (!isValidAppointmentDate(date)) {
      return NextResponse.json({ error: 'Choose a valid appointment date' }, { status: 400 });
    }
    if (
      time !== undefined &&
      time !== null &&
      time !== '' &&
      (typeof time !== 'string' || !APPOINTMENT_TIME_RE.test(time))
    ) {
      return NextResponse.json({ error: 'Choose a valid appointment time' }, { status: 400 });
    }

    let provider: any = null;
    if (provider_id && UUID_RE.test(String(provider_id))) {
      const { data } = await supabaseAdmin
        .from('providers')
        .select('id, name, email, hospital, county')
        .eq('id', provider_id)
        .maybeSingle();
      provider = data;
    }
    if (!provider) {
      const { data } = await supabaseAdmin
        .from('providers')
        .select('id, name, email, hospital, county')
        .eq('approval_status', 'approved')
        .order('name', { ascending: true })
        .limit(1)
        .maybeSingle();
      provider = data;
    }

    let clinicianUserId: string | null = null;
    if (clinician_id && UUID_RE.test(String(clinician_id))) {
      clinicianUserId = clinician_id;
    } else if (provider?.email) {
      const { data: clinicianUser } = await supabaseAdmin
        .from('users')
        .select('id')
        .ilike('email', provider.email)
        .maybeSingle();
      clinicianUserId = clinicianUser?.id ?? null;
    }

    const allowedStatuses = ['pending', 'upcoming', 'completed', 'cancelled'];
    const appointmentStatus = allowedStatuses.includes(status) ? status : 'upcoming';

    const { data: appointment, error } = await supabaseAdmin
      .from('appointments')
      .insert({
        user_id: scopedId,
        clinician_id: clinicianUserId,
        provider_id: provider?.id ?? null,
        title: title || (provider ? `Appointment with ${provider.name}` : 'Appointment'),
        facility_name: facility_name || provider?.hospital || '',
        facility_location: facility_location || provider?.county || '',
        date,
        time: time || '',
        notes: notes || '',
        custom_text: custom_text || '',
        status: appointmentStatus,
      })
      .select()
      .single();

    if (error) throw error;

    await supabaseAdmin.from('notifications').insert({
      user_id: scopedId,
      title: 'Appointment Booked',
      message: `Your appointment${provider ? ` with ${provider.name}` : ''} on ${date}${time ? ` at ${time}` : ''} has been booked.`,
      type: 'appointment',
      read: false,
    });

    return NextResponse.json(appointment, { status: 201 });
  } catch (error: unknown) {
    return appointmentErrorResponse(error, 'Could not create appointment');
  }
}
