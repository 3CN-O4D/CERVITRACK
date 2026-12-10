import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, ownsAppointment, forbidden } from '@/lib/api-auth';
import { getOrCreateChatContact } from '@/lib/chat-contacts';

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

    try {
      const { data: clinician, error: clinicianError } = await supabaseAdmin
        .from('users')
        .select('id, name, role')
        .eq('id', user.userId)
        .maybeSingle();
      if (clinicianError) throw clinicianError;
      if (!clinician) throw new Error('Clinician account not found');

      const contact = await getOrCreateChatContact({
        userId: clinician.id,
        name: clinician.name || '',
        role: clinician.role || 'clinician',
      });
      const { data: existingConversation, error: conversationLookupError } = await supabaseAdmin
        .from('chat_conversations')
        .select('id')
        .eq('user_id', appt.user_id)
        .eq('contact_id', contact.id)
        .maybeSingle();
      if (conversationLookupError) throw conversationLookupError;
      if (!existingConversation) {
        const { error: conversationError } = await supabaseAdmin
          .from('chat_conversations')
          .insert({
            user_id: appt.user_id,
            contact_id: contact.id,
            contact_name: contact.name,
            contact_role: contact.role,
            online: contact.online,
            last_message: '',
            last_time: new Date().toISOString(),
            unread: 0,
          });
        if (conversationError) throw conversationError;
      }
    } catch (chatError) {
      console.warn('chat conversation setup failed', chatError instanceof Error ? chatError.message : chatError);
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
