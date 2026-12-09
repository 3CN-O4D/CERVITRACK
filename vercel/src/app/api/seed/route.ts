import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json(
    { error: 'Demo data seeding is disabled.' },
    { status: 410 },
  );
}
