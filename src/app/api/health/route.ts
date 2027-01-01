import { NextResponse } from 'next/server';
import { pingDb } from '@/lib/server';
import { redisConfigured } from '@/lib/ratelimit';
export const dynamic = 'force-dynamic';
export async function GET() {
  try { await pingDb(); return NextResponse.json({ status: 'ok', service: 'faultline', redis: redisConfigured() }); }
  catch { return NextResponse.json({ status: 'error' }, { status: 503 }); }
}
