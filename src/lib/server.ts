import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { cookies } from 'next/headers';
import { TEMPLATES } from './templates';
import type { Project, SavedRun, SimulationResult, Topology } from './types';

/**
 * Server-only data layer.
 *
 * Storage is SQLite through Node's built-in driver: zero native
 * dependencies, one file, trivially backed up, and honest about scale.
 * The schema is created by an idempotent migration on first use; the
 * demo account is seeded once so the product can be explored in seconds.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const requireFn = createRequire(import.meta.url);
let db: Db | null = null;

function databasePath(): string {
  // On Vercel the filesystem is read-only except /tmp, and instances are
  // ephemeral: the demo re-seeds per instance and data does not persist
  // across deploys. Local/Docker runs keep the durable file below.
  const configured = process.env.DATABASE_PATH
    || (process.env.VERCEL ? '/tmp/faultline.db' : './data/faultline.db');
  return path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
}

export function getDb(): Db {
  if (db) return db;
  const file = databasePath();
  mkdirSync(path.dirname(file), { recursive: true });
  const { DatabaseSync } = requireFn('node:sqlite');
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      topology TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_projects_user_updated ON projects(user_id, updated_at DESC);
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      result TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id, created_at DESC);
    INSERT OR IGNORE INTO schema_migrations (version, applied_at)
      VALUES (1, datetime('now'));
  `);
  if (process.env.SEED_DEMO !== '0') seedDemo(db);
  return db;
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
  const [, salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

const tokenHash = (token: string) =>
  createHash('sha256').update(`${process.env.SESSION_SECRET || 'faultline-dev-secret'}:${token}`).digest('hex');

const sessionSecret = () => process.env.SESSION_SECRET || 'faultline-dev-secret';

/**
 * Sessions are signed, self-contained tokens (payload + HMAC), verified
 * without a database lookup. That matters on serverless hosts where each
 * instance has its own ephemeral filesystem: a session created by one
 * instance must still verify on another. The sessions table is kept as a
 * revocation record for single-node deployments.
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
  const profile = user ?? (() => {
    const row = getDb().prepare('SELECT id, name, email FROM users WHERE id = ?').get(userId);
    return row ? { id: row.id, name: row.name, email: row.email } : { id: userId, name: '', email: '' };
  })();
  const token = signSession(profile, expires);
  try {
    getDb().prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash(token), userId, expires.toISOString(), now());
  } catch { /* revocation record is best-effort on ephemeral hosts */ }
  const store = await cookies();
  store.set('faultline_session', token, {
    httpOnly: true, sameSite: 'lax', path: '/', expires,
    secure: Boolean(process.env.VERCEL) || (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE === '1'),
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get('faultline_session')?.value;
  if (token) getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
  store.delete('faultline_session');
}

export interface SessionUser { id: string; name: string; email: string }

export async function currentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get('faultline_session')?.value;
  if (!token) return null;
  const signed = verifySession(token);
  if (signed) return signed;
  // Legacy opaque tokens: look the session up in the database.
  const row = getDb().prepare(`
    SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(tokenHash(token), now()) as SessionUser | undefined;
  return row ? { id: row.id, name: row.name, email: row.email } : null;
}

/* ---------------- users ---------------- */

export function findUserByEmail(email: string) {
  return getDb().prepare('SELECT id, name, email, password_hash FROM users WHERE email = ?')
    .get(email.toLowerCase()) as { id: string; name: string; email: string; password_hash: string } | undefined;
}

export function createUser(name: string, email: string, password: string): SessionUser {
  const user = { id: newId(), name: name.trim(), email: email.toLowerCase() };
  getDb().prepare('INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, user.name, user.email, hashPassword(password), now());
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

export function listProjects(userId: string): Project[] {
  const rows = getDb().prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY updated_at DESC').all(userId);
  return rows.map(rowToProject);
}

export function getProject(userId: string, id: string): Project | null {
  const row = getDb().prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?').get(id, userId);
  return row ? rowToProject(row) : null;
}

export function createProject(userId: string, name: string, description: string, topology: Topology): Project {
  const project: Project = { id: newId(), name, description, topology, createdAt: now(), updatedAt: now() };
  getDb().prepare(`INSERT INTO projects (id, user_id, name, description, topology, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(project.id, userId, name, description, JSON.stringify(topology), project.createdAt, project.updatedAt);
  return project;
}

export function updateProject(userId: string, id: string, patch: Partial<Pick<Project, 'name' | 'description' | 'topology'>>): Project | null {
  const existing = getProject(userId, id);
  if (!existing) return null;
  const next = { ...existing, ...patch, updatedAt: now() };
  getDb().prepare('UPDATE projects SET name = ?, description = ?, topology = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .run(next.name, next.description, JSON.stringify(next.topology), next.updatedAt, id, userId);
  return next;
}

export function deleteProject(userId: string, id: string): boolean {
  const info = getDb().prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(id, userId);
  return Number(info.changes) > 0;
}

export function saveRun(userId: string, projectId: string, result: SimulationResult): SavedRun {
  const run: SavedRun = { id: newId(), projectId, result, createdAt: now() };
  getDb().prepare('INSERT INTO runs (id, project_id, user_id, result, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(run.id, projectId, userId, JSON.stringify(result), run.createdAt);
  return run;
}

export function listRuns(userId: string, projectId: string, limit = 20): SavedRun[] {
  const rows = getDb().prepare('SELECT * FROM runs WHERE project_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(projectId, userId, limit);
  return rows.map((row: Record<string, unknown>) => ({
    id: String(row.id), projectId: String(row.project_id),
    result: JSON.parse(String(row.result)) as SimulationResult,
    createdAt: String(row.created_at),
  }));
}

/* ---------------- rate limiting ---------------- */

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Fixed-window limiter. Enough for a single-node deployment; documented as such. */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const t = Date.now();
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

function seedDemo(database: Db): void {
  const existing = database.prepare('SELECT id FROM users WHERE email = ?').get(DEMO_EMAIL);
  if (existing) return;
  const userId = 'demo-user';
  database.prepare('INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(userId, 'Demo Engineer', DEMO_EMAIL, hashPassword(DEMO_PASSWORD), now());
  TEMPLATES.slice(0, 3).forEach((template, i) => {
    // Stagger timestamps so the commerce platform (the richest demo) lists first.
    const stamp = new Date(Date.now() - i * 60_000).toISOString();
    database.prepare(`INSERT INTO projects (id, user_id, name, description, topology, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(`demo-${template.id}`, userId, template.name, template.description,
        JSON.stringify(template.topology), stamp, stamp);
  });
}
