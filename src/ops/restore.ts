/**
 * Product-neutral restore (Worked All 008 research R7), re-derived from War Machines'
 * `scripts/restore.ts` (read, not changed):
 *
 *   1. read the manifest and file, decrypt, verify the sha256;
 *   2. refuse a backup whose migrations this site doesn't have (a newer site);
 *   3. classify the target; a target holding rows in any key table needs `forceOverwrite` and the
 *      database's name typed (`confirmName`), and gets a pre-restore backup first;
 *   4. drop every user table, children first;
 *   5. load the dump through a D1 binding (bound parameters: no 100 KB statement limit), tables
 *      first, then rows parents first, then indexes and triggers;
 *   6. apply later migrations (`wrangler d1 migrations apply`);
 *   7. verify row counts and migrations against the manifest.
 *
 * Steps 1–3 change nothing. A failure from step 4 on is reported with what to do next.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { DecryptError, decryptBackup, DEFAULT_MAGIC, isEncrypted } from './backup-crypto.js';
import { createBackup, d1DatabaseName, manifestPathFor, migrationsOf, rowCounts, sha256, type BackupManifest, type BackupProduct } from './backup.js';
import { openD1 } from './d1-binding.js';
import { dropOrder } from './drop-order.js';
import { parseInsert, splitStatements, userTables, type SqlValue } from './sql-dump.js';
import { wranglerPersistDir, wranglerRunner, type WranglerRunner } from './wrangler-runner.js';

export class RestoreRefused extends Error {
  constructor(
    readonly code:
      | 'MANIFEST_MISSING'
      | 'FORMAT_MISMATCH'
      | 'DECRYPT_FAILED'
      | 'PASSPHRASE_REQUIRED'
      | 'CHECKSUM_MISMATCH'
      | 'NEWER_BACKUP'
      | 'TARGET_NOT_EMPTY'
      | 'CONFIRMATION_MISMATCH',
    message: string,
  ) {
    super(message);
    this.name = 'RestoreRefused';
  }
}

export type TargetClass = 'empty' | 'schema-only' | 'has-data';

export interface RestoreReport {
  ok: boolean;
  dryRun: boolean;
  file: string;
  database: string;
  environment: 'local' | 'remote';
  targetClass: TargetClass;
  targetCounts: Record<string, number>;
  manifest: BackupManifest;
  preRestoreFile: string | null;
  statements: number;
  rowCounts: { table: string; expected: number; actual: number; ok: boolean }[];
  migrations: { expected: string[]; actual: string[]; ok: boolean };
  /** Set when a step after the first change failed. */
  failed?: { step: 'drop' | 'load' | 'migrate' | 'verify'; message: string; preRestoreFile?: string; advice: string };
}

export interface RestoreOptions {
  product: BackupProduct;
  file: string;
  configPath: string;
  binding: string;
  remote: boolean;
  persistTo?: string;
  /** The product's migrations folder (for the "newer site" check). */
  migrationsDir: string;
  /** Asked only when the file is encrypted. */
  passphrase?: string | (() => Promise<string>);
  forceOverwrite?: boolean;
  confirmName?: string;
  preBackupDir: string;
  dryRun?: boolean;
  database?: string;
  wrangler?: WranglerRunner;
  now?: Date;
}

const BATCH = 100;
const DEFER = 'PRAGMA defer_foreign_keys = TRUE';

const bindable = (v: SqlValue) => (v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v);

async function classify(db: D1Database, keyTables: readonly string[]): Promise<{ cls: TargetClass; counts: Record<string, number> }> {
  const tables = (await userTables(db)).map((t) => t.name);
  if (tables.length === 0) return { cls: 'empty', counts: {} };
  const counts: Record<string, number> = {};
  for (const t of keyTables.filter((k) => tables.includes(k)))
    counts[t] = (await db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).first<{ n: number }>())?.n ?? 0;
  return { cls: Object.values(counts).some((n) => n > 0) ? 'has-data' : 'schema-only', counts };
}

