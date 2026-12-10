import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireRole, forbidden } from '@/lib/api-auth';

const ADMIN_ROLES = ['admin', 'national_admin', 'system_admin', 'super_admin'];

export async function GET(request: NextRequest) {
  try {
    const admin = await requireRole(request, ADMIN_ROLES);
    if (!admin) return forbidden();

    const { data, error } = await supabaseAdmin
      .from('appointments')
      .select('*, users:user_id(name, email)')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return NextResponse.json((data || []).map((appointment) => ({
      ...appointment,
      patient_name: appointment.users?.name || '',
      patient_email: appointment.users?.email || '',
      facility: appointment.facility_name || appointment.facility || '',
    })));
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireRole(request, ADMIN_ROLES);
    if (!admin) return forbidden();

    const { user_id, title, facility, date, notes } = await request.json();
    if (!user_id || !title || !date) {
      return NextResponse.json(
        { error: 'user_id, title, and date are required' },
        { status: 400 }
      );
    }

    const { data: patient, error: patientError } = await supabaseAdmin
      .from('users')
      .select('id')
      .eq('id', user_id)
      .eq('role', 'patient')
      .maybeSingle();
    if (patientError) throw patientError;
    if (!patient) return NextResponse.json({ error: 'Patient not found' }, { status: 404 });

    const { data, error } = await supabaseAdmin
      .from('appointments')
      .insert({
        user_id,
        title,
        facility: facility || null,
        date,
        notes: notes || null,
        status: 'upcoming',
      })
      .select()
      .single();
    if (error) throw error;
    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
