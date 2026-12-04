/**
 * Guards that stop one product's tools acting on another product's installation (Worked All 018
 * R9; 001 T076 and the identity rule of T080). Both refuse before any change:
 * - **the record**: an installation record names its product (from 018); one naming another
 *   product is refused. A record without a product is read by its folder, which already names it;
 * - **the database**: both products name the database `<installationId>-db`, so two installations
 *   with the same id would share one. A database whose first applied migration isn't this
 *   product's holds another product's data. Migrations are forward-only, so the first name never
 *   changes. No table, row or Worker setting is added for this.
 */
import type { ProductIdentity } from '../auth/identity.js';

export class InstallationRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InstallationRefused';
  }
}

/** The only part of a D1 binding the database guard needs. */
export interface QueryableD1 {
  prepare(query: string): { first<T = Record<string, unknown>>(): Promise<T | null>; all<T = Record<string, unknown>>(): Promise<{ results: T[] }> };
}

export function installationProblem(
  record: { product?: string } | null | undefined,
  identity: Pick<ProductIdentity, 'productId' | 'manifestDir'>,
): string | null {
  if (!record || record.product === undefined || record.product === identity.productId) return null;
  return `This installation record (${identity.manifestDir}/installation.json) belongs to ${record.product}, not ${identity.productId}. Nothing was changed.`;
}

export function assertInstallation(record: { product?: string } | null | undefined, identity: Pick<ProductIdentity, 'productId' | 'manifestDir'>): void {
  const p = installationProblem(record, identity);
  if (p) throw new InstallationRefused(p);
}

export type DatabaseOwner = { owner: 'empty' } | { owner: 'ours' } | { owner: 'other'; first: string | null };

/**
 * Whose data a database holds (re-derived from Worked All's setup check, 009): `empty` when it has
 * no tables (or only an empty `d1_migrations`); `ours` when its first applied migration is
 * `firstMigration`; `other` otherwise, including tables without a migration history.
 */
export async function databaseOwner(db: QueryableD1, firstMigration: string): Promise<DatabaseOwner> {
  const tables = (
    await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'")
      .all<{ name: string }>()
  ).results.map((r) => r.name);
  if (!tables.length) return { owner: 'empty' };
  if (!tables.includes('d1_migrations')) return { owner: 'other', first: null };
  const first = await db.prepare('SELECT name FROM d1_migrations ORDER BY id LIMIT 1').first<{ name: string }>();
  if (!first) return tables.length === 1 ? { owner: 'empty' } : { owner: 'other', first: null };
  return first.name === firstMigration ? { owner: 'ours' } : { owner: 'other', first: first.name };
}

/** Null when the database is empty or this product's; otherwise why it holds another product's data. */
export async function databaseOwnerProblem(db: QueryableD1, firstMigration: string, databaseName = 'the database'): Promise<string | null> {
  const o = await databaseOwner(db, firstMigration);
  if (o.owner !== 'other') return null;
  const why = o.first ? `its first migration is ${o.first}` : 'it has tables but no migration history';
  return `Database ${databaseName} holds another product's data (${why}; this product's first migration is ${firstMigration}). Nothing was changed.`;
}

export async function assertDatabaseOwner(db: QueryableD1, firstMigration: string, databaseName?: string): Promise<void> {
  const p = await databaseOwnerProblem(db, firstMigration, databaseName);
  if (p) throw new InstallationRefused(p);
}
