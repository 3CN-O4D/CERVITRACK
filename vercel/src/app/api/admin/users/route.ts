import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { forbidden, requireRole } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(request, [
      'admin',
      'national_admin',
      'system_admin',
      'county_admin',
    ]);
    if (!user) return forbidden();

    const county = request.nextUrl.searchParams.get('county');
    let query = supabaseAdmin.from('users').select('*').order('created_at', { ascending: false });
    if (user.role === 'county_admin') {
      const { data: profile, error: profileError } = await supabaseAdmin
        .from('users')
        .select('county')
        .eq('id', user.userId)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile?.county) return forbidden();
      query = query.eq('county', profile.county);
    } else if (county) {
      query = query.eq('county', county);
    }

    const { data: users, error } = await query;

    if (error) throw error;

    const result = [];
    for (const user of users || []) {
      const { data: latest } = await supabaseAdmin
        .from('screenings')
        .select('verdict, risk_tier, created_at')
        .eq('profile_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      result.push({ ...user, latest_screening: latest || null });
    }

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireRole(request, ['admin', 'national_admin', 'system_admin', 'super_admin']);
    if (!admin) return forbidden();

    const body = await request.json();
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const county = typeof body.county === 'string' ? body.county.trim() : '';
    const role = typeof body.role === 'string' ? body.role : '';
    const allowedRoles = [
      'patient',
      'lab_technician',
      'clinician',
      'provider',
      'facility_admin',
      'county_admin',
      'national_admin',
      'system_admin',
      'admin',
    ];

    if (!name || !email || !password || !role) {
      return NextResponse.json({ error: 'Name, email, password, and role are required.' }, { status: 400 });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }
    if (password.length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
    }
    if (!allowedRoles.includes(role)) {
      return NextResponse.json({ error: 'Select a valid account role.' }, { status: 400 });
    }

    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      phone: phone || undefined,
      user_metadata: { name, role },
    });
    if (authError) {
      return NextResponse.json({ error: authError.message }, { status: 400 });
    }

    const { error: profileError } = await supabaseAdmin.from('users').insert({
      id: authData.user.id,
      name,
      email,
      phone: phone || null,
      county: county || null,
      role,
    });
    if (profileError) {
      const { error: rollbackError } = await supabaseAdmin.auth.admin.deleteUser(authData.user.id);
      if (rollbackError) console.error('Failed to remove auth user after profile creation failed', rollbackError);
      return NextResponse.json({ error: profileError.message }, { status: 500 });
    }

    return NextResponse.json({
      user: { id: authData.user.id, name, email, phone, county, role },
    }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
