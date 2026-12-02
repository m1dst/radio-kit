/**
 * Compatibility with War Machines (001 T062; Worked All 004 T010). `__golden__/war-machines.json`
 * was produced by running War Machines' own code (scripts/characterise-auth.ts); with War Machines'
 * identity the kit must reproduce every value byte for byte, so existing keys, recovery codes and
 * sessions keep working when War Machines adopts the kit.
 */
import { describe, expect, it } from 'vitest';
import golden from './__golden__/war-machines.json';
import { credentialCrypto } from './crypto.js';
import { WAR_MACHINES_IDENTITY, WORKED_ALL_IDENTITY } from './identities.js';
import { classifyAccessKey, encodeCrockford, formatAccessKey, normalizeAccessKey } from './keys.js';
import { clearSessionCookie, sessionCookie, SESSION_TTL_SECONDS } from './session.js';

const wm = credentialCrypto(WAR_MACHINES_IDENTITY);
const wa = credentialCrypto(WORKED_ALL_IDENTITY);

describe('War Machines golden values', () => {
  it('formats and normalises keys identically', () => {
    for (const k of golden.keys) expect(formatAccessKey(WAR_MACHINES_IDENTITY, k.raw)).toBe(k.display);
    for (const n of golden.normalise) expect(normalizeAccessKey(WAR_MACHINES_IDENTITY, n.input)).toBe(n.raw);
    for (const c of golden.crockford) expect(encodeCrockford(new Uint8Array(c.bytes))).toBe(c.text);
  });

  it('computes identical verifiers, session hashes and client-address hashes', async () => {
    for (const v of golden.accessKeyVerifiers) expect(await wm.accessKeyVerifier(v.raw)).toBe(v.verifier);
    for (const v of golden.recoveryCodeVerifiers) expect(await wm.recoveryCodeVerifier(v.raw)).toBe(v.verifier);
    for (const s of golden.sessionHashes) expect(await wm.sessionTokenHash(s.token)).toBe(s.hash);
    for (const h of golden.ipHashes) expect(await wm.hashClientAddress(h.ip, h.salt)).toBe(h.hash);
  });

  it('builds the identical session cookie', () => {
    expect(SESSION_TTL_SECONDS).toBe(golden.sessionTtlSeconds);
    expect(sessionCookie(WAR_MACHINES_IDENTITY, golden.sessionHashes[1]!.token, SESSION_TTL_SECONDS)).toBe(golden.cookie);
    expect(clearSessionCookie(WAR_MACHINES_IDENTITY)).toBe(golden.clearCookie);
  });
});

describe('Worked All', () => {
  it('uses the WA prefix and its own cookie', () => {
    expect(formatAccessKey(WORKED_ALL_IDENTITY, '0123456789ABCDEFGHJKMNPQRS')).toBe('WA-0123-4567-89AB-CDEF-GHJK-MNPQ-RS');
    expect(sessionCookie(WORKED_ALL_IDENTITY, 'ab'.repeat(32), SESSION_TTL_SECONDS)).toBe(
      `__Host-wa_session=${'ab'.repeat(32)}; Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax`,
    );
  });

  it('round-trips loose input and rejects U', () => {
    const raw = '0123456789ABCDEFGHJKMNPQRS';
    const display = formatAccessKey(WORKED_ALL_IDENTITY, raw);
    for (const input of [display, display.toLowerCase(), display.replace(/-/g, ' '), display.replace(/-/g, ''), raw.toLowerCase().replace('0', 'o')])
      expect(normalizeAccessKey(WORKED_ALL_IDENTITY, input)).toBe(raw);
    expect(normalizeAccessKey(WORKED_ALL_IDENTITY, '0123456789ABCDEFGHJKMNPQRU')).toBeNull();
  });

  it('recognises another product’s key, and the two products’ verifiers never match', async () => {
    const raw = '0123456789ABCDEFGHJKMNPQRS';
    expect(classifyAccessKey(WAR_MACHINES_IDENTITY, formatAccessKey(WORKED_ALL_IDENTITY, raw))).toEqual({ wrongProduct: true, prefix: 'WA' });
    expect(classifyAccessKey(WORKED_ALL_IDENTITY, formatAccessKey(WAR_MACHINES_IDENTITY, raw))).toEqual({ wrongProduct: true, prefix: 'WM' });
    expect(classifyAccessKey(WORKED_ALL_IDENTITY, formatAccessKey(WORKED_ALL_IDENTITY, raw))).toEqual({ raw });
    expect(await wa.accessKeyVerifier(raw)).not.toBe(await wm.accessKeyVerifier(raw));
    expect(await wa.sessionTokenHash('ab'.repeat(32))).not.toBe(await wm.sessionTokenHash('ab'.repeat(32)));
  });

  it('generates 130-bit keys in the display format', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const k = wa.generateAccessKey();
      expect(k.display).toMatch(/^WA-([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{2}$/);
      expect(normalizeAccessKey(WORKED_ALL_IDENTITY, k.display)).toBe(k.raw);
      seen.add(k.raw);
    }
    expect(seen.size).toBe(50);
    expect(wa.generateSessionToken()).toMatch(/^[0-9a-f]{64}$/);
  });
});
