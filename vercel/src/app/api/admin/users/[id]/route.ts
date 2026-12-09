import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireRole, forbidden } from '@/lib/api-auth';

const ADMIN_ROLES = ['admin', 'national_admin', 'system_admin', 'super_admin'];

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireRole(request, ADMIN_ROLES);
    if (!admin) return forbidden();
    const { id } = await params;

    const { data: user, error: userError } = await supabaseAdmin
      .from('users')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (userError) throw userError;
    if (!user) return NextResponse.json({ error: 'Patient not found' }, { status: 404 });

    const [screenings, vaccines, appointments, testResults, labResults, followups] =
      await Promise.all([
        supabaseAdmin.from('screenings').select('*').eq('profile_id', user.id).order('created_at', { ascending: false }),
        supabaseAdmin.from('vaccines').select('*').eq('user_id', user.id).order('date', { ascending: false }),
        supabaseAdmin.from('appointments').select('*').eq('user_id', user.id).order('date', { ascending: false }),
        supabaseAdmin.from('test_results').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabaseAdmin.from('lab_results').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabaseAdmin.from('followups').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
      ]);

    for (const result of [screenings, vaccines, appointments, testResults, labResults, followups]) {
      if (result.error) throw result.error;
    }

    return NextResponse.json({
      ...user,
      screenings: screenings.data || [],
      vaccines: vaccines.data || [],
      appointments: appointments.data || [],
      test_results: testResults.data || [],
      lab_results: labResults.data || [],
      followups: followups.data || [],
    });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