/** Loads a dump: CREATE TABLEs, then each table's rows parents first, then indexes, triggers and views. */
async function load(db: D1Database, sql: string): Promise<number> {
  const creates: string[] = [];
  const rows = new Map<string, { columns: string[]; values: SqlValue[] }[]>();
  const later: string[] = [];
  let n = 0;
  for (const s of splitStatements(sql)) {
    if (/^PRAGMA\b/i.test(s) || /^(BEGIN|COMMIT)\b/i.test(s)) continue;
    const ins = parseInsert(s);
    if (ins) {
      if (/^sqlite_/i.test(ins.table) || /^_cf_/i.test(ins.table)) continue;
      (rows.get(ins.table) ?? rows.set(ins.table, []).get(ins.table)!).push({ columns: ins.columns, values: ins.values });
    } else if (/^CREATE\s+TABLE\b/i.test(s)) creates.push(s);
    else later.push(s);
    n++;
  }
  for (let i = 0; i < creates.length; i += BATCH) await db.batch(creates.slice(i, i + BATCH).map((s) => db.prepare(s)));
  const parentsFirst = (await dropOrder(db)).reverse();
  for (const table of [...parentsFirst, ...[...rows.keys()].filter((t) => !parentsFirst.includes(t))]) {
    const list = rows.get(table) ?? [];
    for (let i = 0; i < list.length; i += BATCH) {
      const stmts = list.slice(i, i + BATCH).map((r) => {
        const cols = r.columns.length ? `(${r.columns.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')})` : '';
        return db
          .prepare(`INSERT INTO "${table.replace(/"/g, '""')}" ${cols} VALUES (${r.values.map((_, k) => `?${k + 1}`).join(',')})`)
          .bind(...r.values.map(bindable));
      });
      await db.batch([db.prepare(DEFER), ...stmts]);
    }
  }
  for (let i = 0; i < later.length; i += BATCH) await db.batch(later.slice(i, i + BATCH).map((s) => db.prepare(s)));
  return n;
}

