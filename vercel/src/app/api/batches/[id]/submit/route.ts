import { NextRequest, NextResponse } from 'next/server';
import { submitBatch } from '@/lib/batch-store';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await submitBatch(id);
  if (result.error) return NextResponse.json({ message: result.error }, { status: result.status });
  return NextResponse.json(result.batch);
}
