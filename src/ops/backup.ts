/**
 * Product-neutral database backups (Worked All 008 research R7; constitution VI: one copy, here).
 * Re-derived from War Machines' tested `scripts/backup.ts` (read, not changed): a SQL export in
 * `wrangler d1 export`'s format and a manifest (format, versions, environment, database, time,
 * size, sha256, row counts per table, migrations). The manifest holds no personal data. With a
 * passphrase only the encrypted file and its manifest are kept.
 *
 * Local databases are dumped through a D1 binding (Wrangler's `d1 export` has no `--persist-to`);
 * remote ones with `wrangler d1 export --remote`. Where to keep backups (somewhere version control
 * ignores) is the product's decision.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { encryptBackup, DEFAULT_MAGIC } from './backup-crypto.js';
import { openD1 } from './d1-binding.js';
import { dumpDatabase, userTables } from './sql-dump.js';
import { wranglerRunner, type WranglerRunner } from './wrangler-runner.js';

export interface BackupProduct {
  /** e.g. "worked-all". */
  name: string;
  /** The manifest format, e.g. "worked-all-backup/1". */
  format: string;
  /** The product's version (shown; "newer" is judged by migrations). */
  version: string;
  /** File names start with this, e.g. "worked-all". */
  fileStem: string;
  /** Tables whose rows make a database "not empty" for restore. */
  keyTables: string[];
  /** 6 ASCII characters at the start of encrypted files (default "RKBAK1"). */
  magic?: string;
  /** Encrypted files' extension (default "rkbak"). */
  encryptedExtension?: string;
}

export interface BackupManifest {
  format: string;
  product: string;
  productVersion: string;
  kitVersion: string;
  environment: 'local' | 'remote';
  database: string;
  createdAt: string;
  file: string;
  encrypted: boolean;
  /** Of the plaintext SQL. */
  sizeBytes: number;
  sha256: string;
  rowCounts: Record<string, number>;
  migrations: string[];
}

export interface CreateBackupOptions {
  product: BackupProduct;
  configPath: string;
  binding: string;
  remote: boolean;
  persistTo?: string;
  outDir: string;
  passphrase?: string;
  now?: Date;
  /** Added to the file name, e.g. "prerestore". */
  suffix?: string;
  /** The D1 database's name (default: read from the config). */
  database?: string;
  wrangler?: WranglerRunner;
}

export const KIT_VERSION: string = (createRequire(import.meta.url)('../../package.json') as { version: string }).version;

export const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** `<name>.manifest.json` beside `<name>.sql` or `<name>.<encrypted extension>`. */
export const manifestPathFor = (file: string) => file.replace(/\.[^.\\/]+$/, '') + '.manifest.json';

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');

/** The D1 database's name in a wrangler config. */
export async function d1DatabaseName(configPath: string, binding: string): Promise<string> {
  const { experimental_readRawConfig } = await import('wrangler');
  const raw = experimental_readRawConfig({ config: configPath }).rawConfig as { d1_databases?: { binding: string; database_name?: string }[] };
  const d = raw.d1_databases?.find((x) => x.binding === binding);
  if (!d?.database_name) throw new Error(`${configPath} has no D1 binding "${binding}" with a database_name`);
  return d.database_name;
}

/** `COUNT(*)` of every user table except `d1_migrations`. */
export async function rowCounts(db: D1Database): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of await userTables(db)) {
    if (t.name === 'd1_migrations') continue;
    out[t.name] = (await db.prepare(`SELECT COUNT(*) AS n FROM "${t.name.replace(/"/g, '""')}"`).first<{ n: number }>())?.n ?? 0;
  }
  return out;
}

export async function migrationsOf(db: D1Database): Promise<string[]> {
  try {
    return (await db.prepare('SELECT name FROM d1_migrations ORDER BY id').all<{ name: string }>()).results.map((r) => r.name);
  } catch {
    return [];
  }
}

export async function createBackup(o: CreateBackupOptions): Promise<{ file: string; manifestFile: string; manifest: BackupManifest }> {
  const run = o.wrangler ?? wranglerRunner;
  const database = o.database ?? (await d1DatabaseName(o.configPath, o.binding));
  const environment = o.remote ? 'remote' : 'local';
  const createdAt = o.now ?? new Date();
  const name = `${o.product.fileStem}-${environment}-${database}-${stamp(createdAt)}${o.suffix ? `-${o.suffix.replace(/[^\w-]/g, '')}` : ''}`;
  mkdirSync(o.outDir, { recursive: true });

  let plain: Uint8Array;
  let counts: Record<string, number>;
  let migrations: string[];
  const { db, dispose } = await openD1({ configPath: o.configPath, binding: o.binding, remote: o.remote, ...(o.persistTo ? { persistTo: o.persistTo } : {}) });
  try {
    if (o.remote) {
      const tmp = mkdtempSync(join(tmpdir(), 'rk-export-'));
      try {
        const out = join(tmp, 'export.sql');
        const r = await run(['d1', 'export', database, '--remote', '--output', out, '-c', resolve(o.configPath), '-y']);
        if (r.code !== 0) throw new Error(`wrangler d1 export failed: ${(r.stderr || r.stdout).trim().slice(0, 500)}`);
        plain = new Uint8Array(readFileSync(out));
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    } else {
      const chunks: string[] = [];
      await dumpDatabase(db, (c) => chunks.push(c));
      plain = new TextEncoder().encode(chunks.join(''));
    }
    counts = await rowCounts(db);
    migrations = await migrationsOf(db);
  } finally {
    await dispose();
  }

  const file = resolve(o.outDir, o.passphrase ? `${name}.${o.product.encryptedExtension ?? 'rkbak'}` : `${name}.sql`);
  writeFileSync(file, o.passphrase ? encryptBackup(plain, o.passphrase, o.product.magic ?? DEFAULT_MAGIC) : plain);
  const manifest: BackupManifest = {
    format: o.product.format,
    product: o.product.name,
    productVersion: o.product.version,
    kitVersion: KIT_VERSION,
    environment,
    database,
    createdAt: createdAt.toISOString(),
    file: basename(file),
    encrypted: Boolean(o.passphrase),
    sizeBytes: plain.length,
    sha256: sha256(plain),
    rowCounts: counts,
    migrations,
  };
  const manifestFile = manifestPathFor(file);
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  return { file, manifestFile, manifest };
}
