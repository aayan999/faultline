/**
 * Fixed-window rate limiting.
 *
 * Production path: Redis (Upstash REST) so the limit is exact across every
 * serverless instance, not per instance. One pipeline per check:
 * INCR the window key, then PEXPIRE it only if it has no expiry yet (NX),
 * so the window starts at the first request and never slides.
 *
 * Fallback path: in-memory buckets, used locally, in tests, and whenever
 * Redis is unconfigured or unreachable. Failing open to the local limiter
 * keeps sign-in working during a Redis outage; the limit is then
 * approximate per instance, which is the pre-Redis behaviour.
 */

const buckets = new Map<string, { count: number; resetAt: number }>();

function memoryRateLimit(key: string, limit: number, windowMs: number): boolean {
  const t = Date.now();
  // Keys include attacker-controlled values (emails, IPs), so expired
  // buckets must be swept or the map grows without bound.
  if (buckets.size > 10_000) {
    for (const [k, b] of buckets) if (b.resetAt <= t) buckets.delete(k);
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= t) {
    buckets.set(key, { count: 1, resetAt: t + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

function redisConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

export function redisConfigured(): boolean {
  return redisConfig() !== null;
}

async function redisRateLimit(
  cfg: { url: string; token: string },
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const redisKey = `faultline:rl:${key}`;
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([
      ['INCR', redisKey],
      ['PEXPIRE', redisKey, String(windowMs), 'NX'],
    ]),
    signal: AbortSignal.timeout(2000),
  });
  if (!res.ok) throw new Error(`redis pipeline ${res.status}`);
  const data = (await res.json()) as Array<{ result?: unknown; error?: string }>;
  const count = Number(data?.[0]?.result);
  if (!Number.isFinite(count)) throw new Error('redis pipeline: bad count');
  return count <= limit;
}

export async function rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  const cfg = redisConfig();
  if (cfg) {
    try {
      return await redisRateLimit(cfg, key, limit, windowMs);
    } catch {
      // Redis unreachable: fall through to the per-instance limiter rather
      // than locking everyone out or letting everything through.
    }
  }
  return memoryRateLimit(key, limit, windowMs);
}
