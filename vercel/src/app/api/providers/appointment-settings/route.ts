import { NextRequest, NextResponse } from 'next/server';
import { forbidden, getRequestUser } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function clinicianUser(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user || !['clinician', 'provider'].includes(user.role)) return null;
  return user;
}

export async function GET(request: NextRequest) {
  const user = await clinicianUser(request);
  if (!user) return forbidden();

  const { data, error } = await supabaseAdmin
    .from('users')
    .select('appointment_duration_minutes')
    .eq('id', user.userId)
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}

export async function PATCH(request: NextRequest) {
  const user = await clinicianUser(request);
  if (!user) return forbidden();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const duration = isRecord(body) ? body.appointment_duration_minutes : undefined;
  if (typeof duration !== 'number' || !Number.isInteger(duration)) {
    return NextResponse.json({ error: 'Enter the session length in whole minutes' }, { status: 400 });
  }

  if (duration < 1 || duration > 720) {
    return NextResponse.json({ error: 'Session length must be between 1 and 720 minutes' }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from('users')
    .update({ appointment_duration_minutes: duration })
    .eq('id', user.userId)
    .select('appointment_duration_minutes')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}
