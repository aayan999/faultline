/**
 * Small request-security helpers shared by route handlers.
 *
 * CSRF posture: session cookies are SameSite=Lax, so cross-site POSTs do
 * not carry the cookie in modern browsers. As a second layer, every
 * state-changing API route also checks the Origin header when one is
 * present: a browser always sends Origin on cross-site form/fetch POSTs,
 * so a mismatched Origin is rejected outright. Requests with no Origin
 * (curl, server-to-server) are allowed through to normal auth checks,
 * since they cannot be riding a victim browser's cookie.
 */

type HeaderBag = { get(name: string): string | null };

/** True when the request is same-origin or carries no Origin header. */
export function isSameOrigin(headers: HeaderBag): boolean {
  const origin = headers.get('origin');
  if (!origin) return true;
  let originHost: string;
  try { originHost = new URL(origin).host; } catch { return false; }
  const host = headers.get('x-forwarded-host')?.split(',')[0].trim() || headers.get('host');
  if (!host) return false;
  return originHost.toLowerCase() === host.toLowerCase();
}

/** 403 response for a cross-origin state-changing request, else null. */
export function crossOriginRejection(req: Request): Response | null {
  if (isSameOrigin(req.headers)) return null;
  return Response.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
}

/**
 * Secure cookies everywhere except plain-http local development.
 * Production defaults to Secure; COOKIE_SECURE=0 is the explicit escape
 * hatch for a self-hosted http deployment, COOKIE_SECURE=1 forces it on.
 */
export function cookieSecure(env: { [key: string]: string | undefined } = process.env): boolean {
  if (env.COOKIE_SECURE === '0') return false;
  if (env.COOKIE_SECURE === '1') return true;
  return Boolean(env.VERCEL) || env.NODE_ENV === 'production';
}
