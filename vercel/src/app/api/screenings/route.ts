import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, hasConsentGrant, resolveUserScope, forbidden } from '@/lib/api-auth';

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
      if (claimed && !grantedPatientIds.includes(claimed)) return forbidden();
      profileIds = claimed ? [claimed] : grantedPatientIds;
      if (profileIds.length === 0) return NextResponse.json({ screenings: [] });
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
    if (user.role !== 'patient' && !(await hasConsentGrant(scopedId, user.userId))) {
      return NextResponse.json({ error: 'Patient consent is required before recording a screening.' }, { status: 403 });
    }

    const { data, error } = await supabaseAdmin
      .from('screenings')
      .insert({
        profile_id: scopedId,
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
