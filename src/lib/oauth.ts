import { randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Google and GitHub OAuth sign-in (authorization code flow).
 *
 * Pure helpers (config detection, authorize URLs, state nonces, profile
 * parsing, the account-linking decision) live here so they are unit
 * testable without a network or a database. The route handlers in
 * src/app/api/auth/oauth/** are thin wrappers: start sets a state cookie
 * and redirects to the provider; callback verifies state, exchanges the
 * code server-side, and hands the verified profile to the data layer.
 *
 * A provider is only offered when both its client id and secret are in
 * the environment. Secrets are read here and sent only to the provider
 * token endpoint; they are never logged or returned to the browser.
 */

export type OAuthProvider = 'google' | 'github';

export interface OAuthProfile {
  provider: OAuthProvider;
  providerUserId: string;
  email: string;
  name: string;
}

type Env = { [key: string]: string | undefined };

const PROVIDERS = {
  google: {
    clientIdVar: 'GOOGLE_CLIENT_ID',
    clientSecretVar: 'GOOGLE_CLIENT_SECRET',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    scope: 'openid email profile',
  },
  github: {
    clientIdVar: 'GITHUB_CLIENT_ID',
    clientSecretVar: 'GITHUB_CLIENT_SECRET',
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
  },
} as const;

export function isOAuthProvider(value: string): value is OAuthProvider {
  return value === 'google' || value === 'github';
}

export interface ProviderConfig { clientId: string; clientSecret: string }

/** Config for one provider, or null when it is not fully configured. */
export function providerConfig(provider: OAuthProvider, env: Env = process.env): ProviderConfig | null {
  const spec = PROVIDERS[provider];
  const clientId = env[spec.clientIdVar]?.trim();
  const clientSecret = env[spec.clientSecretVar]?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/** Which providers the UI may offer. Booleans only, never values. */
export function configuredProviders(env: Env = process.env): Record<OAuthProvider, boolean> {
  return {
    google: providerConfig('google', env) !== null,
    github: providerConfig('github', env) !== null,
  };
}

export function redirectUriFor(provider: OAuthProvider, origin: string): string {
  return `${origin.replace(/\/$/, '')}/api/auth/oauth/${provider}/callback`;
}

export function buildAuthorizeUrl(
  provider: OAuthProvider, clientId: string, redirectUri: string, state: string,
): string {
  const spec = PROVIDERS[provider];
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: spec.scope,
    state,
  });
  if (provider === 'google') {
    // Ask Google to always show the account chooser; no offline access,
    // we never need a refresh token for sign-in.
    params.set('prompt', 'select_account');
    params.set('access_type', 'online');
  }
  return `${spec.authorizeUrl}?${params.toString()}`;
}

/* ---------------- state nonce (CSRF for the OAuth dance) ---------------- */

export const OAUTH_STATE_COOKIE = 'faultline_oauth_state';
export const OAUTH_STATE_MAX_AGE = 600; // 10 minutes

export function generateState(): string {
  return randomBytes(32).toString('base64url');
}

/** Cookie value binds the nonce to the provider it was minted for. */
export function stateCookieValue(provider: OAuthProvider, state: string): string {
  return `${provider}.${state}`;
}

/** Constant-time check that the callback state matches the cookie. */
export function verifyState(
  provider: OAuthProvider, cookieValue: string | undefined, presented: string | null,
): boolean {
  if (!cookieValue || !presented) return false;
  const expected = Buffer.from(stateCookieValue(provider, presented));
  const actual = Buffer.from(cookieValue);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/* ---------------- account linking decision ---------------- */

export type LinkDecision = 'identity' | 'link-email' | 'create';

/**
 * How a verified OAuth profile maps to a local account:
 * an existing oauth_accounts identity wins, then a verified-email match
 * links to that account, otherwise a fresh account is created. Email
 * matching is only ever done with a provider-verified email, which is
 * what makes linking safe.
 */
export function decideLink(input: {
  identityUserId?: string | null;
  emailUserId?: string | null;
}): LinkDecision {
  if (input.identityUserId) return 'identity';
  if (input.emailUserId) return 'link-email';
  return 'create';
}

/* ---------------- profile parsing ---------------- */

const cleanName = (value: unknown, email: string): string => {
  const name = typeof value === 'string' ? value.trim().slice(0, 60) : '';
  return name.length >= 2 ? name : email.split('@')[0].slice(0, 60) || 'Faultline user';
};

const cleanEmail = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
};

/** Google userinfo. Requires a verified email, no exceptions. */
export function parseGoogleProfile(json: unknown): OAuthProfile | null {
  if (!json || typeof json !== 'object') return null;
  const data = json as Record<string, unknown>;
  const email = cleanEmail(data.email);
  if (typeof data.sub !== 'string' || !data.sub || !email) return null;
  if (data.email_verified !== true && data.email_verified !== 'true') return null;
  return { provider: 'google', providerUserId: data.sub, email, name: cleanName(data.name, email) };
}

interface GithubEmail { email?: unknown; primary?: unknown; verified?: unknown }

/** Verified primary email wins, then any verified email, else null. */
export function pickGithubEmail(emails: unknown): string | null {
  if (!Array.isArray(emails)) return null;
  const verified = (emails as GithubEmail[]).filter((e) => e?.verified === true);
  const primary = verified.find((e) => e.primary === true);
  return cleanEmail(primary?.email) ?? cleanEmail(verified[0]?.email);
}

/** GitHub /user plus /user/emails. The profile email alone is not trusted. */
export function parseGithubProfile(userJson: unknown, emailsJson: unknown): OAuthProfile | null {
  if (!userJson || typeof userJson !== 'object') return null;
  const data = userJson as Record<string, unknown>;
  const email = pickGithubEmail(emailsJson);
  if ((typeof data.id !== 'number' && typeof data.id !== 'string') || !email) return null;
  const providerUserId = String(data.id);
  if (!providerUserId) return null;
  return {
    provider: 'github', providerUserId, email,
    name: cleanName(data.name ?? data.login, email),
  };
}

/* ---------------- code exchange + profile fetch ---------------- */

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

async function fetchJson(fetchFn: FetchFn, url: string, init: RequestInit): Promise<unknown> {
  const res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error('provider request failed');
  return res.json();
}

/**
 * Exchange the authorization code and fetch the verified profile.
 * Returns null on any failure; callers turn that into a generic error.
 * The client secret goes only to the provider token endpoint.
 */
export async function exchangeCodeForProfile(
  provider: OAuthProvider,
  code: string,
  redirectUri: string,
  config: ProviderConfig,
  fetchFn: FetchFn = fetch,
): Promise<OAuthProfile | null> {
  try {
    const tokenJson = await fetchJson(fetchFn, PROVIDERS[provider].tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    }) as Record<string, unknown>;
    const accessToken = tokenJson?.access_token;
    if (typeof accessToken !== 'string' || !accessToken) return null;
    const auth = { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' };

    if (provider === 'google') {
      const profile = await fetchJson(fetchFn, 'https://openidconnect.googleapis.com/v1/userinfo', { headers: auth });
      return parseGoogleProfile(profile);
    }
    const ghHeaders = { ...auth, 'X-GitHub-Api-Version': '2022-11-28' };
    const user = await fetchJson(fetchFn, 'https://api.github.com/user', { headers: ghHeaders });
    const emails = await fetchJson(fetchFn, 'https://api.github.com/user/emails', { headers: ghHeaders });
    return parseGithubProfile(user, emails);
  } catch {
    return null;
  }
}
