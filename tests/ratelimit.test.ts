import { afterEach, describe, expect, it, vi } from 'vitest';
import { rateLimit, redisConfigured } from '@/lib/ratelimit';

const ENV_KEYS = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN'];

afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
  vi.unstubAllGlobals();
});

function configureRedis() {
  process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
}

describe('redis rate limiter', () => {
  it('is unconfigured without env, so memory fallback applies', async () => {
    expect(redisConfigured()).toBe(false);
    const key = `mem-${Math.random()}`;
    expect(await rateLimit(key, 1, 60_000)).toBe(true);
    expect(await rateLimit(key, 1, 60_000)).toBe(false);
  });

  it('uses INCR count from Redis and blocks past the limit', async () => {
    configureRedis();
    expect(redisConfigured()).toBe(true);
    let count = 0;
    const fetchMock = vi.fn(async () => {
      count += 1;
      return new Response(JSON.stringify([{ result: count }, { result: 1 }]), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await rateLimit('login:a@b.c', 2, 60_000)).toBe(true);
    expect(await rateLimit('login:a@b.c', 2, 60_000)).toBe(true);
    expect(await rateLimit('login:a@b.c', 2, 60_000)).toBe(false);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://example.upstash.io/pipeline');
    expect(JSON.parse(String(init.body))).toEqual([
      ['INCR', 'faultline:rl:login:a@b.c'],
      ['PEXPIRE', 'faultline:rl:login:a@b.c', '60000', 'NX'],
    ]);
  });

  it('falls back to memory when Redis errors, never locks out', async () => {
    configureRedis();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    const key = `fallback-${Math.random()}`;
    expect(await rateLimit(key, 1, 60_000)).toBe(true);
    expect(await rateLimit(key, 1, 60_000)).toBe(false);
  });
});
