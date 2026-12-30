import { describe, expect, it, vi } from 'vitest';
import {
  buildAuthorizeUrl, configuredProviders, decideLink, exchangeCodeForProfile,
  generateState, parseGithubProfile, parseGoogleProfile, pickGithubEmail,
  providerConfig, redirectUriFor, stateCookieValue, verifyState, type FetchFn,
} from '@/lib/oauth';
import { cookieSecure, isSameOrigin } from '@/lib/security';
import { OAUTH_ONLY_PASSWORD_HASH, verifyPassword } from '@/lib/server';

describe('provider config detection', () => {
  it('requires both id and secret per provider', () => {
    expect(configuredProviders({})).toEqual({ google: false, github: false });
    expect(configuredProviders({ GITHUB_CLIENT_ID: 'x' })).toEqual({ google: false, github: false });
    expect(configuredProviders({
      GITHUB_CLIENT_ID: 'x', GITHUB_CLIENT_SECRET: 'y',
      GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b',
    })).toEqual({ google: true, github: true });
    expect(providerConfig('github', { GITHUB_CLIENT_ID: '  ', GITHUB_CLIENT_SECRET: 'y' })).toBeNull();
  });
});

describe('authorize urls', () => {
  it('builds the GitHub url with read:user user:email scope', () => {
    const url = new URL(buildAuthorizeUrl('github', 'cid', 'https://app.example/api/auth/oauth/github/callback', 'st'));
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('scope')).toBe('read:user user:email');
    expect(url.searchParams.get('state')).toBe('st');
    expect(url.searchParams.get('response_type')).toBe('code');
  });
  it('builds the Google url with openid email profile scope', () => {
    const url = new URL(buildAuthorizeUrl('google', 'cid', 'https://app.example/cb', 'st'));
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
  });
  it('derives callback uris from the origin', () => {
    expect(redirectUriFor('google', 'https://faultline-sand.vercel.app'))
      .toBe('https://faultline-sand.vercel.app/api/auth/oauth/google/callback');
  });
});

describe('state nonce', () => {
  it('generates unique high-entropy states', () => {
    const states = new Set(Array.from({ length: 50 }, generateState));
    expect(states.size).toBe(50);
    expect(generateState().length).toBeGreaterThanOrEqual(40);
  });
  it('verifies only the exact provider-bound state', () => {
    const state = generateState();
    const cookie = stateCookieValue('github', state);
    expect(verifyState('github', cookie, state)).toBe(true);
    expect(verifyState('google', cookie, state)).toBe(false);
    expect(verifyState('github', cookie, generateState())).toBe(false);
    expect(verifyState('github', undefined, state)).toBe(false);
    expect(verifyState('github', cookie, null)).toBe(false);
    expect(verifyState('github', '', '')).toBe(false);
  });
});

describe('account linking decision', () => {
  it('prefers identity, then verified email, then create', () => {
    expect(decideLink({ identityUserId: 'u1', emailUserId: 'u2' })).toBe('identity');
    expect(decideLink({ identityUserId: null, emailUserId: 'u2' })).toBe('link-email');
    expect(decideLink({})).toBe('create');
  });
  it('oauth-only sentinel hash never verifies a password', () => {
    expect(verifyPassword('anything-at-all', OAUTH_ONLY_PASSWORD_HASH)).toBe(false);
    expect(verifyPassword('', OAUTH_ONLY_PASSWORD_HASH)).toBe(false);
  });
});

