/**
 * Sealing a secret at rest (Worked All 032: a member's QRZ logbook key). AES-256-GCM with a key
 * derived by HKDF-SHA256 from a deployment secret (≥ 32 random bytes, base64) and an `info` label,
 * a random 12-byte IV per seal, and the caller's AAD binding the sealed value to its row. The form is
 * `v1.<iv>.<ciphertext>`, base64url. WebCrypto only, so it runs in Workers, browsers and Node.
 */
const VERSION = 'v1';

function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const std = s.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(std)) throw new Error('The sealing secret must be base64.');
  const bin = atob(std);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function deriveKey(secret: string, info: string): Promise<CryptoKey> {
  const raw = fromBase64(secret);
  if (raw.length < 32) throw new Error('The sealing secret must be at least 32 bytes.');
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode(info) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Seals `plain`; `aad` must be given again to open it (e.g. `qrz-link:<row id>`). */
export async function sealSecret(plain: string, secret: string, aad: string, info: string): Promise<string> {
  const key = await deriveKey(secret, info);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) }, key, new TextEncoder().encode(plain));
  return `${VERSION}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(ct))}`;
}

/** Opens a sealed value; throws if the secret, AAD or info differ or the value was changed. */
export async function openSecret(sealed: string, secret: string, aad: string, info: string): Promise<string> {
  const [version, iv, ct] = sealed.split('.');
  if (version !== VERSION || !iv || !ct) throw new Error('Not a sealed value this version can open.');
  const key = await deriveKey(secret, info);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv), additionalData: new TextEncoder().encode(aad) }, key, fromBase64(ct));
  return new TextDecoder().decode(plain);
}
