import { NextResponse } from 'next/server';
import { pingDb } from '@/lib/server';
export const dynamic = 'force-dynamic';
export async function GET() {
  try { await pingDb(); return NextResponse.json({ status: 'ok', service: 'faultline' }); }
  catch { return NextResponse.json({ status: 'error' }, { status: 503 }); }
}
