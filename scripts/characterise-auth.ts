/**
 * Captures golden auth values from War Machines' own code (001 research R11, T062; Worked All 004
 * T009). Reads ../WarMachines without modifying it and prints JSON:
 *   npx tsx scripts/characterise-auth.ts > src/auth/__golden__/war-machines.json
 * The kit's `compat.test.ts` asserts that the kit, given War Machines' identity, reproduces every
 * value byte for byte.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const wm = fileURLToPath(new URL('../../WarMachines/', import.meta.url));
const crypto = await import(new URL('../../WarMachines/apps/worker/src/auth/crypto.ts', import.meta.url).href);
const session = await import(new URL('../../WarMachines/apps/worker/src/auth/session.ts', import.meta.url).href);
const keys = await import(new URL('../../WarMachines/packages/shared/src/keys.ts', import.meta.url).href);

const commit = execFileSync('git', ['-C', wm, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const raws = ['0123456789ABCDEFGHJKMNPQRS', 'TVWXYZ0123456789ABCDEFGHJK', 'ZZZZZZZZZZZZZZZZZZZZZZZZZZ'];
const tokens = ['0'.repeat(64), 'ab'.repeat(32), '0123456789abcdef'.repeat(4)];
const loose = ['wm-0123-4567-89ab-cdef-ghjk-mnpq-rs', ' WM 0123 4567 89AB CDEF GHJK MNPQ RS ', 'o123456789abcdefghjkmnpqrs', 'O123456789ABCDEFGHJKMNPQRU'];

const out = {
  source: { repository: 'War Machines', commit },
  keys: raws.map((raw) => ({ raw, display: keys.formatAccessKey(raw) })),
  normalise: loose.map((input) => ({ input, raw: keys.normalizeAccessKey(input) })),
  accessKeyVerifiers: await Promise.all(raws.map(async (raw) => ({ raw, verifier: await crypto.accessKeyVerifier(raw) }))),
  recoveryCodeVerifiers: await Promise.all(raws.map(async (raw) => ({ raw, verifier: await crypto.recoveryCodeVerifier(raw) }))),
  sessionHashes: await Promise.all(tokens.map(async (token) => ({ token, hash: await crypto.sessionTokenHash(token) }))),
  ipHashes: await Promise.all(
    [
      ['203.0.113.7', 'test-salt'],
      ['2001:db8::1', 'unsalted:war-machines'],
    ].map(async ([ip, salt]) => ({ ip, salt, hash: await crypto.hashIp(ip!, salt!) })),
  ),
  crockford: [{ bytes: Array.from({ length: 17 }, (_, i) => (i * 37 + 11) & 255) }].map((x) => ({ ...x, text: keys.encodeCrockford(new Uint8Array(x.bytes)) })),
  cookie: session.sessionCookie(tokens[1], session.SESSION_TTL_SECONDS),
  clearCookie: session.clearSessionCookie(),
  sessionTtlSeconds: session.SESSION_TTL_SECONDS,
};
console.log(JSON.stringify(out, null, 2));
