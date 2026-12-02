/**
 * Encrypted backups: AES-256-GCM with a key from scrypt(passphrase, salt; N = 2^15, r = 8, p = 1).
 * Re-derived from War Machines' `.wmbak` (read, not changed) with a fixed binary header and the
 * product's 6-byte magic, which is authenticated as additional data:
 *
 *   magic (6) | salt (16) | iv (12) | tag (16) | ciphertext
 *
 * A wrong passphrase and any changed byte both fail with DecryptError. Passphrases are never
 * stored; the caller asks for them each time.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

export const DEFAULT_MAGIC = 'RKBAK1';
export const MIN_PASSPHRASE = 12;
const SALT = 16;
const IV = 12;
const TAG = 16;
export const HEADER_BYTES = 6 + SALT + IV + TAG;
const KDF = { N: 2 ** 15, r: 8, p: 1 } as const;

export class DecryptError extends Error {
  constructor(message = 'Could not decrypt the backup: wrong passphrase, or the file is damaged.') {
    super(message);
    this.name = 'DecryptError';
  }
}

function magicBytes(magic: string): Buffer {
  const b = Buffer.from(magic, 'ascii');
  if (b.length !== 6) throw new Error(`A backup magic is 6 ASCII characters, not "${magic}".`);
  return b;
}

function key(passphrase: string, salt: Uint8Array): Buffer {
  return scryptSync(passphrase.normalize('NFC'), salt, 32, { ...KDF, maxmem: 256 * KDF.N * KDF.r + 1024 * 1024 });
}

export function validatePassphrase(passphrase: string): void {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`A backup passphrase must be at least ${MIN_PASSPHRASE} characters.`);
}

export function isEncrypted(data: Uint8Array, magic = DEFAULT_MAGIC): boolean {
  return data.length >= HEADER_BYTES && Buffer.from(data.subarray(0, 6)).equals(magicBytes(magic));
}

export function encryptBackup(plain: Uint8Array, passphrase: string, magic = DEFAULT_MAGIC): Uint8Array {
  validatePassphrase(passphrase);
  const m = magicBytes(magic);
  const salt = randomBytes(SALT);
  const iv = randomBytes(IV);
  const cipher = createCipheriv('aes-256-gcm', key(passphrase, salt), iv);
  cipher.setAAD(Buffer.concat([m, salt, iv]));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return new Uint8Array(Buffer.concat([m, salt, iv, cipher.getAuthTag(), body]));
}

export function decryptBackup(sealed: Uint8Array, passphrase: string, magic = DEFAULT_MAGIC): Uint8Array {
  if (!isEncrypted(sealed, magic)) throw new DecryptError(`Not an encrypted backup of this product (expected "${magic}").`);
  const b = Buffer.from(sealed.buffer, sealed.byteOffset, sealed.byteLength);
  const salt = b.subarray(6, 6 + SALT);
  const iv = b.subarray(6 + SALT, 6 + SALT + IV);
  const tag = b.subarray(6 + SALT + IV, HEADER_BYTES);
  try {
    const d = createDecipheriv('aes-256-gcm', key(passphrase, salt), iv);
    d.setAAD(b.subarray(0, 6 + SALT + IV));
    d.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([d.update(b.subarray(HEADER_BYTES)), d.final()]));
  } catch {
    throw new DecryptError();
  }
}
