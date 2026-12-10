import { NextResponse } from 'next/server';

export function appointmentErrorResponse(error: unknown, fallback: string) {
  const details = error && typeof error === 'object'
    ? error as { code?: unknown; message?: unknown }
    : {};
  const message = typeof details.message === 'string' ? details.message : fallback;
  return NextResponse.json({ error: message }, { status: details.code === '23P01' ? 409 : 400 });
}
