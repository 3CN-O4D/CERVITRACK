import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, ownsAppointment, forbidden } from '@/lib/api-auth';

const APPOINTMENT_ID_RE = /^\d+$/;

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getRequestUser(request);
    if (!user) return forbidden();

    const { id } = await params;
    if (!APPOINTMENT_ID_RE.test(id)) {
      return NextResponse.json({ error: 'Invalid appointment' }, { status: 400 });
    }

    if (user.role === 'patient') return forbidden();

    const body = await request.json();
    const { date, time, reminder_phone, message } = body;

    const { data: appt, error } = await supabaseAdmin
      .from('appointments')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error || !appt) {
      return NextResponse.json({ error: 'Appointment not found' }, { status: 404 });
    }

    if (!await ownsAppointment(user, appt)) return forbidden();
    if (appt.status !== 'pending') {
      return NextResponse.json({ error: 'Only pending appointments can be approved' }, { status: 409 });
    }

    const updates: any = {
      status: 'upcoming',
      granted_clinician_id: user.userId,
      updated_at: new Date().toISOString(),
    };
    if (date) updates.date = date;
    if (time) updates.time = time;

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('appointments')
      .update(updates)
      .eq('id', id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();
    if (updErr) throw updErr;
    if (!updated) {
      return NextResponse.json({ error: 'Appointment was already updated' }, { status: 409 });
    }

    // Notify the patient that their date/time is confirmed and hand them the
    // clinician's chat contact so they can message with follow-up questions.
    const patientMessage = message ||
      `Your appointment has been accepted for ${date || appt.date} at ${time || appt.time}. Your clinician will reach out by phone (${reminder_phone || appt.reminder_phone || 'your phone on file'}).`;
    const { error: notificationError } = await supabaseAdmin.from('notifications').insert({
      user_id: appt.user_id,
      title: 'Appointment Accepted',
      message: patientMessage,
      type: 'appointment',
      read: false,
      action_url: `/patient/messages`,
    });
    if (notificationError) console.warn('appointment acceptance notification failed', notificationError.message);

    // Attach the clinician's chat contact to the patient so the conversation
    // thread is discoverable in their messages screen.
    const { error: contactErr } = await supabaseAdmin
      .from('chat_contacts')
      .upsert({
        user_id: appt.user_id,
        contact_id: user.userId,
        provider_id: appt.provider_id,
        last_message: `Appointment confirmed for ${date || appt.date}`,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,contact_id' });
    if (contactErr) {
      console.warn('chat contact upsert failed', contactErr.message);
    }

    // Store any phone/reminder details provided during acceptance.
    if (reminder_phone) {
      await supabaseAdmin
        .from('appointments')
        .update({ reminder_phone })
        .eq('id', id);
    }

    return NextResponse.json({ ok: true, status: 'upcoming' }, { status: 200 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}
