import { describe, expect, it } from 'vitest';
import { selectDriver, toPostgresSql } from '@/lib/db';

describe('driver selection', () => {
  it('uses Postgres when DATABASE_URL is set', () => {
    expect(selectDriver({ DATABASE_URL: 'postgres://user:pass@host/db' }))
      .toBe('postgres');
  });
  it('uses SQLite when DATABASE_URL is unset or blank', () => {
    expect(selectDriver({})).toBe('sqlite');
    expect(selectDriver({ DATABASE_URL: '  ' })).toBe('sqlite');
  });
});

describe('postgres SQL translation', () => {
  it('rewrites ? placeholders to $n in order', () => {
    expect(toPostgresSql('SELECT * FROM projects WHERE id = ? AND user_id = ?'))
      .toBe('SELECT * FROM projects WHERE id = $1 AND user_id = $2');
  });
  it('rewrites INSERT OR IGNORE to ON CONFLICT DO NOTHING', () => {
    expect(toPostgresSql('INSERT OR IGNORE INTO users (id, email) VALUES (?, ?)'))
      .toBe('INSERT INTO users (id, email) VALUES ($1, $2) ON CONFLICT DO NOTHING');
  });
  it('leaves plain statements untouched apart from placeholders', () => {
    expect(toPostgresSql('DELETE FROM sessions WHERE token_hash = ?'))
      .toBe('DELETE FROM sessions WHERE token_hash = $1');
  });
});
