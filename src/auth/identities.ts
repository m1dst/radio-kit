/**
 * The two products' identities (001 contracts/product-identity.md), kept in the kit so the
 * compatibility tests can pin them. War Machines' values are frozen: changing any locks out players
 * or breaks backups. Each product also defines its identity in its own code; these must match.
 */
import { defineProductIdentity } from './identity.js';

export const WAR_MACHINES_IDENTITY = defineProductIdentity({
  productId: 'war-machines',
  displayName: 'War Machines',
  keyPrefix: 'WM',
  cryptoDomain: 'war-machines',
  sessionCookie: '__Host-wm_session',
  ipHashFallbackSaltRoot: 'war-machines',
  manifestDir: '.wm',
  // The original `.wmbak` format, kept as the frozen record. Since War Machines spec 011 (Worked All
  // 017, difference D3) its tools use the kit's backup layout and pass the 6-character magic
  // `WMBAK2` (`BackupProduct.magic`), so old and new files can't be confused.
  backup: { extension: '.wmbak', cryptoDomain: 'wmbak/1', magic: 'WMBAK1\n' },
  webStoragePrefix: 'wm.',
});

export const WORKED_ALL_IDENTITY = defineProductIdentity({
  productId: 'worked-all',
  displayName: 'Worked All',
  keyPrefix: 'WA',
  cryptoDomain: 'worked-all',
  sessionCookie: '__Host-wa_session',
  ipHashFallbackSaltRoot: 'worked-all',
  manifestDir: '.wa',
  backup: { extension: '.wabak', cryptoDomain: 'worked-all/backup/v1', magic: 'WABAK1\n' },
  webStoragePrefix: 'wa:',
});
