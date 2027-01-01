import { NextResponse } from 'next/server';
import { crossOriginRejection } from '@/lib/security';
import { createSession, createUser, findUserByEmail, rateLimit } from '@/lib/server';
import { TEMPLATES } from '@/lib/templates';
import { createProject } from '@/lib/server';

export async function POST(req: Request) {
  const rejected = crossOriginRejection(req); if (rejected) return rejected;
  if (!(await rateLimit(`register:${req.headers.get('x-forwarded-for') ?? 'local'}`, 10, 60_000)))
    return NextResponse.json({ error: 'Too many attempts. Wait a minute.' }, { status: 429 });
  const body = await req.json().catch(() => null);
  const name = String(body?.name ?? '').trim();
  const email = String(body?.email ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');
  if (name.length < 2 || name.length > 60) return NextResponse.json({ error: 'Tell us your name (2 to 60 characters).' }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'That email does not look right.' }, { status: 400 });
  if (email.length > 254) return NextResponse.json({ error: 'That email does not look right.' }, { status: 400 });
  if (password.length < 8 || password.length > 200) return NextResponse.json({ error: 'Password needs 8 to 200 characters.' }, { status: 400 });
  if (await findUserByEmail(email)) return NextResponse.json({ error: 'An account with this email already exists. Sign in instead.' }, { status: 409 });
  let user;
  try {
    user = await createUser(name, email, password);
  } catch {
    // Unique-email race between the check above and the insert.
    return NextResponse.json({ error: 'An account with this email already exists. Sign in instead.' }, { status: 409 });
  }
  const starter = TEMPLATES[0];
  await createProject(user.id, starter.name, starter.description, starter.topology);
  await createSession(user.id);
  return NextResponse.json({ user });
}