describe('profile parsing', () => {
  it('accepts a verified Google profile and rejects unverified email', () => {
    const ok = parseGoogleProfile({ sub: '123', email: 'A@Example.com', email_verified: true, name: 'Aayan' });
    expect(ok).toEqual({ provider: 'google', providerUserId: '123', email: 'a@example.com', name: 'Aayan' });
    expect(parseGoogleProfile({ sub: '123', email: 'a@example.com', email_verified: false })).toBeNull();
    expect(parseGoogleProfile({ email: 'a@example.com', email_verified: true })).toBeNull();
    expect(parseGoogleProfile(null)).toBeNull();
  });
  it('picks the verified primary GitHub email only', () => {
    expect(pickGithubEmail([
      { email: 'other@example.com', primary: false, verified: true },
      { email: 'main@example.com', primary: true, verified: true },
    ])).toBe('main@example.com');
    expect(pickGithubEmail([{ email: 'main@example.com', primary: true, verified: false }])).toBeNull();
    expect(pickGithubEmail('nope')).toBeNull();
  });
  it('parses GitHub profile with login fallback name', () => {
    const profile = parseGithubProfile(
      { id: 42, login: 'aayan999', name: null, email: 'untrusted@example.com' },
      [{ email: 'real@example.com', primary: true, verified: true }],
    );
    expect(profile).toEqual({
      provider: 'github', providerUserId: '42', email: 'real@example.com', name: 'aayan999',
    });
    expect(parseGithubProfile({ id: 42 }, [])).toBeNull();
  });
});

describe('code exchange with mocked fetch', () => {
  const config = { clientId: 'cid', clientSecret: 'secret' };
  const json = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response;

  it('exchanges a GitHub code and fetches user plus emails', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('access_token')) return json({ access_token: 'tok' });
      if (url.endsWith('/user/emails')) return json([{ email: 'a@example.com', primary: true, verified: true }]);
      return json({ id: 7, login: 'dev', name: 'Dev' });
    }) as unknown as FetchFn;
    const profile = await exchangeCodeForProfile('github', 'code', 'https://app/cb', config, fetchFn);
    expect(profile?.email).toBe('a@example.com');
    const tokenCall = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(tokenCall[1].body)).toContain('grant_type=authorization_code');
  });
  it('returns null when the token exchange fails', async () => {
    const fetchFn = (async () => json({ error: 'bad_verification_code' })) as unknown as FetchFn;
    expect(await exchangeCodeForProfile('github', 'bad', 'https://app/cb', config, fetchFn)).toBeNull();
  });
  it('returns null on network failure instead of throwing', async () => {
    const fetchFn = (async () => { throw new Error('down'); }) as unknown as FetchFn;
    expect(await exchangeCodeForProfile('google', 'code', 'https://app/cb', config, fetchFn)).toBeNull();
  });
  it('returns null when Google email is unverified', async () => {
    const fetchFn = (async (url: string) => url.includes('token')
      ? json({ access_token: 'tok' })
      : json({ sub: '1', email: 'a@example.com', email_verified: false })) as unknown as FetchFn;
    expect(await exchangeCodeForProfile('google', 'code', 'https://app/cb', config, fetchFn)).toBeNull();
  });
});

describe('origin check and cookie flags', () => {
  const headers = (map: Record<string, string>) => ({
    get: (name: string) => map[name.toLowerCase()] ?? null,
  });
  it('allows same-origin and origin-less requests, rejects cross-origin', () => {
    expect(isSameOrigin(headers({ origin: 'https://app.example', host: 'app.example' }))).toBe(true);
    expect(isSameOrigin(headers({ host: 'app.example' }))).toBe(true);
    expect(isSameOrigin(headers({ origin: 'https://evil.example', host: 'app.example' }))).toBe(false);
    expect(isSameOrigin(headers({ origin: 'not a url', host: 'app.example' }))).toBe(false);
    expect(isSameOrigin(headers({
      origin: 'https://app.example', host: 'internal:4317', 'x-forwarded-host': 'app.example',
    }))).toBe(true);
  });
  it('secure cookies in production unless explicitly opted out', () => {
    expect(cookieSecure({ NODE_ENV: 'production' })).toBe(true);
    expect(cookieSecure({ VERCEL: '1' })).toBe(true);
    expect(cookieSecure({ NODE_ENV: 'development' })).toBe(false);
    expect(cookieSecure({ NODE_ENV: 'production', COOKIE_SECURE: '0' })).toBe(false);
    expect(cookieSecure({ NODE_ENV: 'development', COOKIE_SECURE: '1' })).toBe(true);
  });
});
