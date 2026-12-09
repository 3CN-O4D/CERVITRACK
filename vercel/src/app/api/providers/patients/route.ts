import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireRole, forbidden } from '@/lib/api-auth';

const STAFF_ROLES = [
  'clinician', 'provider', 'officer', 'county_officer', 'lab_staff', 'admin',
  'national_admin', 'system_admin', 'super_admin', 'staff',
];

export async function GET(request: NextRequest) {
  try {
    const staff = await requireRole(request, STAFF_ROLES);
    if (!staff) return forbidden();

    const search = request.nextUrl.searchParams.get('search')?.trim();

    const { data: grants, error: grantsError } = await supabaseAdmin
      .from('consent_grants')
      .select('patient_id')
      .eq('staff_id', staff.userId)
      .eq('status', 'granted');
    if (grantsError) throw grantsError;

    const patientIds = [...new Set((grants || []).map((grant) => grant.patient_id))];
    if (patientIds.length === 0) return NextResponse.json([]);

    let query = supabaseAdmin
      .from('users')
      .select('id, patient_id, name, phone, county, birth_date, created_at')
      .eq('role', 'patient')
      .in('id', patientIds);

    if (search) {
      const safeSearch = search.replace(/[,%()]/g, '');
      query = query.or(`name.ilike.%${safeSearch}%,patient_id.ilike.%${safeSearch}%`);
    }

    const { data, error } = await query.order('name', { ascending: true });
    if (error) throw error;
    const patients = data || [];
    if (patients.length === 0) return NextResponse.json([]);

    const { data: screenings, error: screeningsError } = await supabaseAdmin
      .from('screenings')
      .select('profile_id, verdict, risk_tier, created_at')
      .in('profile_id', patients.map((patient) => patient.id))
      .order('created_at', { ascending: false });
    if (screeningsError) throw screeningsError;

    const latestByPatient = new Map<
      string,
      NonNullable<typeof screenings>[number]
    >();
    for (const screening of screenings || []) {
      if (!latestByPatient.has(screening.profile_id)) {
        latestByPatient.set(screening.profile_id, screening);
      }
    }

    return NextResponse.json(patients.map((patient) => {
      const latest = latestByPatient.get(patient.id);
      return {
        ...patient,
        risk_tier: latest?.risk_tier || 'low',
        last_screening: latest?.created_at || null,
        latest_screening: latest || null,
      };
    }));
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}