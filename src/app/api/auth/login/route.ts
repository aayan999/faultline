import { NextResponse } from 'next/server';
import { crossOriginRejection } from '@/lib/security';
import { createSession, findUserByEmail, rateLimit, verifyPassword } from '@/lib/server';

export async function POST(req: Request) {
  const rejected = crossOriginRejection(req); if (rejected) return rejected;
  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');
  if (!(await rateLimit(`login:${email}`, 12, 60_000)))
    return NextResponse.json({ error: 'Too many attempts. Wait a minute.' }, { status: 429 });
  if (email.length > 254 || password.length > 200)
    return NextResponse.json({ error: 'Email or password is incorrect.' }, { status: 401 });
  const user = await findUserByEmail(email);
  if (!user || !verifyPassword(password, user.password_hash))
    return NextResponse.json({ error: 'Email or password is incorrect.' }, { status: 401 });
  await createSession(user.id);
  return NextResponse.json({ user: { id: user.id, name: user.name, email: user.email } });
}
