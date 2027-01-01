import { NextResponse } from 'next/server';
import {
  exchangeCodeForProfile, isOAuthProvider, OAUTH_STATE_COOKIE,
  providerConfig, redirectUriFor, verifyState,
} from '@/lib/oauth';
import { cookieSecure } from '@/lib/security';
import { createProject, createSession, findOrCreateOAuthUser, rateLimit } from '@/lib/server';
import { TEMPLATES } from '@/lib/templates';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ provider: string }> };

function stateFromCookieHeader(header: string | null): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === OAUTH_STATE_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

/**
 * Finish the OAuth dance. Every failure lands on /login?error=oauth with
 * no internal detail; success creates the normal Faultline session.
 */
export async function GET(req: Request, { params }: Ctx) {
  const { provider } = await params;
  const url = new URL(req.url);
  const fail = () => {
    const response = NextResponse.redirect(new URL('/login?error=oauth', url.origin));
    response.cookies.set(OAUTH_STATE_COOKIE, '', {
      httpOnly: true, sameSite: 'lax', path: '/api/auth/oauth', maxAge: 0, secure: cookieSecure(),
    });
    return response;
  };

  if (!isOAuthProvider(provider)) return fail();
  const config = providerConfig(provider);
  if (!config) return fail();
  if (!(await rateLimit(`oauth-callback:${req.headers.get('x-forwarded-for') ?? 'local'}`, 20, 60_000)))
    return fail();
  if (url.searchParams.get('error')) return fail();

  const code = url.searchParams.get('code');
  const stateOk = verifyState(
    provider,
    stateFromCookieHeader(req.headers.get('cookie')),
    url.searchParams.get('state'),
  );
  if (!code || !stateOk) return fail();

  const profile = await exchangeCodeForProfile(
    provider, code, redirectUriFor(provider, url.origin), config);
  if (!profile) return fail();

  try {
    const { user, created } = await findOrCreateOAuthUser(profile);
    if (created) {
      // Same starter topology email registration seeds.
      const starter = TEMPLATES[0];
      await createProject(user.id, starter.name, starter.description, starter.topology);
    }
    await createSession(user.id, user);
  } catch {
    return fail();
  }

  const response = NextResponse.redirect(new URL('/app', url.origin));
  response.cookies.set(OAUTH_STATE_COOKIE, '', {
    httpOnly: true, sameSite: 'lax', path: '/api/auth/oauth', maxAge: 0, secure: cookieSecure(),
  });
  return response;
}
