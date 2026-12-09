import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireRole, forbidden } from '@/lib/api-auth';

function safeProvider(p: any) {
  return {
    id: p.id,
    name: p.name,
    email: p.email,
    phone: p.phone,
    role: p.role,
    specialty: p.specialty,
    hospital: p.hospital,
    license_number: p.license_number,
    approval_status: p.approval_status,
    county: p.county,
    sub_county: p.sub_county,
    ward: p.ward,
    photo: p.photo,
    created_at: p.created_at,
  };
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, [
      'clinician', 'provider', 'officer', 'county_officer', 'lab_staff', 'admin',
      'national_admin', 'system_admin', 'super_admin', 'staff',
    ]);
    if (!user) return forbidden();
    const { data, error } = await supabaseAdmin
      .from('providers')
      .select('*')
      .eq('email', user.email)
      .maybeSingle();

    if (error) throw error;
    if (!data) return forbidden();

    return NextResponse.json(safeProvider(data));
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}