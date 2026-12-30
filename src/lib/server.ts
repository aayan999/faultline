import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { createDb, migrate, type QueryDb } from './db';
import { TEMPLATES } from './templates';
import type { Project, SavedRun, SimulationResult, Topology } from './types';

/**
 * Server-only data layer.
 *
 * Storage is dual-driver (see db.ts): Neon Postgres when DATABASE_URL is
 * set, which is how production runs, and a local SQLite file otherwise.
 * The schema is created by an idempotent migration on first use; the
 * demo account is seeded once so the product can be explored in seconds.
 * All data functions are async; business logic is written once against
 * the QueryDb interface.
 */

let ready: Promise<QueryDb> | null = null;

function db(): Promise<QueryDb> {
  if (!ready) {
    ready = (async () => {
      const database = createDb();
      await migrate(database);
      if (process.env.SEED_DEMO !== '0') await seedDemo(database);
      return database;
    })().catch((error) => { ready = null; throw error; });
  }
  return ready;
}

export async function pingDb(): Promise<void> {
  const database = await db();
  await database.query('SELECT 1 AS ok');
}

export const newId = () => randomBytes(12).toString('base64url');
const now = () => new Date().toISOString();

/* ---------------- passwords & sessions ---------------- */

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (typeof stored !== 'string' || typeof password !== 'string') return false;
  const [, salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

// A known fallback secret in production would let anyone forge a session
// for a known user id (the demo account id is public). Outside production
// the fixed dev secret keeps local restarts painless; in production with
// no SESSION_SECRET set, fall back to a per-process random secret so
// tokens stay unforgeable, at the cost of sessions not surviving across
// instances until the env var is set.
const fallbackSecret = process.env.NODE_ENV === 'production' || process.env.VERCEL
  ? randomBytes(32).toString('hex')
  : 'faultline-dev-secret';
const sessionSecret = () => process.env.SESSION_SECRET || fallbackSecret;

const tokenHash = (token: string) =>
  createHash('sha256').update(`${sessionSecret()}:${token}`).digest('hex');

/**
 * Sessions are signed, self-contained tokens (payload + HMAC), verified
 * without a database lookup. That matters on serverless hosts where each
 * instance has its own ephemeral filesystem: a session created by one
 * instance must still verify on another. The sessions table is kept as a
 * revocation record.
 */
function signSession(user: SessionUser, expires: Date): string {
  const payload = Buffer.from(JSON.stringify({ ...user, exp: expires.getTime() })).toString('base64url');
  const sig = createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token: string): SessionUser | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig); const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.id || !data.email || typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    return { id: String(data.id), name: String(data.name ?? ''), email: String(data.email) };
  } catch { return null; }
}

