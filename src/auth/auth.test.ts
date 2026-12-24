/**
 * Sign-in behaviour (001 T061, adapted from War Machines `apps/worker/test/auth.test.ts`; Worked All
 * 004 T012), run twice: with War Machines' identity and policy, and with a second product's identity
 * and a different policy. Uses `test/schema.sql` plus a test-only audit table.
 */
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { baseCallsign, isValidBaseCallsign, normalizeCallsign } from '../ham/callsign.js';
import { createApiHandler, fail, jsonResponse, Router } from '../http/index.js';
import { createAuth, type AuthEnv, type AuthPolicy } from './auth.js';
import { WAR_MACHINES_IDENTITY, WORKED_ALL_IDENTITY } from './identities.js';
import type { ProductIdentity } from './identity.js';

type Env = AuthEnv;
const DAY = 86_400;
const T0 = 1_800_000_000;

const testAudit: AuthPolicy['audit'] = (db, f) =>
  f.playerId === null
    ? db
        .prepare("INSERT INTO test_audit (at, actor, action, target) SELECT ?1, 'player:' || id, ?2, ?3 FROM players WHERE callsign = ?3")
        .bind(f.at, f.action, f.callsign)
    : db.prepare('INSERT INTO test_audit (at, actor, action, target) VALUES (?1, ?2, ?3, ?4)').bind(f.at, `player:${f.playerId}`, f.action, f.callsign);

interface Variant {
  name: string;
  identity: Readonly<ProductIdentity>;
  policy: (fetchImpl?: typeof fetch) => AuthPolicy<Env>;
  loginFailMax: number;
}

const strict = (input: string) => {
  const call = normalizeCallsign(input);
  return isValidBaseCallsign(call) ? ({ ok: true, callsign: call } as const) : ({ ok: false, message: 'Enter your base callsign.' } as const);
};
const relaxed = (input: string) => {
  const call = baseCallsign(normalizeCallsign(input));
  return call ? ({ ok: true, callsign: call } as const) : ({ ok: false, message: 'Not a valid callsign.', details: { hint: 'letter-o' } } as const);
};

const VARIANTS: Variant[] = [
  {
    name: 'War Machines',
    identity: WAR_MACHINES_IDENTITY,
    loginFailMax: 10,
    policy: (f) => ({
      limits: {
        register: { name: 'register-ip', max: 10, windowSeconds: 3600 },
        loginFailPerCallsign: { name: 'login-fail-call', max: 10, windowSeconds: 900 },
        loginFailPerClient: { name: 'login-fail-ip', max: 30, windowSeconds: 900 },
        recover: { name: 'recover-ip', max: 10, windowSeconds: 3600 },
      },
      validateCallsign: strict,
      mayRegister: async () => {},
      turnstileOn: ['register'],
      audit: testAudit,
      ...(f ? { fetch: f } : {}),
    }),
  },
  {
    name: 'second product',
    identity: WORKED_ALL_IDENTITY,
    loginFailMax: 20,
    policy: (f) => ({
      limits: {
        register: { name: 'register-ip', max: 5, windowSeconds: 3600 },
        loginFailPerCallsign: { name: 'login-fail-call', max: 20, windowSeconds: 3600 },
        loginFailPerClient: { name: 'login-fail-ip', max: 30, windowSeconds: 3600 },
        recover: { name: 'recover-ip', max: 10, windowSeconds: 3600 },
        recoverFailPerCallsign: { name: 'recover-fail-call', max: 20, windowSeconds: 3600 },
      },
      validateCallsign: relaxed,
      mayRegister: async (c, call) => {
        const ok = await c.env.DB.prepare('SELECT 1 FROM registration_allowlist WHERE callsign = ?1').bind(call).first();
        if (!ok && call.startsWith('G9')) throw fail('NOT_ALLOWLISTED', 'Not on the list.');
      },
      turnstileOn: ['register', 'recover'],
      audit: testAudit,
      publicPrincipal: ({ playerId: _p, ...rest }) => rest,
      messages: { callsignTaken: (c) => `${c} is already registered.` },
      ...(f ? { fetch: f } : {}),
    }),
  },
];

