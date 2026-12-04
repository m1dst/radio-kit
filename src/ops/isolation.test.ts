/**
 * Worked All 018 T011 (FR-011, FR-012; SC-004; 001 T076): one product's tools never act on another
 * product's installation. Two local databases, migrated from synthetic sets whose first migrations
 * differ (`0001_alpha.sql`, `0001_beta.sql`), stand for two products in one account.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProductIdentity } from '../auth/identity.js';
import {
  assertDatabaseOwner,
  assertInstallation,
  databaseOwner,
  databaseOwnerProblem,
  InstallationRefused,
  installationProblem,
  openD1,
  type OpenD1Result,
} from './index.js';

const root = mkdtempSync(join(tmpdir(), 'radio-kit-isolation-'));
const configPath = join(root, 'wrangler.jsonc');
writeFileSync(
  configPath,
  `{ "name": "kit-isolation", "compatibility_date": "2026-11-20", "d1_databases": [{ "binding": "DB", "database_name": "kit-db", "database_id": "00000000-0000-0000-0000-000000000000" }] }\n`,
);

const ALPHA = { productId: 'alpha-game', manifestDir: '.al' } satisfies Pick<ProductIdentity, 'productId' | 'manifestDir'>;
const BETA = { productId: 'beta-award', manifestDir: '.be' } satisfies Pick<ProductIdentity, 'productId' | 'manifestDir'>;

const open: Record<string, OpenD1Result> = {};
async function database(name: string, migrations: string[], rows: number): Promise<OpenD1Result> {
  const d = await openD1({ configPath, binding: 'DB', remote: false, persistTo: join(root, name, 'v3') });
  if (migrations.length) {
    await d.db
      .prepare('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)')
      .run();
    for (const m of migrations) await d.db.prepare('INSERT INTO d1_migrations (name) VALUES (?1)').bind(m).run();
    await d.db.prepare('CREATE TABLE things (id INTEGER PRIMARY KEY, label TEXT NOT NULL)').run();
    for (let i = 1; i <= rows; i++) await d.db.prepare('INSERT INTO things (id, label) VALUES (?1, ?2)').bind(i, `synthetic ${i}`).run();
  }
  return (open[name] = d);
}

const state = async (d: OpenD1Result) => ({
  migrations: (await d.db.prepare('SELECT name FROM d1_migrations ORDER BY id').all<{ name: string }>()).results.map((r) => r.name),
  things: (await d.db.prepare('SELECT COUNT(*) AS n FROM things').first<{ n: number }>())?.n,
});

/** A product's deploy step: guard first, then migrate (here: record one more migration). */
async function deploy(d: OpenD1Result, firstMigration: string, next: string): Promise<void> {
  await assertDatabaseOwner(d.db, firstMigration, 'shared-id-db');
  await d.db.prepare('INSERT INTO d1_migrations (name) VALUES (?1)').bind(next).run();
}

let alpha: OpenD1Result;
let beta: OpenD1Result;
beforeAll(async () => {
  alpha = await database('alpha', ['0001_alpha.sql', '0002_alpha.sql'], 3);
  beta = await database('beta', ['0001_beta.sql'], 5);
});
afterAll(async () => {
  for (const d of Object.values(open)) await d.dispose();
  rmSync(root, { recursive: true, force: true });
});

describe('the database guard', () => {
  it('passes a new database, one without migrations, and the product’s own', async () => {
    const empty = await database('empty', [], 0);
    expect(await databaseOwnerProblem(empty.db, '0001_alpha.sql')).toBeNull();
    await empty.db.prepare('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE)').run();
    expect(await databaseOwnerProblem(empty.db, '0001_alpha.sql')).toBeNull();
    expect(await databaseOwnerProblem(alpha.db, '0001_alpha.sql')).toBeNull();
    expect(await databaseOwnerProblem(beta.db, '0001_beta.sql')).toBeNull();
  });

  it('refuses the other product’s database, naming both first migrations', async () => {
    const p = await databaseOwnerProblem(beta.db, '0001_alpha.sql', 'shared-id-db');
    expect(p).toMatch(/shared-id-db holds another product's data.*0001_beta\.sql.*0001_alpha\.sql.*Nothing was changed/);
    expect(await databaseOwner(beta.db, '0001_alpha.sql')).toEqual({ owner: 'other', first: '0001_beta.sql' });
    expect(await databaseOwner(alpha.db, '0001_alpha.sql')).toEqual({ owner: 'ours' });
  });

  it('refuses tables without a migration history, and an empty history beside other tables', async () => {
    const bare = await database('bare', [], 0);
    await bare.db.prepare('CREATE TABLE things (id INTEGER PRIMARY KEY)').run();
    expect(await databaseOwnerProblem(bare.db, '0001_alpha.sql')).toMatch(/tables but no migration history/);
    await bare.db.prepare('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE)').run();
    expect(await databaseOwner(bare.db, '0001_alpha.sql')).toEqual({ owner: 'other', first: null });
  });

  it('a refused deploy changes neither database', async () => {
    const before = { alpha: await state(alpha), beta: await state(beta) };
    await expect(deploy(beta, '0001_alpha.sql', '0003_alpha.sql')).rejects.toBeInstanceOf(InstallationRefused);
    await expect(deploy(alpha, '0001_beta.sql', '0002_beta.sql')).rejects.toThrow(/another product's data/);
    expect({ alpha: await state(alpha), beta: await state(beta) }).toEqual(before);
    expect(before).toEqual({ alpha: { migrations: ['0001_alpha.sql', '0002_alpha.sql'], things: 3 }, beta: { migrations: ['0001_beta.sql'], things: 5 } });
  });

  it('the product’s own deploy goes ahead', async () => {
    await deploy(alpha, '0001_alpha.sql', '0003_alpha.sql');
    expect((await state(alpha)).migrations).toEqual(['0001_alpha.sql', '0002_alpha.sql', '0003_alpha.sql']);
  });
});

describe('the installation record guard', () => {
  it('accepts its own record, and one without a product (read by its folder)', () => {
    expect(installationProblem({ product: 'alpha-game' }, ALPHA)).toBeNull();
    expect(installationProblem({}, ALPHA)).toBeNull();
    expect(installationProblem(null, ALPHA)).toBeNull();
  });

  it('refuses another product’s record, naming both', () => {
    expect(installationProblem({ product: 'beta-award' }, ALPHA)).toBe(
      'This installation record (.al/installation.json) belongs to beta-award, not alpha-game. Nothing was changed.',
    );
    expect(() => assertInstallation({ product: 'alpha-game' }, BETA)).toThrow(InstallationRefused);
  });
});