export async function createSession(userId: string, user?: SessionUser): Promise<void> {
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14);
  let profile = user;
  if (!profile) {
    const rows = await (await db()).query('SELECT id, name, email FROM users WHERE id = ?', [userId]);
    const row = rows[0];
    profile = row
      ? { id: String(row.id), name: String(row.name), email: String(row.email) }
      : { id: userId, name: '', email: '' };
  }
  const token = signSession(profile, expires);
  try {
    await (await db()).execute(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
      [tokenHash(token), userId, expires.toISOString(), now()]);
  } catch { /* revocation record is best-effort; the signed token still verifies */ }
  const store = await cookies();
  store.set('faultline_session', token, {
    httpOnly: true, sameSite: 'lax', path: '/', expires,
    secure: Boolean(process.env.VERCEL) || (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE === '1'),
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get('faultline_session')?.value;
  if (token) {
    try { await (await db()).execute('DELETE FROM sessions WHERE token_hash = ?', [tokenHash(token)]); }
    catch { /* clearing the cookie below is what signs the user out */ }
  }
  store.delete('faultline_session');
}

export interface SessionUser { id: string; name: string; email: string }

export async function currentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get('faultline_session')?.value;
  if (!token) return null;
  const signed = verifySession(token);
  if (signed) {
    // Logout deletes the session record, so a signed token whose record is
    // gone has been revoked and must not keep working until expiry. If the
    // database is unreachable, trust the signature rather than locking
    // everyone out.
    try {
      const rows = await (await db()).query(
        'SELECT token_hash FROM sessions WHERE token_hash = ? AND expires_at > ?',
        [tokenHash(token), now()]);
      return rows[0] ? signed : null;
    } catch { return signed; }
  }
  // Legacy opaque tokens: look the session up in the database.
  const rows = await (await db()).query(
    `SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    [tokenHash(token), now()]);
  const row = rows[0];
  return row ? { id: String(row.id), name: String(row.name), email: String(row.email) } : null;
}

/* ---------------- users ---------------- */

export async function findUserByEmail(email: string) {
  const rows = await (await db()).query(
    'SELECT id, name, email, password_hash FROM users WHERE email = ?', [email.toLowerCase()]);
  const row = rows[0];
  return row ? {
    id: String(row.id), name: String(row.name),
    email: String(row.email), password_hash: String(row.password_hash),
  } : undefined;
}

export async function createUser(name: string, email: string, password: string): Promise<SessionUser> {
  const user = { id: newId(), name: name.trim(), email: email.toLowerCase() };
  await (await db()).execute(
    'INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    [user.id, user.name, user.email, hashPassword(password), now()]);
  return user;
}

/* ---------------- projects & runs ---------------- */

function rowToProject(row: Record<string, unknown>): Project {
  return {
    id: String(row.id), name: String(row.name), description: String(row.description),
    topology: JSON.parse(String(row.topology)) as Topology,
    createdAt: String(row.created_at), updatedAt: String(row.updated_at),
  };
}

export async function listProjects(userId: string): Promise<Project[]> {
  const rows = await (await db()).query(
    'SELECT * FROM projects WHERE user_id = ? ORDER BY updated_at DESC', [userId]);
  return rows.map(rowToProject);
}

export async function getProject(userId: string, id: string): Promise<Project | null> {
  const rows = await (await db()).query(
    'SELECT * FROM projects WHERE id = ? AND user_id = ?', [id, userId]);
  return rows[0] ? rowToProject(rows[0]) : null;
}

export async function createProject(userId: string, name: string, description: string, topology: Topology): Promise<Project> {
  const project: Project = { id: newId(), name, description, topology, createdAt: now(), updatedAt: now() };
  await (await db()).execute(
    `INSERT INTO projects (id, user_id, name, description, topology, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [project.id, userId, name, description, JSON.stringify(topology), project.createdAt, project.updatedAt]);
  return project;
}

export async function updateProject(userId: string, id: string, patch: Partial<Pick<Project, 'name' | 'description' | 'topology'>>): Promise<Project | null> {
  const existing = await getProject(userId, id);
  if (!existing) return null;
  const next = { ...existing, ...patch, updatedAt: now() };
  await (await db()).execute(
    'UPDATE projects SET name = ?, description = ?, topology = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    [next.name, next.description, JSON.stringify(next.topology), next.updatedAt, id, userId]);
  return next;
}

export async function deleteProject(userId: string, id: string): Promise<boolean> {
  const info = await (await db()).execute(
    'DELETE FROM projects WHERE id = ? AND user_id = ?', [id, userId]);
  return info.changes > 0;
}

export async function saveRun(userId: string, projectId: string, result: SimulationResult): Promise<SavedRun> {
  const run: SavedRun = { id: newId(), projectId, result, createdAt: now() };
  await (await db()).execute(
    'INSERT INTO runs (id, project_id, user_id, result, created_at) VALUES (?, ?, ?, ?, ?)',
    [run.id, projectId, userId, JSON.stringify(result), run.createdAt]);
  return run;
}

export async function listRuns(userId: string, projectId: string, limit = 20): Promise<SavedRun[]> {
  const rows = await (await db()).query(
    'SELECT * FROM runs WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?',
    [projectId, userId, limit]);
  return rows.map((row) => ({
    id: String(row.id), projectId: String(row.project_id),
    result: JSON.parse(String(row.result)) as SimulationResult,
    createdAt: String(row.created_at),
  }));
}

/* ---------------- rate limiting ---------------- */

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Fixed-window limiter, per instance. Documented as such; a shared store is the scaling path. */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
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

/* ---------------- demo seed ---------------- */

export const DEMO_EMAIL = 'demo@faultline.dev';
export const DEMO_PASSWORD = 'faultline-demo';

async function seedDemo(database: QueryDb): Promise<void> {
  const existing = await database.query('SELECT id FROM users WHERE email = ?', [DEMO_EMAIL]);
  if (existing[0]) return;
  // Deterministic ids plus INSERT OR IGNORE (ON CONFLICT DO NOTHING on
  // Postgres) make concurrent cold starts seed exactly once.
  const userId = 'demo-user';
  await database.execute(
    'INSERT OR IGNORE INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    [userId, 'Demo Engineer', DEMO_EMAIL, hashPassword(DEMO_PASSWORD), now()]);
  for (const [i, template] of TEMPLATES.slice(0, 3).entries()) {
    // Stagger timestamps so the commerce platform (the richest demo) lists first.
    const stamp = new Date(Date.now() - i * 60_000).toISOString();
    await database.execute(
      `INSERT OR IGNORE INTO projects (id, user_id, name, description, topology, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [`demo-${template.id}`, userId, template.name, template.description,
        JSON.stringify(template.topology), stamp, stamp]);
  }
}
