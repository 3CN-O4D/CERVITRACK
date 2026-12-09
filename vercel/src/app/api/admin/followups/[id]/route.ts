import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { requireRole, forbidden } from '@/lib/api-auth';

const ADMIN_ROLES = ['admin', 'national_admin', 'system_admin', 'super_admin'];

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await requireRole(request, ADMIN_ROLES);
    if (!admin) return forbidden();
    const { id } = await params;

    const body = await request.json();
    if (typeof body.completed !== 'boolean') {
      return NextResponse.json({ error: 'completed must be a boolean' }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from('followups')
      .update({
        completed: body.completed,
        completed_at: body.completed ? new Date().toISOString() : null,
      })
      .eq('id', id)
      .select()
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'Follow-up not found' }, { status: 404 });
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
