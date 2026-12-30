import { NextResponse } from 'next/server';
import { destroySession } from '@/lib/server';
import { crossOriginRejection } from '@/lib/security';
export async function POST(req: Request) {
  const rejected = crossOriginRejection(req); if (rejected) return rejected;
  await destroySession(); return NextResponse.json({ ok: true });
}
