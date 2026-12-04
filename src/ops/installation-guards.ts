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
  prepare(query: string): { first<T = Record<string, unknown>>(): Promise<T | null> };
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

/** Null when the database is new, has no migrations yet, or starts with `firstMigration`. */
export async function databaseOwnerProblem(db: QueryableD1, firstMigration: string, databaseName = 'the database'): Promise<string | null> {
  const table = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'd1_migrations'").first<{ name: string }>();
  if (!table) return null;
  const first = await db.prepare('SELECT name FROM d1_migrations ORDER BY id LIMIT 1').first<{ name: string }>();
  if (!first || first.name === firstMigration) return null;
  return `Database ${databaseName} holds another product's data (its first migration is ${first.name}, this product's is ${firstMigration}). Nothing was changed.`;
}

export async function assertDatabaseOwner(db: QueryableD1, firstMigration: string, databaseName?: string): Promise<void> {
  const p = await databaseOwnerProblem(db, firstMigration, databaseName);
  if (p) throw new InstallationRefused(p);
}
