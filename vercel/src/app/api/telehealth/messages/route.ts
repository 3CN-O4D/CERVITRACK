import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, requireRole, hasConsentGrant, forbidden } from '@/lib/api-auth';

export async function GET(request: NextRequest) {
  try {
    const user = await getRequestUser(request);
    if (!user) return forbidden();
    const user_id = request.nextUrl.searchParams.get('user_id');

    if (!user_id) {
      return NextResponse.json({ error: 'user_id required' }, { status: 400 });
    }
    if (user.role === 'patient') {
      if (user_id !== user.userId) return forbidden();
    } else {
      const staff = await requireRole(request, [
        'clinician', 'provider', 'officer', 'county_officer', 'lab_staff', 'admin',
        'national_admin', 'system_admin', 'super_admin', 'staff',
      ]);
      if (!staff || !(await hasConsentGrant(user_id, staff.userId))) return forbidden();
    }

    const { data, error } = await supabaseAdmin
      .from('messages')
      .select('*')
      .eq('user_id', user_id)
      .order('created_at', { ascending: true });

    if (error) throw error;

    return NextResponse.json(data, { status: 200 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}
