/**
 * Access keys and recovery codes: 26 Crockford base32 characters (130 bits), displayed as
 * `<PREFIX>-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX` (moved from War Machines `packages/shared/src/keys.ts`).
 * Pure: usable in the browser, Node and Workers.
 */
import type { ProductIdentity } from './identity.js';

export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const KEY_CHARS = 26;

type KeyIdentity = Pick<ProductIdentity, 'keyPrefix'>;

export function formatAccessKey(identity: KeyIdentity, raw: string): string {
  const groups = raw.match(/.{1,4}/g) ?? [];
  return [identity.keyPrefix, ...groups].join('-');
}

function squash(input: string): string {
  return input.trim().toUpperCase().replace(/[\s-]/g, '');
}

function finish(s: string): string | null {
  s = s.replace(/[IL]/g, '1').replace(/O/g, '0');
  if (s.length !== KEY_CHARS) return null;
  for (const ch of s) if (!CROCKFORD_ALPHABET.includes(ch)) return null;
  return s;
}

/** Normalises loose input (case, spaces, dashes, I/L→1, O→0) to the 26-character raw key, or null. */
export function normalizeAccessKey(identity: KeyIdentity, input: string): string | null {
  let s = squash(input);
  if (s.startsWith(identity.keyPrefix) && s.length === KEY_CHARS + identity.keyPrefix.length) s = s.slice(identity.keyPrefix.length);
  return finish(s);
}

/** Like `normalizeAccessKey`, but recognises a well-formed key carrying another product's prefix. */
export function classifyAccessKey(identity: KeyIdentity, input: string): { raw: string } | { wrongProduct: true; prefix: string } | null {
  const raw = normalizeAccessKey(identity, input);
  if (raw) return { raw };
  const s = squash(input);
  if (s.length === KEY_CHARS + 2 && /^[A-Z]{2}$/.test(s.slice(0, 2)) && s.slice(0, 2) !== identity.keyPrefix && finish(s.slice(2)))
    return { wrongProduct: true, prefix: s.slice(0, 2) };
  return null;
}

/** Encodes random bytes to Crockford base32 (5 bits per char), producing `chars` characters. */
export function encodeCrockford(bytes: Uint8Array, chars = KEY_CHARS): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < chars) {
      out += CROCKFORD_ALPHABET[(buffer >> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  if (out.length < chars) throw new Error('Not enough random bytes for key');
  return out;
}
