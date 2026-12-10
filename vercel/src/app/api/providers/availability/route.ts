import { NextRequest, NextResponse } from 'next/server';
import { forbidden, getRequestUser } from '@/lib/api-auth';
import { supabaseAdmin } from '@/lib/supabase-admin';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function todayInNairobi() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function errorResponse(error: unknown, fallback: string) {
  const details = error && typeof error === 'object'
    ? error as { code?: unknown; message?: unknown }
    : {};
  const message = typeof details.message === 'string' ? details.message : fallback;
  return NextResponse.json({ error: message }, { status: details.code === '23P01' ? 409 : 500 });
}

async function clinicianUser(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user || !['clinician', 'provider'].includes(user.role)) return null;
  return user;
}

export async function GET(request: NextRequest) {
  const user = await clinicianUser(request);
  if (!user) return forbidden();

  try {
    const { data, error } = await supabaseAdmin
      .from('provider_availability_blocks')
      .select('id, clinician_id, provider_id, date, all_day, start_time, end_time, reason, created_at')
      .eq('clinician_id', user.userId)
      .gte('date', todayInNairobi())
      .order('date', { ascending: true })
      .order('start_time', { ascending: true });
    if (error) throw error;
    return NextResponse.json(data || []);
  } catch (error) {
    return errorResponse(error, 'Could not load availability blocks');
  }
}

export async function POST(request: NextRequest) {
  const user = await clinicianUser(request);
  if (!user) return forbidden();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  if (!isRecord(body)) {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  if (!validDate(body.date) || body.date < todayInNairobi()) {
    return NextResponse.json({ error: 'Choose today or a future date' }, { status: 400 });
  }
  const allDay = body.all_day === true;
  const startTime = typeof body.start_time === 'string' ? body.start_time : '';
  const endTime = typeof body.end_time === 'string' ? body.end_time : '';
  if (!allDay && (
    !TIME_RE.test(startTime) ||
    !TIME_RE.test(endTime) ||
    startTime >= endTime
  )) {
    return NextResponse.json({ error: 'Choose a valid start and end time' }, { status: 400 });
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > 250) {
    return NextResponse.json({ error: 'Enter a reason of 1 to 250 characters' }, { status: 400 });
  }

  try {
    let providerId: string | null = null;
    if (user.email) {
      const { data: provider, error: providerError } = await supabaseAdmin
        .from('providers')
        .select('id')
        .ilike('email', user.email)
        .maybeSingle();
      if (providerError) throw providerError;
      providerId = provider?.id || null;
    }

    const { data, error } = await supabaseAdmin
      .from('provider_availability_blocks')
      .insert({
        clinician_id: user.userId,
        provider_id: providerId,
        date: body.date,
        all_day: allDay,
        start_time: allDay ? null : startTime,
        end_time: allDay ? null : endTime,
        reason,
      })
      .select('id, clinician_id, provider_id, date, all_day, start_time, end_time, reason, created_at')
      .single();
    if (error) throw error;
    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    return errorResponse(error, 'Could not block this time');
  }
}
