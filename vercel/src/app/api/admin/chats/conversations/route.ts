import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, requireRole, hasConsentGrant, forbidden } from '@/lib/api-auth';

const STAFF_ROLES = [
  'clinician', 'officer', 'county_officer', 'lab_staff', 'admin',
  'national_admin', 'system_admin', 'super_admin', 'staff',
];

export async function GET(request: NextRequest) {
  try {
    const user = await getRequestUser(request);
    if (!user) return forbidden();

    const { data: contacts, error: contactsErr } = await supabaseAdmin
      .from('chat_contacts')
      .select('id, user_id, name, role, specialty, hospital, online')
      .not('user_id', 'is', null);

    if (contactsErr) throw contactsErr;

    const { data: grants, error: grantsErr } = await supabaseAdmin
      .from('consent_grants')
      .select('patient_id')
      .eq('staff_id', user.userId)
      .eq('status', 'granted');

    if (grantsErr) throw grantsErr;
    const granted = new Set((grants || []).map((g) => g.patient_id));
    const myContactIds = new Set(
      (contacts || []).filter((c) => c.user_id === user.userId).map((c) => c.id)
    );

    const { data: conversations, error: convErr } = await supabaseAdmin
      .from('chat_conversations')
      .select('*, users:user_id(name)')
      .order('last_time', { ascending: false });

    if (convErr) throw convErr;

    const scoped = (conversations || []).filter(
      (c) => granted.has(c.user_id) || myContactIds.has(c.contact_id)
    );

    return NextResponse.json({
      contacts: contacts || [],
      conversations: scoped,
    });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const staff = await requireRole(request, STAFF_ROLES);
    if (!staff) return forbidden();

    const { user_id, contact_id } = await request.json();
    if (!user_id || !contact_id) {
      return NextResponse.json({ error: 'user_id and contact_id are required' }, { status: 400 });
    }

    const { data: patient, error: patientError } = await supabaseAdmin
      .from('users')
      .select('id')
      .eq('id', user_id)
      .eq('role', 'patient')
      .maybeSingle();
    if (patientError) throw patientError;
    if (!patient) return NextResponse.json({ error: 'Patient not found' }, { status: 404 });

    const { data: contact, error: contactError } = await supabaseAdmin
      .from('chat_contacts')
      .select('id, user_id, name, role, online')
      .eq('id', contact_id)
      .maybeSingle();
    if (contactError) throw contactError;
    if (!contact) return NextResponse.json({ error: 'Contact not found' }, { status: 404 });

    const hasGrant = await hasConsentGrant(patient.id, staff.userId);
    if (!hasGrant && contact.user_id !== staff.userId) return forbidden();

    const { data: existing, error: existingError } = await supabaseAdmin
      .from('chat_conversations')
      .select('*')
      .eq('user_id', patient.id)
      .eq('contact_id', contact.id)
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing) return NextResponse.json(existing);

    const { data, error } = await supabaseAdmin
      .from('chat_conversations')
      .insert({
        user_id: patient.id,
        contact_id: contact.id,
        contact_name: contact.name,
        contact_role: contact.role,
        online: contact.online,
        last_message: '',
        last_time: new Date().toISOString(),
        unread: 0,
      })
      .select()
      .single();
    if (error) throw error;
    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