export async function restoreBackup(o: RestoreOptions): Promise<RestoreReport> {
  const run = o.wrangler ?? wranglerRunner;
  const environment = o.remote ? 'remote' : 'local';
  const target = { configPath: o.configPath, binding: o.binding, remote: o.remote, ...(o.persistTo ? { persistTo: o.persistTo } : {}) };

  // 1. The file and its manifest (nothing is changed until step 4).
  const manifestFile = manifestPathFor(o.file);
  if (!existsSync(manifestFile))
    throw new RestoreRefused('MANIFEST_MISSING', `No manifest beside the backup (${manifestFile}); its checksum can't be verified, so it won't be restored.`);
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as BackupManifest;
  if (manifest.format !== o.product.format) throw new RestoreRefused('FORMAT_MISMATCH', `This is a "${manifest.format}" backup, not "${o.product.format}".`);
  const raw = new Uint8Array(readFileSync(o.file));
  const magic = o.product.magic ?? DEFAULT_MAGIC;
  let passphrase: string | undefined;
  let plain: Uint8Array = raw;
  if (isEncrypted(raw, magic)) {
    if (o.passphrase === undefined) throw new RestoreRefused('PASSPHRASE_REQUIRED', 'The backup is encrypted; its passphrase is needed.');
    passphrase = typeof o.passphrase === 'function' ? await o.passphrase() : o.passphrase;
    try {
      plain = decryptBackup(raw, passphrase, magic);
    } catch (e) {
      if (e instanceof DecryptError) throw new RestoreRefused('DECRYPT_FAILED', e.message);
      throw e;
    }
  }
  if (sha256(plain) !== manifest.sha256)
    throw new RestoreRefused('CHECKSUM_MISMATCH', 'The backup does not match its manifest’s checksum (damaged or changed); nothing was restored.');

  // 2. A backup from a newer site has migrations this one doesn't.
  const known = new Set(existsSync(o.migrationsDir) ? readdirSync(o.migrationsDir).filter((f) => f.endsWith('.sql')) : []);
  const unknown = manifest.migrations.filter((m) => !known.has(m));
  if (unknown.length)
    throw new RestoreRefused(
      'NEWER_BACKUP',
      `The backup was made by a newer version (${manifest.product} ${manifest.productVersion}) with migrations this one doesn't have: ${unknown.join(', ')}. Update first, then restore.`,
    );

  // 3. The target.
  const database = o.database ?? (await d1DatabaseName(o.configPath, o.binding));
  let { db, dispose } = await openD1(target);
  let cls: TargetClass;
  let counts: Record<string, number>;
  try {
    ({ cls, counts } = await classify(db, o.product.keyTables));
  } catch (e) {
    await dispose();
    throw e;
  }
  const report: RestoreReport = {
    ok: true,
    dryRun: Boolean(o.dryRun),
    file: o.file,
    database,
    environment,
    targetClass: cls,
    targetCounts: counts,
    manifest,
    preRestoreFile: null,
    statements: 0,
    rowCounts: [],
    migrations: { expected: manifest.migrations, actual: [], ok: true },
  };
  if (o.dryRun) {
    await dispose();
    return report;
  }
  if (cls === 'has-data') {
    if (!o.forceOverwrite) {
      await dispose();
      throw new RestoreRefused(
        'TARGET_NOT_EMPTY',
        `${database} (${environment}) already holds data (${Object.entries(counts)
          .map(([k, v]) => `${k} ${v}`)
          .join(', ')}). To replace all of it, add --force-overwrite and type its name; a backup of it is taken first.`,
      );
    }
    if (o.confirmName !== database) {
      await dispose();
      throw new RestoreRefused('CONFIRMATION_MISMATCH', `The name typed (${o.confirmName ?? 'nothing'}) isn't ${database}; nothing was changed.`);
    }
    await dispose();
    const pre = await createBackup({
      product: o.product,
      configPath: o.configPath,
      binding: o.binding,
      remote: o.remote,
      ...(o.persistTo ? { persistTo: o.persistTo } : {}),
      outDir: o.preBackupDir,
      suffix: 'prerestore',
      database,
      wrangler: run,
      ...(passphrase ? { passphrase } : {}),
      ...(o.now ? { now: o.now } : {}),
    });
    report.preRestoreFile = pre.file;
    ({ db, dispose } = await openD1(target));
  }

  const fail = (step: NonNullable<RestoreReport['failed']>['step'], e: unknown): RestoreReport => {
    const message = e instanceof Error ? e.message : String(e);
    report.ok = false;
    report.failed = {
      step,
      message,
      ...(report.preRestoreFile ? { preRestoreFile: report.preRestoreFile } : {}),
      advice: report.preRestoreFile
        ? `The database may be incomplete. What it held before is in ${report.preRestoreFile}: restore that file (with --force-overwrite), or use the platform's point-in-time recovery.`
        : 'The database may be incomplete. It was empty before, so restore again once the problem is fixed, or use the platform’s point-in-time recovery.',
    };
    return report;
  };

  // 4–5. Replace the contents.
  let step: 'drop' | 'load' = 'drop';
  try {
    const order = await dropOrder(db);
    await db.batch([db.prepare(DEFER), ...order.map((t) => db.prepare(`DROP TABLE IF EXISTS "${t.replace(/"/g, '""')}"`))]);
    step = 'load';
    report.statements = await load(db, new TextDecoder().decode(plain));
  } catch (e) {
    await dispose();
    return fail(step, e);
  }
  await dispose();

  // 6. Later migrations.
  const r = await run([
    'd1',
    'migrations',
    'apply',
    database,
    o.remote ? '--remote' : '--local',
    ...(!o.remote && o.persistTo ? ['--persist-to', wranglerPersistDir(o.persistTo)] : []),
    '-c',
    o.configPath,
  ]).catch((e: unknown) => ({ code: 1, stdout: '', stderr: e instanceof Error ? e.message : String(e) }));
  if (r.code !== 0) return fail('migrate', new Error(`wrangler d1 migrations apply failed: ${(r.stderr || r.stdout).trim().slice(0, 500)}`));

  // 7. Verify.
  try {
    ({ db, dispose } = await openD1(target));
    try {
      const actual = await rowCounts(db);
      report.rowCounts = Object.entries(manifest.rowCounts).map(([table, expected]) => ({
        table,
        expected,
        actual: actual[table] ?? 0,
        ok: (actual[table] ?? 0) === expected,
      }));
      const mig = await migrationsOf(db);
      report.migrations = { expected: manifest.migrations, actual: mig, ok: manifest.migrations.every((m, i) => mig[i] === m) };
    } finally {
      await dispose();
    }
  } catch (e) {
    return fail('verify', e);
  }
  report.ok = report.rowCounts.every((x) => x.ok) && report.migrations.ok;
  return report;
}
