/**
 * `openD1` (Worked All 003 T011): a real D1 binding for local tooling, local (Miniflare) or remote
 * (wrangler remote bindings), so organiser CLIs use prepared statements, never literal SQL.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { openD1 } from './index.js';

const dir = mkdtempSync(join(tmpdir(), 'radio-kit-d1-'));
const configPath = join(dir, 'wrangler.jsonc');
writeFileSync(
  configPath,
  `// test config\n{\n  "name": "kit-d1-test",\n  "compatibility_date": "2026-11-20",\n  "d1_databases": [{ "binding": "DB", "database_name": "kit-test", "database_id": "00000000-0000-0000-0000-000000000000" }],\n}\n`,
);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('openD1', () => {
  it('opens a local D1 binding where bound parameters carry values over the 100 KB statement limit', async () => {
    const { db, dispose } = await openD1({ configPath, binding: 'DB', remote: false, persistTo: join(dir, 'state') });
    try {
      await db.prepare('CREATE TABLE IF NOT EXISTS big (id INTEGER PRIMARY KEY, body TEXT)').run();
      const body = 'x'.repeat(300_000);
      await db.prepare('INSERT INTO big (id, body) VALUES (?, ?)').bind(1, body).run();
      const row = await db.prepare('SELECT length(body) AS n FROM big WHERE id = ?').bind(1).first<{ n: number }>();
      expect(row?.n).toBe(300_000);
    } finally {
      await dispose();
    }
  }, 60_000);

  it('defaults to the state directory beside the config, as wrangler d1 --local --config does', async () => {
    let seen: { persist?: unknown } = {};
    const fakeProxy = async (o: { persist?: unknown }) => {
      seen = o;
      return { env: { DB: {} }, dispose: async () => {} };
    };
    const { dispose } = await openD1({ configPath, binding: 'DB', remote: false, getPlatformProxy: fakeProxy as never });
    expect(seen.persist).toEqual({ path: join(dir, '.wrangler', 'state', 'v3') });
    await dispose();
  });

  it('refuses a binding the config does not declare', async () => {
    await expect(openD1({ configPath, binding: 'NOPE', remote: false, persistTo: join(dir, 'state') })).rejects.toThrow(/no D1 binding "NOPE"/);
  }, 60_000);

  it('in remote mode, passes a derived config with the binding marked remote and removes it afterwards', async () => {
    let seen: { configPath?: string; remoteBindings?: boolean; persist?: unknown } = {};
    let derived = '';
    const fakeProxy = async (opts: { configPath?: string; remoteBindings?: boolean; persist?: unknown }) => {
      seen = opts;
      derived = readFileSync(opts.configPath!, 'utf8');
      return { env: { DB: { prepare: () => null } }, dispose: async () => {} };
    };
    const { dispose } = await openD1({ configPath, binding: 'DB', remote: true, getPlatformProxy: fakeProxy as never });
    expect(seen.remoteBindings).toBe(true);
    expect(seen.configPath).not.toBe(configPath);
    expect(JSON.parse(derived).d1_databases[0]).toMatchObject({ binding: 'DB', remote: true });
    await dispose();
    expect(() => readFileSync(seen.configPath!)).toThrow();
  });
});
