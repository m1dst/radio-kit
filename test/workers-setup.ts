/** Applies `test/schema.sql` (plus the test policy's own audit table) to a clean D1 before each test. */
import { env } from 'cloudflare:test';
import { beforeEach } from 'vitest';
import schema from './schema.sql?raw';

const TEST_ONLY = [
  'CREATE TABLE test_audit (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail_json TEXT)',
  'CREATE TABLE test_records (player_id INTEGER NOT NULL, fp TEXT NOT NULL, scope TEXT NOT NULL, last_import_id TEXT NOT NULL, PRIMARY KEY (player_id, fp))',
];

function statements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

beforeEach(async () => {
  const db = (env as unknown as { DB: D1Database }).DB;
  const tables = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
    .all<{ name: string }>();
  await db.batch([db.prepare('PRAGMA foreign_keys = OFF'), ...tables.results.map((t) => db.prepare(`DROP TABLE IF EXISTS "${t.name}"`))]);
  await db.batch([...statements(schema), ...TEST_ONLY].map((s) => db.prepare(s)));
});