for (const v of VARIANTS) {
  describe(`auth (${v.name})`, () => {
    const db = () => (env as unknown as Env).DB;
    function makeApp(fetchImpl?: typeof fetch, extra: Partial<AuthPolicy<Env>> = {}) {
      const auth = createAuth<Env>(v.identity, { ...v.policy(fetchImpl), ...extra });
      const router = new Router<Env>()
        .post('/auth/register', auth.register)
        .post('/auth/login', auth.login)
        .post('/auth/recover', auth.recover)
        .post('/auth/rotate-key', auth.rotateKey)
        .post('/auth/logout', auth.logout)
        .get('/auth/me', auth.me)
        .get('/private', async (c) => jsonResponse(await auth.requireSession(c)));
      return { auth, handle: createApiHandler<Env>({ prefix: '/api/v1', router, testClockHeader: 'X-Test-Now' }) };
    }

    /** A browser: own cookie jar, own client address, a settable clock. */
    function client(app: ReturnType<typeof makeApp>, ip = '203.0.113.1') {
      let cookie = '';
      const c = {
        now: T0,
        async req(method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
          const headers: Record<string, string> = { Origin: 'https://kit.test', 'CF-Connecting-IP': ip, 'X-Test-Now': String(c.now), ...extra };
          if (cookie) headers.Cookie = cookie;
          if (body !== undefined) headers['Content-Type'] = 'application/json';
          const ctx = createExecutionContext();
          const e: Env = { ...(env as unknown as Env), ENVIRONMENT: 'test' };
          const res = await app.handle(
            new Request(`https://kit.test/api/v1${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }),
            e,
            ctx,
          );
          await waitOnExecutionContext(ctx);
          const set = res.headers.get('Set-Cookie');
          if (set) {
            const [pair] = set.split(';');
            cookie = pair!.endsWith('=') ? '' : pair!;
          }
          return { status: res.status, headers: res.headers, json: (await res.json()) as Record<string, any> };
        },
        get cookie() {
          return cookie;
        },
      };
      return c;
    }

    it('registers: key shown once, only a verifier stored, cookie set, audited', async () => {
      const app = makeApp();
      const a = client(app);
      const r = await a.req('POST', '/auth/register', { callsign: 'm0abc' });
      expect(r.status).toBe(201);
      expect(r.json.accessKey).toMatch(new RegExp(`^${v.identity.keyPrefix}-([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{2}$`));
      expect(r.headers.get('Set-Cookie')).toMatch(
        new RegExp(`^${v.identity.sessionCookie}=[0-9a-f]{64}; Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax$`),
      );
      const creds = await db().prepare('SELECT verifier FROM credentials').all<{ verifier: string }>();
      expect(creds.results).toHaveLength(1);
      expect(creds.results[0]!.verifier).toMatch(/^sha256:[0-9a-f]{64}$/);
      const dump = JSON.stringify((await db().prepare('SELECT * FROM credentials, sessions').all()).results);
      expect(dump).not.toContain(String(r.json.accessKey).slice(3, 10));
      expect(dump).not.toContain(a.cookie.split('=')[1]!);
      expect((await db().prepare('SELECT action, target FROM test_audit').all()).results).toEqual([{ action: 'register', target: 'M0ABC' }]);
      expect((await a.req('GET', '/auth/me')).json.principal.callsign).toBe('M0ABC');
      if (v.name === 'second product') expect(r.json.principal).not.toHaveProperty('playerId');
    });

    it('refuses duplicates and approved aliases; exactly one of 20 concurrent claims wins', async () => {
      const app = makeApp();
      expect((await client(app).req('POST', '/auth/register', { callsign: 'M0ABC' })).status).toBe(201);
      const dup = await client(app, '203.0.113.2').req('POST', '/auth/register', { callsign: 'M0ABC' });
      expect(dup.status).toBe(409);
      expect(dup.json.error.code).toBe('CALLSIGN_TAKEN');
      await db().prepare("INSERT INTO player_aliases (player_id, callsign, status, created_at) SELECT id, 'M7ABC', 'approved', 1 FROM players").run();
      expect((await client(app, '203.0.113.3').req('POST', '/auth/register', { callsign: 'M7ABC' })).json.error.code).toBe('CALLSIGN_TAKEN');
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) => client(app, `198.51.100.${i}`).req('POST', '/auth/register', { callsign: 'G4RACE' })),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(19);
    });

    it('validates callsigns through the policy and applies its registration rule', async () => {
      const app = makeApp();
      const bad = await client(app).req('POST', '/auth/register', { callsign: 'MOIEP' });
      expect(bad.status).toBe(400);
      expect(bad.json.error.details.field).toBe('callsign');
      if (v.name === 'second product') {
        expect((await client(app).req('POST', '/auth/register', { callsign: 'G9ZZZ' })).json.error.code).toBe('NOT_ALLOWLISTED');
      }
    });

    it('limits registrations per client address', async () => {
      const app = makeApp();
      const a = client(app);
      const max = v.policy().limits.register.max;
      for (let i = 0; i < max; i++) await a.req('POST', '/auth/register', { callsign: `M${i}AAA` });
      const r = await a.req('POST', '/auth/register', { callsign: 'M9ZZZ' });
      expect(r.status).toBe(429);
      expect(Number(r.headers.get('Retry-After'))).toBeGreaterThan(0);
    });

    it('signs in on a new device with a loosely typed key; failures are uniform and rate-limited', async () => {
      const app = makeApp();
      const reg = await client(app).req('POST', '/auth/register', { callsign: 'M0ABC' });
      const key = String(reg.json.accessKey);
      const b = client(app, '203.0.113.9');
      const ok = await b.req('POST', '/auth/login', { callsign: 'm0abc', accessKey: key.toLowerCase().replace(/-/g, ' ') });
      expect(ok.status).toBe(200);
      expect(ok.json.principal.callsign).toBe('M0ABC');
      const wrongKey = await client(app, '203.0.113.10').req('POST', '/auth/login', {
        callsign: 'M0ABC',
        accessKey: key.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')),
      });
      const unknown = await client(app, '203.0.113.11').req('POST', '/auth/login', { callsign: 'G4NONE', accessKey: key });
      expect(wrongKey.status).toBe(401);
      expect({ ...wrongKey.json, requestId: 0 }).toEqual({ ...unknown.json, requestId: 0 });
      const other = v.identity === WAR_MACHINES_IDENTITY ? WORKED_ALL_IDENTITY : WAR_MACHINES_IDENTITY;
      const foreign = await client(app, '203.0.113.12').req('POST', '/auth/login', {
        callsign: 'M0ABC',
        accessKey: key.replace(v.identity.keyPrefix, other.keyPrefix),
      });
      expect(foreign.json.error).toMatchObject({ code: 'INVALID_CREDENTIALS', details: { wrongProduct: true } });

      // Failures per callsign: past the limit a wrong key is refused with a retry time, even from
      // fresh addresses, but the owner's correct key still signs in (no lockout by strangers).
      const wrong = (ip: string) => client(app, ip).req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: 'WA-0000-0000-0000-0000-0000-0000-00' });
      for (let i = 0; i < v.loginFailMax - 2; i++) expect((await wrong(`192.0.2.${i}`)).status).toBe(401);
      const limited = await wrong('192.0.2.199');
      expect(limited.status).toBe(429);
      expect(limited.json.error.details.retryAfterSeconds).toBeGreaterThan(0);
      expect((await client(app, '192.0.2.200').req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: key })).status).toBe(200);
      expect((await b.req('GET', '/private')).status).toBe(200);
    });

    it('limits sign-in attempts per client address atomically; correct keys are given back', async () => {
      const app = makeApp();
      const key = String((await client(app).req('POST', '/auth/register', { callsign: 'M0ABC' })).json.accessKey);
      const max = v.policy().limits.loginFailPerClient.max;
      const ip = '198.51.100.7';
      // Signing in correctly doesn't use up the address's allowance.
      for (let i = 0; i < max + 5; i++) expect((await client(app, ip).req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: key })).status).toBe(200);
      // A parallel burst of wrong keys from one address: at most `max` are checked.
      const burst = await Promise.all(
        Array.from({ length: max * 2 }, (_, i) =>
          client(app, ip).req('POST', '/auth/login', { callsign: `M${i % 10}XYZ`, accessKey: 'WA-0000-0000-0000-0000-0000-0000-00' }),
        ),
      );
      expect(burst.filter((r) => r.status === 401).length).toBeLessThanOrEqual(max);
      expect(burst.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(max);
    });

    it('sessions expire after 30 days; logout ends one, logout all ends every session (audited)', async () => {
      const app = makeApp();
      const a = client(app);
      const key = String((await a.req('POST', '/auth/register', { callsign: 'M0ABC' })).json.accessKey);
      const b = client(app, '203.0.113.20');
      await b.req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: key });
      b.now = T0 + 30 * DAY + 1;
      const expired = await b.req('GET', '/private');
      expect(expired.json.error.code).toBe('SESSION_EXPIRED');
      expect((await client(app, '203.0.113.21').req('GET', '/private')).json.error.code).toBe('UNAUTHENTICATED');
      const c2 = client(app, '203.0.113.22');
      await c2.req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: key });
      expect((await c2.req('POST', '/auth/logout', {})).json.revoked).toBe('current');
      expect((await a.req('GET', '/private')).status).toBe(200);
      const c3 = client(app, '203.0.113.23');
      await c3.req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: key });
      expect((await c3.req('POST', '/auth/logout', { all: true })).json.revoked).toBe('all');
      expect((await a.req('GET', '/private')).json.error.code).toBe('SESSION_EXPIRED');
      expect((await db().prepare("SELECT action FROM test_audit WHERE action = 'logout-all'").all()).results).toHaveLength(1);
    });

    it('rotates the key: old key fails at once, other sessions end, this one continues', async () => {
      const app = makeApp();
      const a = client(app);
      const oldKey = String((await a.req('POST', '/auth/register', { callsign: 'M0ABC' })).json.accessKey);
      const b = client(app, '203.0.113.30');
      await b.req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: oldKey });
      const rot = await a.req('POST', '/auth/rotate-key', {});
      expect(rot.status).toBe(200);
      expect(rot.json.accessKey).not.toBe(oldKey);
      expect((await a.req('GET', '/private')).status).toBe(200);
      expect((await b.req('GET', '/private')).json.error.code).toBe('SESSION_EXPIRED');
      expect((await client(app, '203.0.113.31').req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: oldKey })).status).toBe(401);
      expect((await client(app, '203.0.113.32').req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: rot.json.accessKey })).status).toBe(200);
    });

    it('blocks suspended accounts', async () => {
      const app = makeApp();
      const a = client(app);
      const key = String((await a.req('POST', '/auth/register', { callsign: 'M0ABC' })).json.accessKey);
      await db().prepare("UPDATE players SET status = 'suspended'").run();
      expect((await a.req('GET', '/private')).json.error.code).toBe('ACCOUNT_SUSPENDED');
      expect((await client(app, '203.0.113.40').req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: key })).json.error.code).toBe('ACCOUNT_SUSPENDED');
    });

    it('recovers with an organiser-issued code: one use, expiry, uniform failures, callsign never reopened', async () => {
      const app = makeApp();
      const a = client(app);
      const oldKey = String((await a.req('POST', '/auth/register', { callsign: 'M0ABC' })).json.accessKey);
      const pid = (await db().prepare('SELECT id FROM players').first<{ id: number }>())!.id;
      const issued = await app.auth.recoveryCodeStatements(db(), pid, T0);
      await db().batch(issued.statements);
      expect(issued.display).toMatch(new RegExp(`^${v.identity.keyPrefix}-`));
      expect((await a.req('GET', '/private')).json.error.code).toBe('SESSION_EXPIRED'); // issuing ends sessions
      const r = client(app, '203.0.113.50');
      const ok = await r.req('POST', '/auth/recover', { callsign: 'M0ABC', recoveryCode: issued.display });
      expect(ok.status).toBe(200);
      expect(ok.json.accessKey).not.toBe(oldKey);
      expect((await client(app, '203.0.113.51').req('POST', '/auth/login', { callsign: 'M0ABC', accessKey: oldKey })).status).toBe(401);
      const reuse = await client(app, '203.0.113.52').req('POST', '/auth/recover', { callsign: 'M0ABC', recoveryCode: issued.display });
      const second = await app.auth.recoveryCodeStatements(db(), pid, T0);
      await db().batch(second.statements);
      const late = client(app, '203.0.113.53');
      late.now = T0 + 72 * 3600 + 1;
      const expired = await late.req('POST', '/auth/recover', { callsign: 'M0ABC', recoveryCode: second.display });
      const wrongCall = await client(app, '203.0.113.54').req('POST', '/auth/recover', { callsign: 'G4OTHER', recoveryCode: second.display });
      for (const x of [reuse, expired, wrongCall]) expect({ ...x.json, requestId: 0 }).toEqual({ ...reuse.json, requestId: 0 });
      expect(reuse.json.error.code).toBe('RECOVERY_INVALID');
      expect((await db().prepare("SELECT action FROM test_audit WHERE action = 'recover'").all()).results).toHaveLength(1);
      expect((await client(app, '203.0.113.55').req('POST', '/auth/register', { callsign: 'M0ABC' })).json.error.code).toBe('CALLSIGN_TAKEN');
    });

    it('wrong recovery codes from strangers never block a valid one', async () => {
      const failMax = v.policy().limits.recoverFailPerCallsign?.max;
      if (!failMax) return;
      const app = makeApp();
      await client(app).req('POST', '/auth/register', { callsign: 'M0ABC' });
      const pid = (await db().prepare('SELECT id FROM players').first<{ id: number }>())!.id;
      const issued = await app.auth.recoveryCodeStatements(db(), pid, T0);
      await db().batch(issued.statements);
      const statuses = [];
      for (let i = 0; i <= failMax; i++)
        statuses.push(
          (await client(app, `192.0.2.${i}`).req('POST', '/auth/recover', { callsign: 'M0ABC', recoveryCode: 'WA-0000-0000-0000-0000-0000-0000-00' })).status,
        );
      expect(statuses.slice(0, failMax).every((s) => s === 401)).toBe(true);
      expect(statuses.at(-1)).toBe(429);
      expect((await client(app, '192.0.2.250').req('POST', '/auth/recover', { callsign: 'M0ABC', recoveryCode: issued.display })).status).toBe(200);
    });

    it('requires Turnstile only for the actions in the policy, and only when a secret is set', async () => {
      let calls = 0;
      const fakeFetch = (async () => {
        calls++;
        return new Response(JSON.stringify({ success: false }));
      }) as unknown as typeof fetch;
      const app = makeApp(fakeFetch);
      const withSecret = (c: ReturnType<typeof client>) => ({ ...c, req: (m: string, p: string, b?: unknown) => c.req(m, p, b) });
      const e = env as unknown as Env & { TURNSTILE_SECRET_KEY?: string };
      e.TURNSTILE_SECRET_KEY = 'secret';
      try {
        const reg = await withSecret(client(app)).req('POST', '/auth/register', { callsign: 'M0ABC' });
        expect(reg.json.error.code).toBe('TURNSTILE_FAILED');
        const rec = await client(app, '203.0.113.60').req('POST', '/auth/recover', {
          callsign: 'M0ABC',
          recoveryCode: 'WA-0000-0000-0000-0000-0000-0000-00',
          turnstileToken: 't',
        });
        expect(rec.json.error.code).toBe(v.name === 'War Machines' ? 'RECOVERY_INVALID' : 'TURNSTILE_FAILED');
      } finally {
        delete e.TURNSTILE_SECRET_KEY;
      }
      const ok = await client(app, '203.0.113.61').req('POST', '/auth/register', { callsign: 'M0ABC' });
      expect(ok.status).toBe(201);
      // A missing token is refused without calling Cloudflare; only the recovery (with a token) is verified, and only where the policy asks.
      expect(calls).toBe(v.name === 'War Machines' ? 0 : 1);
    });

    describe('sign-in under approved aliases (signInWithAliases)', () => {
      const WRONG = `${v.identity.keyPrefix}-0000-0000-0000-0000-0000-0000-00`;
      async function setUp(signInWithAliases?: boolean) {
        const app = makeApp(undefined, signInWithAliases === undefined ? {} : { signInWithAliases });
        const key = String((await client(app).req('POST', '/auth/register', { callsign: 'M9WHQ' })).json.accessKey);
        const pid = (await db().prepare('SELECT id FROM players').first<{ id: number }>())!.id;
        await db()
          .prepare("INSERT INTO player_aliases (player_id, callsign, status, created_at) VALUES (?1, '2E0WHQ', 'approved', 1), (?1, 'M7WHQ', 'revoked', 1)")
          .bind(pid)
          .run();
        await db().prepare('DELETE FROM test_audit').run();
        return { app, key, pid };
      }
      const strip = (j: Record<string, any>) => ({ ...j, requestId: 0 });

      it('signs in under an approved alias as the same player, with the primary in the principal and audit', async () => {
        const { app, key, pid } = await setUp(true);
        const b = client(app, '203.0.113.70');
        const ok = await b.req('POST', '/auth/login', { callsign: '2e0whq', accessKey: key });
        expect(ok.status).toBe(200);
        expect(ok.json.principal).toMatchObject({ callsign: 'M9WHQ', aliases: ['2E0WHQ'] });
        const me = await b.req('GET', '/private');
        expect(me.status).toBe(200);
        expect(me.json).toMatchObject({ playerId: pid, callsign: 'M9WHQ' });
        expect((await db().prepare('SELECT COUNT(*) AS n FROM sessions WHERE player_id = ?1').bind(pid).first<{ n: number }>())!.n).toBe(2);
        expect((await client(app, '203.0.113.71').req('POST', '/auth/login', { callsign: 'M9WHQ', accessKey: key })).status).toBe(200);
      });

      it('fails a revoked alias, an unknown callsign and a wrong key identically', async () => {
        const { app, key } = await setUp(true);
        const revoked = await client(app, '203.0.113.72').req('POST', '/auth/login', { callsign: 'M7WHQ', accessKey: key });
        const unknown = await client(app, '203.0.113.73').req('POST', '/auth/login', { callsign: 'G4NONE', accessKey: key });
        const wrong = await client(app, '203.0.113.74').req('POST', '/auth/login', { callsign: '2E0WHQ', accessKey: WRONG });
        expect(revoked.status).toBe(401);
        expect(strip(revoked.json)).toEqual(strip(unknown.json));
        expect(strip(wrong.json)).toEqual(strip(unknown.json));
        expect(revoked.json.error.code).toBe('INVALID_CREDENTIALS');
      });

      it('recovers under an approved alias; a revoked alias fails like a bad code', async () => {
        const { app, pid } = await setUp(true);
        const issued = await app.auth.recoveryCodeStatements(db(), pid, T0);
        await db().batch(issued.statements);
        const revoked = await client(app, '203.0.113.75').req('POST', '/auth/recover', { callsign: 'M7WHQ', recoveryCode: issued.display });
        const bad = await client(app, '203.0.113.76').req('POST', '/auth/recover', { callsign: '2E0WHQ', recoveryCode: WRONG });
        expect(strip(revoked.json)).toEqual(strip(bad.json));
        expect(revoked.json.error.code).toBe('RECOVERY_INVALID');
        const r = client(app, '203.0.113.77');
        const ok = await r.req('POST', '/auth/recover', { callsign: '2E0WHQ', recoveryCode: issued.display });
        expect(ok.status).toBe(200);
        expect(ok.json.principal.callsign).toBe('M9WHQ');
        expect((await r.req('GET', '/private')).json.playerId).toBe(pid);
        expect((await db().prepare("SELECT target FROM test_audit WHERE action = 'recover'").all()).results).toEqual([{ target: 'M9WHQ' }]);
      });

      for (const flag of [false, undefined]) {
        it(`refuses an approved alias when the flag is ${String(flag)}`, async () => {
          const { app, key, pid } = await setUp(flag);
          const r = await client(app, '203.0.113.78').req('POST', '/auth/login', { callsign: '2E0WHQ', accessKey: key });
          expect(r.status).toBe(401);
          expect(r.json.error.code).toBe('INVALID_CREDENTIALS');
          const issued = await app.auth.recoveryCodeStatements(db(), pid, T0);
          await db().batch(issued.statements);
          expect((await client(app, '203.0.113.79').req('POST', '/auth/recover', { callsign: '2E0WHQ', recoveryCode: issued.display })).json.error.code).toBe(
            'RECOVERY_INVALID',
          );
        });
      }

      it('still refuses to register a callsign held as an approved alias', async () => {
        const { app } = await setUp(true);
        expect((await client(app, '203.0.113.80').req('POST', '/auth/register', { callsign: '2E0WHQ' })).json.error.code).toBe('CALLSIGN_TAKEN');
      });
    });

    it('writes no audit row of its own outside the policy callback', async () => {
      const app = makeApp();
      await client(app).req('POST', '/auth/register', { callsign: 'M0ABC' });
      const tables = (await db().prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{ name: string }>()).results.map((t) => t.name);
      expect(tables).not.toContain('audit_log');
    });
  });
}
