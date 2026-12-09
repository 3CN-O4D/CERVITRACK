import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireRole, forbidden } from '@/lib/api-auth';

const ADMIN_ROLES = ['admin', 'national_admin', 'system_admin', 'super_admin'];

export async function GET(request: NextRequest) {
  try {
    const admin = await requireRole(request, ADMIN_ROLES);
    if (!admin) return forbidden();

    const { data, error } = await supabaseAdmin
      .from('notifications')
      .select('*, users:user_id(name, email)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return NextResponse.json(data || []);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
