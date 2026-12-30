import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { neon } from '@neondatabase/serverless';

/**
 * Dual-driver storage.
 *
 * Production (Vercel) sets DATABASE_URL to a Neon Postgres database and
 * uses the serverless HTTP driver, so data persists across deploys and
 * instances. Local development, Docker, and tests leave DATABASE_URL
 * unset and keep the original zero-dependency SQLite file through
 * Node's built-in driver.
 *
 * Business logic in server.ts is written once against QueryDb. SQL is
 * written in the SQLite dialect with ? placeholders; the Postgres driver
 * translates placeholders to $n and INSERT OR IGNORE to
 * INSERT ... ON CONFLICT DO NOTHING. Every statement in the codebase is
 * written to be valid in both dialects after that translation.
 */

export type Row = Record<string, unknown>;
export type DriverKind = 'postgres' | 'sqlite';

export interface QueryDb {
  kind: DriverKind;
  query(sql: string, params?: unknown[]): Promise<Row[]>;
  execute(sql: string, params?: unknown[]): Promise<{ changes: number }>;
}

export function selectDriver(env: { DATABASE_URL?: string; [key: string]: string | undefined } = process.env): DriverKind {
  return env.DATABASE_URL?.trim() ? 'postgres' : 'sqlite';
}

/** Translate the shared SQL dialect to Postgres. Exported for tests. */
export function toPostgresSql(sql: string): string {
  let out = sql;
  let ignore = false;
  if (/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i.test(out)) {
    ignore = true;
    out = out.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT INTO');
  }
  let n = 0;
  out = out.replace(/\?/g, () => `$${++n}`);
  if (ignore) out = `${out.trimEnd()} ON CONFLICT DO NOTHING`;
  return out;
}

function createPostgresDb(url: string): QueryDb {
  const sql = neon(url);
  return {
    kind: 'postgres',
    async query(text, params = []) {
      const rows = await sql.query(toPostgresSql(text), params as never[]);
      return rows as Row[];
    },
    async execute(text, params = []) {
      const result = await sql.query(toPostgresSql(text), params as never[], { fullResults: true });
      return { changes: result.rowCount ?? 0 };
    },
  };
}

const requireFn = createRequire(import.meta.url);

function sqlitePath(): string {
  const configured = process.env.DATABASE_PATH
    || (process.env.VERCEL ? '/tmp/faultline.db' : './data/faultline.db');
  return path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
}

function createSqliteDb(): QueryDb {
  const file = sqlitePath();
  mkdirSync(path.dirname(file), { recursive: true });
  const { DatabaseSync } = requireFn('node:sqlite');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw: any = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  return {
    kind: 'sqlite',
    async query(text, params = []) {
      // node:sqlite rows have a null prototype; spread into plain objects
      // so React Server Components can serialise them.
      return raw.prepare(text).all(...params).map((row: Row) => ({ ...row }));
    },
    async execute(text, params = []) {
      const info = raw.prepare(text).run(...params);
      return { changes: Number(info.changes) };
    },
  };
}

export function createDb(env: { DATABASE_URL?: string; [key: string]: string | undefined } = process.env): QueryDb {
  return selectDriver(env) === 'postgres'
    ? createPostgresDb(env.DATABASE_URL!.trim())
    : createSqliteDb();
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS schema_migrations (
     version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS users (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     email TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     expires_at TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)',
  `CREATE TABLE IF NOT EXISTS oauth_accounts (
     provider TEXT NOT NULL,
     provider_user_id TEXT NOT NULL,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at TEXT NOT NULL,
     PRIMARY KEY (provider, provider_user_id)
   )`,
  'CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user ON oauth_accounts(user_id)',
  `CREATE TABLE IF NOT EXISTS projects (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     topology TEXT NOT NULL,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_projects_user_updated ON projects(user_id, updated_at DESC)',
  `CREATE TABLE IF NOT EXISTS runs (
     id TEXT PRIMARY KEY,
     project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     result TEXT NOT NULL,
     created_at TEXT NOT NULL
   )`,
  'CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id, created_at DESC)',
];

/**
 * Idempotent schema creation. CREATE TABLE IF NOT EXISTS plus
 * ON CONFLICT DO NOTHING seeding makes concurrent cold starts safe.
 * JSON topology/result stay TEXT and timestamps stay ISO text in both
 * drivers, so API output shapes are identical.
 */
export async function migrate(db: QueryDb): Promise<void> {
  for (const statement of SCHEMA) await db.execute(statement);
  await db.execute(
    'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
    [1, new Date().toISOString()],
  );
}
