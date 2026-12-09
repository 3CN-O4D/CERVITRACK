import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { forbidden, requireRole } from '@/lib/api-auth';

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(request, ['admin', 'national_admin', 'system_admin']);
    if (!user) return forbidden();

    const { data: highRiskScreenings, error: screeningsError } = await supabaseAdmin
      .from('screenings')
      .select('profile_id')
      .eq('risk_tier', 'HIGH');
    if (screeningsError) throw screeningsError;

    const highRiskIds = [...new Set((highRiskScreenings || []).map((s) => s.profile_id))];

    const { data: users, error } = await supabaseAdmin
      .from('users')
      .select('*');

    if (error) throw error;

    const healthyUsers = (users || []).filter((u) => !highRiskIds.includes(u.id));

    const result = [];
    for (const user of healthyUsers) {
      const { data: latest } = await supabaseAdmin
        .from('screenings')
        .select('verdict, risk_tier, created_at')
        .eq('profile_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (latest && latest.risk_tier === 'LOW') {
        result.push({ ...user, latest_screening: latest });
      }
    }

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
