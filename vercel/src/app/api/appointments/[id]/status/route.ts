import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, ownsAppointment, forbidden } from '@/lib/api-auth';

const VALID_STATUSES = ['upcoming', 'completed', 'cancelled', 'denied'];

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getRequestUser(request);
    if (!user) return forbidden();
    const { id } = await params;
    if (!/^\d+$/.test(id)) {
      return NextResponse.json({ error: 'Invalid appointment' }, { status: 400 });
    }
    const body = await request.json();
    const { status } = body;

    if (!VALID_STATUSES.includes(status)) {
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
    }

    const { data: existing, error: lookupError } = await supabaseAdmin
      .from('appointments')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing) return NextResponse.json({ error: 'Appointment not found' }, { status: 404 });
    if (!await ownsAppointment(user, existing)) return forbidden();

    if (status === 'denied' && (user.role === 'patient' || existing.status !== 'pending')) {
      return NextResponse.json({ error: 'Only assigned clinicians can deny pending appointments' }, { status: 409 });
    }
    if (status === 'cancelled' && !['pending', 'upcoming'].includes(existing.status)) {
      return NextResponse.json({ error: 'Only pending or upcoming appointments can be cancelled' }, { status: 409 });
    }
    if (status === 'completed' && (user.role === 'patient' || existing.status !== 'upcoming')) {
      return NextResponse.json({ error: 'Only assigned clinicians can complete upcoming appointments' }, { status: 409 });
    }
    if (status === 'upcoming' && (user.role === 'patient' || existing.status !== 'pending')) {
      return NextResponse.json({ error: 'Only assigned clinicians can confirm pending appointments' }, { status: 409 });
    }

    let notificationRecipientId = existing.user_id;
    let notificationTitle = status === 'denied' ? 'Appointment Declined' : 'Appointment Cancelled';
    let notificationMessage = status === 'denied'
      ? `Your appointment request for ${existing.date} at ${existing.time} was declined by the clinician.`
      : `Your appointment for ${existing.date} at ${existing.time} was cancelled by the clinician.`;

    if (status === 'cancelled' && user.role === 'patient') {
      notificationRecipientId = existing.clinician_id || existing.granted_clinician_id || '';
      notificationTitle = 'Patient Cancelled Appointment';
      notificationMessage = `The patient cancelled the appointment scheduled for ${existing.date} at ${existing.time}.`;
      if (!notificationRecipientId && existing.provider_id) {
        const { data: provider, error: providerError } = await supabaseAdmin
          .from('providers')
          .select('email')
          .eq('id', existing.provider_id)
          .maybeSingle();
        if (providerError) throw providerError;
        if (provider?.email) {
          const { data: providerUser, error: userError } = await supabaseAdmin
            .from('users')
            .select('id')
            .ilike('email', provider.email)
            .maybeSingle();
          if (userError) throw userError;
          notificationRecipientId = providerUser?.id || '';
        }
      }
    }

    const { data: appointment, error } = await supabaseAdmin
      .from('appointments')
      .update({ status })
      .eq('id', id)
      .eq('status', existing.status)
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!appointment) {
      return NextResponse.json({ error: 'Appointment was already updated' }, { status: 409 });
    }

    if (status === 'denied' || status === 'cancelled') {
      if (notificationRecipientId) {
        const { error: notificationError } = await supabaseAdmin.from('notifications').insert({
          user_id: notificationRecipientId,
          title: notificationTitle,
          message: notificationMessage,
          type: 'appointment',
          read: false,
          action_url: user.role === 'patient' ? '/workspace' : '/patient/appointments',
        });
        if (notificationError) console.warn('appointment status notification failed', notificationError.message);
      }
    }

    return NextResponse.json(appointment, { status: 200 });
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to update appointment' }, { status: 400 });
  }
}
