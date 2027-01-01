import { NextResponse } from 'next/server';
import {
  buildAuthorizeUrl, generateState, isOAuthProvider, OAUTH_STATE_COOKIE,
  OAUTH_STATE_MAX_AGE, providerConfig, redirectUriFor, stateCookieValue,
} from '@/lib/oauth';
import { cookieSecure } from '@/lib/security';
import { rateLimit } from '@/lib/server';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ provider: string }> };

/** Start the OAuth dance: mint a state nonce, stash it, go to provider. */
export async function GET(req: Request, { params }: Ctx) {
  const { provider } = await params;
  const origin = new URL(req.url).origin;
  const loginError = NextResponse.redirect(new URL('/login?error=oauth', origin));
  if (!isOAuthProvider(provider)) return loginError;
  const config = providerConfig(provider);
  if (!config) return loginError;
  if (!(await rateLimit(`oauth-start:${req.headers.get('x-forwarded-for') ?? 'local'}`, 20, 60_000)))
    return loginError;

  const state = generateState();
  const response = NextResponse.redirect(
    buildAuthorizeUrl(provider, config.clientId, redirectUriFor(provider, origin), state));
  response.cookies.set(OAUTH_STATE_COOKIE, stateCookieValue(provider, state), {
    httpOnly: true, sameSite: 'lax', path: '/api/auth/oauth',
    maxAge: OAUTH_STATE_MAX_AGE, secure: cookieSecure(),
  });
  return response;
}
