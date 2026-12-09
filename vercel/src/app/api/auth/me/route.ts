import { NextRequest, NextResponse } from 'next/server';
import { getRequestUser, unauthorized } from '@/lib/api-auth';

export async function GET(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user) return unauthorized();
  return NextResponse.json(user);
}
