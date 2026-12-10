import { NextRequest, NextResponse } from 'next/server';
import { listKits, registerKit, pairKit, collectKit, collectByPatientKit, transitKit, receiveKit, enterResults } from '@/lib/kit-store';
import { getRequestUser } from '@/lib/api-auth';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const result = await listKits({
    facilityId: searchParams.get('facilityId') || undefined,
    status: searchParams.get('status') || undefined,
    patientId: searchParams.get('patientId') || undefined,
    search: searchParams.get('search') || undefined,
    page: parseInt(searchParams.get('page') || '1'),
    limit: parseInt(searchParams.get('limit') || '20'),
  });
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, barcode } = body;
    const user = await getRequestUser(req);

    let result;
    switch (action) {
      case 'register':
        result = await registerKit(barcode, {
          ...body,
          registeredBy: user?.userId || body.registeredBy,
        });
        break;
      case 'pair':
        result = await pairKit(barcode, {
          ...body,
          pairedBy: body.pairedBy === 'self' ? user?.userId : body.pairedBy,
        });
        break;
      case 'collect-patient':
        result = await collectByPatientKit(barcode, {
          ...body,
          collectedBy: body.collectedBy === 'self' ? user?.userId : body.collectedBy,
        });
        break;
      case 'collect':
        result = await collectKit(barcode, body);
        break;
      case 'transit':
        result = await transitKit(barcode, body);
        break;
      case 'receive':
        result = await receiveKit(barcode, body);
        break;
      case 'results':
        result = await enterResults(barcode, body);
        break;
      default:
        return NextResponse.json({ message: 'Unknown action' }, { status: 400 });
    }

    if (result.error) {
      return NextResponse.json({ message: result.error }, { status: result.status });
    }
    return NextResponse.json(result.kit);
  } catch (error) {
    console.error('Sample kit action failed', error);
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Failed to update sample kit' },
      { status: 500 },
    );
  }
}
