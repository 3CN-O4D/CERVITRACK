import { NextRequest, NextResponse } from 'next/server';
import { forbidden, getRequestUser } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getRequestUser(request);
  if (!user || !['clinician', 'provider'].includes(user.role)) return forbidden();

  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: 'Invalid availability block' }, { status: 400 });
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('provider_availability_blocks')
      .delete()
      .eq('id', id)
      .eq('clinician_id', user.userId)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'Availability block not found' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Could not remove availability block' },
      { status: 500 }
    );
  }
}
