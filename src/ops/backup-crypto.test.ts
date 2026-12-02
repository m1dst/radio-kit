/**
 * Backup encryption (Worked All 008 T021): AES-256-GCM with a scrypt key, a product's magic bytes,
 * and every failure (wrong passphrase, any flipped byte, a short passphrase) refused.
 */
import { describe, expect, it } from 'vitest';
import { DecryptError, decryptBackup, encryptBackup, HEADER_BYTES, isEncrypted, MIN_PASSPHRASE } from './index.js';

const plain = new TextEncoder().encode('CREATE TABLE t (x);\nINSERT INTO "t" ("x") VALUES(1);\n'.repeat(50));
const PASS = 'correct horse battery';

describe('backup encryption', () => {
  it('round-trips, with the layout magic | salt (16) | iv (12) | tag (16) | ciphertext', () => {
    const sealed = encryptBackup(plain, PASS, 'WABAK1');
    expect(new TextDecoder().decode(sealed.subarray(0, 6))).toBe('WABAK1');
    expect(HEADER_BYTES).toBe(6 + 16 + 12 + 16);
    expect(sealed.length).toBe(HEADER_BYTES + plain.length);
    expect(isEncrypted(sealed, 'WABAK1')).toBe(true);
    expect(isEncrypted(plain, 'WABAK1')).toBe(false);
    expect(decryptBackup(sealed, PASS, 'WABAK1')).toEqual(plain);
  });

  it('defaults to the kit magic "RKBAK1" and refuses another product’s file', () => {
    const sealed = encryptBackup(plain, PASS);
    expect(new TextDecoder().decode(sealed.subarray(0, 6))).toBe('RKBAK1');
    expect(() => decryptBackup(sealed, PASS, 'WABAK1')).toThrow(DecryptError);
  });

  it('two encryptions of the same data differ (random salt and iv)', () => {
    expect(encryptBackup(plain, PASS)).not.toEqual(encryptBackup(plain, PASS));
  });

  it('a wrong passphrase throws DecryptError', () => {
    expect(() => decryptBackup(encryptBackup(plain, PASS), 'wrong passphrase!')).toThrow(DecryptError);
  });

  it('any flipped byte, header or body, throws DecryptError', () => {
    const sealed = encryptBackup(plain, PASS);
    for (const at of [0, 7, 6 + 16 + 3, 6 + 16 + 12 + 5, HEADER_BYTES + 10, sealed.length - 1]) {
      const bad = sealed.slice();
      bad[at] = bad[at]! ^ 0x01;
      expect(() => decryptBackup(bad, PASS), `byte ${at}`).toThrow(DecryptError);
    }
    expect(() => decryptBackup(sealed.subarray(0, 20), PASS)).toThrow(DecryptError);
  });

  it(`refuses a passphrase under ${MIN_PASSPHRASE} characters`, () => {
    expect(() => encryptBackup(plain, 'short')).toThrow(/at least 12 characters/);
  });
});
