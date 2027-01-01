import { describe, expect, it } from 'vitest';
import { hashPassword, rateLimit, verifyPassword } from '@/lib/server';

describe('password hashing', () => {
  it('verifies the correct password and rejects others', () => {
    const stored = hashPassword('correct horse battery staple');
    expect(verifyPassword('correct horse battery staple', stored)).toBe(true);
    expect(verifyPassword('wrong password', stored)).toBe(false);
  });
  it('salts every hash differently', () => {
    expect(hashPassword('same-password')).not.toBe(hashPassword('same-password'));
  });
  it('never stores the plaintext', () => {
    expect(hashPassword('hunter2-hunter2')).not.toContain('hunter2');
  });
  it('rejects malformed stored hashes instead of throwing', () => {
    expect(verifyPassword('anything', 'not-a-hash')).toBe(false);
    expect(verifyPassword('anything', '')).toBe(false);
  });
});

describe('rate limiter', () => {
  it('allows up to the limit, then blocks within the window', async () => {
    const key = `test-${Math.random()}`;
    expect(await rateLimit(key, 3, 60_000)).toBe(true);
    expect(await rateLimit(key, 3, 60_000)).toBe(true);
    expect(await rateLimit(key, 3, 60_000)).toBe(true);
    expect(await rateLimit(key, 3, 60_000)).toBe(false);
  });
  it('tracks keys independently', async () => {
    const a = `a-${Math.random()}`; const b = `b-${Math.random()}`;
    await rateLimit(a, 1, 60_000);
    expect(await rateLimit(a, 1, 60_000)).toBe(false);
    expect(await rateLimit(b, 1, 60_000)).toBe(true);
  });
});
