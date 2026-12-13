import { describe, expect, it } from 'vitest';
import { openSecret, sealSecret } from './seal.js';

const b64 = (n: number, fill = 7) => btoa(String.fromCharCode(...new Uint8Array(n).fill(fill)));
const SECRET = b64(32);
const OTHER = b64(32, 9);

describe('sealSecret / openSecret (AES-256-GCM, key from HKDF-SHA256)', () => {
  it('round-trips, in the v1.<iv>.<ciphertext> form', async () => {
    const sealed = await sealSecret('ABCD-1234-EFGH-5678', SECRET, 'qrz-link:7', 'qrz-key');
    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/);
    expect(sealed).not.toContain('ABCD');
    expect(await openSecret(sealed, SECRET, 'qrz-link:7', 'qrz-key')).toBe('ABCD-1234-EFGH-5678');
  });

  it('uses a fresh IV each time', async () => {
    const [a, b] = [await sealSecret('k', SECRET, 'a', 'i'), await sealSecret('k', SECRET, 'a', 'i')];
    expect(a).not.toBe(b);
  });

  it('refuses the wrong secret, the wrong AAD, the wrong info or a changed byte', async () => {
    const sealed = await sealSecret('k', SECRET, 'qrz-link:7', 'qrz-key');
    await expect(openSecret(sealed, OTHER, 'qrz-link:7', 'qrz-key')).rejects.toThrow();
    await expect(openSecret(sealed, SECRET, 'qrz-link:8', 'qrz-key')).rejects.toThrow();
    await expect(openSecret(sealed, SECRET, 'qrz-link:7', 'other')).rejects.toThrow();
    const [v, iv, ct] = sealed.split('.');
    const flipped = `${v}.${iv}.${ct!.slice(0, -2)}${ct!.endsWith('AA') ? 'AB' : 'AA'}`;
    await expect(openSecret(flipped, SECRET, 'qrz-link:7', 'qrz-key')).rejects.toThrow();
    await expect(openSecret('v2.x.y', SECRET, 'qrz-link:7', 'qrz-key')).rejects.toThrow();
  });

  it('refuses a secret shorter than 32 bytes', async () => {
    await expect(sealSecret('k', b64(31), 'a', 'i')).rejects.toThrow(/32 bytes/);
    await expect(sealSecret('k', 'not base64!', 'a', 'i')).rejects.toThrow();
  });
});
