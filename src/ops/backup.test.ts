/**
 * Product-neutral backup and restore (Worked All 008 T022; research R7): drop order, manifests, a
 * local export and restore round trip, and every guard (tamper, newer migrations, non-empty
 * target, wrong passphrase, dry run, a failure part-way). Local D1 through `openD1`; Wrangler is
 * a fake runner (only `migrations apply` and `--version` are asked of it locally).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBackup, dropOrder, openD1, restoreBackup, RestoreRefused, type BackupProduct, type WranglerRunner } from './index.js';

const root = mkdtempSync(join(tmpdir(), 'radio-kit-backup-'));
const configPath = join(root, 'wrangler.jsonc');
writeFileSync(
  configPath,
  `{ "name": "kit-backup", "compatibility_date": "2026-11-20", "d1_databases": [{ "binding": "DB", "database_name": "kit-db", "database_id": "00000000-0000-0000-0000-000000000000" }] }\n`,
);
const migrationsDir = join(root, 'migrations');
mkdirSync(migrationsDir);
for (const m of ['0001_people.sql', '0002_things.sql']) writeFileSync(join(migrationsDir, m), '-- test\n');
afterAll(() => rmSync(root, { recursive: true, force: true }));

const product: BackupProduct = {
  name: 'kit-test',
  format: 'kit-test-backup/1',
  version: '9.9.9',
  fileStem: 'kit',
  keyTables: ['people', 'things'],
  magic: 'KTBAK1',
  encryptedExtension: 'kitbak',
};
const calls: string[][] = [];
const fakeWrangler: WranglerRunner = async (args) => {
  calls.push(args);
  return { code: 0, stdout: args.includes('--version') ? '4.170.0' : 'No migrations to apply!', stderr: '' };
};
const PASS = 'a long enough passphrase';
let n = 0;
const fresh = () => join(root, `state-${++n}`, 'v3');

const SCHEMA = [
  'CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)',
  'CREATE TABLE people (id INTEGER PRIMARY KEY, call TEXT NOT NULL, note TEXT)',
  'CREATE TABLE things (person INTEGER NOT NULL REFERENCES people (id), k TEXT NOT NULL, body TEXT, bin BLOB, PRIMARY KEY (person, k)) WITHOUT ROWID',
  'CREATE TABLE tags (thing_person INTEGER NOT NULL, thing_k TEXT NOT NULL, tag TEXT NOT NULL, FOREIGN KEY (thing_person, thing_k) REFERENCES things (person, k))',
  'CREATE TABLE log (id INTEGER PRIMARY KEY, at INTEGER NOT NULL)',
  "CREATE TRIGGER log_no_delete BEFORE DELETE ON log BEGIN SELECT RAISE(ABORT, 'log is append-only'); END",
  'CREATE INDEX things_k ON things (k)',
];

async function seed(persistTo: string, people = 3) {
  const { db, dispose } = await openD1({ configPath, binding: 'DB', remote: false, persistTo });
  try {
    for (const s of SCHEMA) await db.prepare(s).run();
    await db.batch([
      db.prepare("INSERT INTO d1_migrations (name) VALUES ('0001_people.sql'), ('0002_things.sql')"),
      ...Array.from({ length: people }, (_, i) =>
        db.prepare('INSERT INTO people (id, call, note) VALUES (?1, ?2, ?3)').bind(i + 1, `G${i}ABC`, i === 0 ? "it's\nmulti-line; with 'quotes'" : null),
      ),
      db.prepare('INSERT INTO things (person, k, body, bin) VALUES (1, ?1, ?2, ?3)').bind('big', 'x'.repeat(250_000), new Uint8Array([0, 1, 255]).buffer),
      db.prepare("INSERT INTO things (person, k, body) VALUES (2, 'small', 'y')"),
      db.prepare("INSERT INTO tags (thing_person, thing_k, tag) VALUES (1, 'big', 't1'), (2, 'small', 't2')"),
      db.prepare('INSERT INTO log (id, at) VALUES (1, 100), (2, 200)'),
    ]);
  } finally {
    await dispose();
  }
}

async function snapshot(persistTo: string) {
  const { db, dispose } = await openD1({ configPath, binding: 'DB', remote: false, persistTo });
  try {
    const out: Record<string, unknown[]> = {};
    for (const t of ['people', 'things', 'tags', 'log', 'd1_migrations']) {
      const r = await db
        .prepare(`SELECT * FROM ${t} ORDER BY 1, 2`)
        .all()
        .catch(() => ({ results: ['missing'] }));
      out[t] = r.results.map((x) =>
        t === 'd1_migrations'
          ? (x as { name: string }).name
          : t === 'things'
            ? { ...(x as object), bin: (x as { bin: unknown }).bin ? [...new Uint8Array((x as { bin: ArrayBuffer }).bin)] : null }
            : x,
      );
    }
    return out;
  } finally {
    await dispose();
  }
}

const base = (persistTo: string) => ({ product, configPath, binding: 'DB', remote: false, persistTo, wrangler: fakeWrangler });

describe('backup and restore', () => {
  const source = fresh();
  let plainFile = '';
  let sealedFile = '';
  beforeAll(async () => {
    await seed(source);
  }, 120_000);

  it('dropOrder puts children before parents', async () => {
    const { db, dispose } = await openD1({ configPath, binding: 'DB', remote: false, persistTo: source });
    try {
      const order = await dropOrder(db);
      expect(order.indexOf('tags')).toBeLessThan(order.indexOf('things'));
      expect(order.indexOf('things')).toBeLessThan(order.indexOf('people'));
      expect(order).toContain('d1_migrations');
      expect(order.some((t) => t.startsWith('_cf_') || t.startsWith('sqlite_'))).toBe(false);
    } finally {
      await dispose();
    }
  });

  it('createBackup writes the SQL and a manifest without personal data', async () => {
    const out = join(root, 'backups');
    const r = await createBackup({ ...base(source), outDir: out, now: new Date(Date.UTC(2027, 5, 1, 12, 30)) });
    plainFile = r.file;
    expect(r.file).toBe(join(out, 'kit-local-kit-db-20270601T123000Z.sql'));
    expect(r.manifestFile).toBe(join(out, 'kit-local-kit-db-20270601T123000Z.manifest.json'));
    const sql = readFileSync(r.file);
    expect(r.manifest).toMatchObject({
      format: 'kit-test-backup/1',
      product: 'kit-test',
      productVersion: '9.9.9',
      environment: 'local',
      database: 'kit-db',
      createdAt: '2027-06-01T12:30:00.000Z',
      file: 'kit-local-kit-db-20270601T123000Z.sql',
      encrypted: false,
      sizeBytes: sql.length,
      sha256: createHash('sha256').update(sql).digest('hex'),
      rowCounts: { people: 3, things: 2, tags: 2, log: 2 },
      migrations: ['0001_people.sql', '0002_things.sql'],
    });
    expect(r.manifest.kitVersion).toMatch(/^\d/);
    expect(JSON.parse(readFileSync(r.manifestFile, 'utf8'))).toEqual(r.manifest);
    expect(readFileSync(r.manifestFile, 'utf8')).not.toMatch(/G0ABC|multi-line/);
    expect(sql.toString()).toMatch(/^PRAGMA defer_foreign_keys=TRUE;\n/);
  });

  it('--encrypt leaves only the sealed file and its manifest', async () => {
    const out = join(root, 'sealed');
    const r = await createBackup({ ...base(source), outDir: out, passphrase: PASS, now: new Date(Date.UTC(2027, 5, 2)) });
    sealedFile = r.file;
    expect(readdirSync(out).sort()).toEqual(['kit-local-kit-db-20270602T000000Z.manifest.json', 'kit-local-kit-db-20270602T000000Z.kitbak'].sort());
    expect(r.manifest.encrypted).toBe(true);
    expect(new TextDecoder().decode(readFileSync(r.file).subarray(0, 6))).toBe('KTBAK1');
  });

  it('restores into an empty database: every table, value and migration matches', async () => {
    const target = fresh();
    const report = await restoreBackup({ ...base(target), file: plainFile, migrationsDir, preBackupDir: join(root, 'pre') });
    expect(report.ok).toBe(true);
    expect(report.targetClass).toBe('empty');
    expect(report.preRestoreFile).toBeNull();
    expect(report.rowCounts.every((r) => r.ok)).toBe(true);
    expect(await snapshot(target)).toEqual(await snapshot(source));
    expect(calls.some((c) => c.join(' ').includes('migrations apply kit-db --local --persist-to'))).toBe(true);
    // The trigger came back too.
    const { db, dispose } = await openD1({ configPath, binding: 'DB', remote: false, persistTo: target });
    try {
      await expect(db.prepare('DELETE FROM log').run()).rejects.toThrow(/append-only/);
    } finally {
      await dispose();
    }
  });

  it('restores an encrypted backup with the passphrase; a wrong one changes nothing', async () => {
    const target = fresh();
    await expect(
      restoreBackup({ ...base(target), file: sealedFile, migrationsDir, preBackupDir: join(root, 'pre'), passphrase: 'not the passphrase' }),
    ).rejects.toThrow(/wrong passphrase/);
    expect(existsSync(target)).toBe(false);
    const report = await restoreBackup({ ...base(target), file: sealedFile, migrationsDir, preBackupDir: join(root, 'pre'), passphrase: async () => PASS });
    expect(report.ok).toBe(true);
    expect(await snapshot(target)).toEqual(await snapshot(source));
  });

  it('refuses a tampered file before any change', async () => {
    const bad = join(root, 'tampered.sql');
    writeFileSync(bad, readFileSync(plainFile, 'utf8').replace('G1ABC', 'G1ABD'));
    writeFileSync(bad.replace('.sql', '.manifest.json'), readFileSync(plainFile.replace('.sql', '.manifest.json')));
    const target = fresh();
    const e = await restoreBackup({ ...base(target), file: bad, migrationsDir, preBackupDir: join(root, 'pre') }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(RestoreRefused);
    expect((e as RestoreRefused).code).toBe('CHECKSUM_MISMATCH');
    expect(existsSync(target)).toBe(false);
  });

  it('refuses a backup from a newer site: migrations this one lacks', async () => {
    const dir = join(root, 'old-migrations');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '0001_people.sql'), '');
    const e = (await restoreBackup({ ...base(fresh()), file: plainFile, migrationsDir: dir, preBackupDir: join(root, 'pre') }).catch(
      (x: unknown) => x,
    )) as RestoreRefused;
    expect(e.code).toBe('NEWER_BACKUP');
    expect(e.message).toMatch(/0002_things\.sql/);
  });

  it('refuses a non-empty target without --force-overwrite and the typed name; with both, a pre-restore backup comes first', async () => {
    const target = fresh();
    await seed(target, 5);
    const pre = join(root, 'pre-1');
    const opts = { ...base(target), file: plainFile, migrationsDir, preBackupDir: pre };
    expect(((await restoreBackup(opts).catch((x: unknown) => x)) as RestoreRefused).code).toBe('TARGET_NOT_EMPTY');
    expect(((await restoreBackup({ ...opts, forceOverwrite: true, confirmName: 'kit' }).catch((x: unknown) => x)) as RestoreRefused).code).toBe(
      'CONFIRMATION_MISMATCH',
    );
    expect((await snapshot(target)).people).toHaveLength(5);
    const dry = await restoreBackup({ ...opts, dryRun: true });
    expect(dry).toMatchObject({ ok: true, dryRun: true, targetClass: 'has-data' });
    expect((await snapshot(target)).people).toHaveLength(5);
    const report = await restoreBackup({ ...opts, forceOverwrite: true, confirmName: 'kit-db' });
    expect(report.ok).toBe(true);
    expect(report.preRestoreFile).toMatch(/kit-local-kit-db-.*-prerestore\.sql$/);
    expect(JSON.parse(readFileSync(report.preRestoreFile!.replace(/\.sql$/, '.manifest.json'), 'utf8')).rowCounts.people).toBe(5);
    expect((await snapshot(target)).people).toHaveLength(3);
  });

  it('a failure after the first change says how to recover', async () => {
    const target = fresh();
    await seed(target, 4);
    const failing: WranglerRunner = async (args) => (args.includes('apply') ? { code: 1, stdout: '', stderr: 'boom' } : fakeWrangler(args));
    const report = await restoreBackup({
      ...base(target),
      wrangler: failing,
      file: plainFile,
      migrationsDir,
      preBackupDir: join(root, 'pre-2'),
      forceOverwrite: true,
      confirmName: 'kit-db',
    });
    expect(report.ok).toBe(false);
    expect(report.failed).toMatchObject({ step: 'migrate', message: expect.stringMatching(/boom/) });
    expect(report.failed!.preRestoreFile).toMatch(/prerestore\.sql$/);
    expect(report.failed!.advice).toMatch(/may be incomplete/);

    const empty = fresh();
    const r2 = await restoreBackup({ ...base(empty), wrangler: failing, file: plainFile, migrationsDir, preBackupDir: join(root, 'pre-3') });
    expect(r2.failed!.preRestoreFile).toBeUndefined();
    expect(r2.failed!.advice).toMatch(/restore again/);
  });
});
