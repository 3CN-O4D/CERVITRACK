import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, resolveUserScope, forbidden } from '@/lib/api-auth';

export async function GET(req: NextRequest) {
  try {
    const user = await getRequestUser(req);
    if (!user) return forbidden();
    const { searchParams } = new URL(req.url);
    const claimed = searchParams.get('profile_id');
    let profileIds: string[];

    if (['clinician', 'provider', 'doctor', 'nurse'].includes(user.role)) {
      const { data: grants, error: grantsError } = await supabaseAdmin
        .from('consent_grants')
        .select('patient_id')
        .eq('staff_id', user.userId)
        .eq('status', 'granted');
      if (grantsError) throw grantsError;

      const grantedPatientIds = [...new Set((grants || []).map((grant) => grant.patient_id))];
      profileIds = claimed
        ? (grantedPatientIds.includes(claimed) ? [claimed] : [])
        : grantedPatientIds;

      const createdByUserQuery = supabaseAdmin
        .from('screenings')
        .select('*, users:profile_id(name, email)')
        .eq('user_id', user.userId);
      if (claimed) createdByUserQuery.eq('profile_id', claimed);

      const [createdByUserResult, grantedResult] = await Promise.all([
        createdByUserQuery.order('created_at', { ascending: false }),
        profileIds.length
          ? supabaseAdmin
              .from('screenings')
              .select('*, users:profile_id(name, email)')
              .in('profile_id', profileIds)
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (createdByUserResult.error) throw createdByUserResult.error;
      if (grantedResult.error) throw grantedResult.error;
      if (claimed && !profileIds.length && !createdByUserResult.data?.length) return forbidden();

      const screeningsById = new Map(
        [...(grantedResult.data || []), ...(createdByUserResult.data || [])].map((screening: any) => [screening.id, screening])
      );
      const data = [...screeningsById.values()].sort(
        (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      return NextResponse.json({
        screenings: data.map((s: any) => ({
          ...s,
          patient_name: s.users?.name || '',
          patient_email: s.users?.email || '',
          screening_type: s.verdict || '',
          screening_date: s.created_at,
          risk_level: s.risk_tier || '',
          notes: s.symptoms || '',
        })),
      });
    } else {
      const profileId = resolveUserScope(user, claimed);
      if (!profileId) return forbidden();
      profileIds = [profileId];
    }

    const { data, error } = await supabaseAdmin
      .from('screenings')
      .select('*, users:profile_id(name, email)')
      .in('profile_id', profileIds)
      .order('created_at', { ascending: false });

    if (error) throw error;

    const screenings = (data || []).map((s: any) => ({
      ...s,
      patient_name: s.users?.name || '',
      patient_email: s.users?.email || '',
      screening_type: s.verdict || '',
      screening_date: s.created_at,
      risk_level: s.risk_tier || '',
      notes: s.symptoms || '',
    }));

    return NextResponse.json({ screenings });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message, screenings: [] }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getRequestUser(req);
    if (!user) return forbidden();
    const body = await req.json();
    const { patientId, type, result, riskLevel, notes } = body;

    const scopedId = resolveUserScope(user, patientId);
    if (!scopedId) return forbidden();

    const { data, error } = await supabaseAdmin
      .from('screenings')
      .insert({
        profile_id: scopedId,
        user_id: user.userId,
        verdict: result || 'Pending',
        risk_tier: riskLevel || 'low',
        symptoms: notes || '',
      })
      .select()
      .single();

    if (error) throw error;

    await supabaseAdmin.rpc('increment_screenings', { uid: scopedId });

    return NextResponse.json({ screening: data }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ message: (error as Error).message }, { status: 500 });
  }
}
