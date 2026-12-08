/** The zone's /api/ rate-limiting rule (ADR-0006), against a fake Cloudflare API. */
import { describe, expect, it } from 'vitest';
import { API_RATE_LIMIT_DESCRIPTION, apiRateLimitRule, describeRateLimit, ensureApiRateLimit, zoneCandidates } from './index.js';

interface Seen {
  method: string;
  path: string;
  body?: unknown;
  auth: string | null;
}

const ok = (result: unknown) => ({ status: 200, body: { success: true, errors: [], result } });
const fail = (status: number, message: string, code = 10000) => ({ status, body: { success: false, errors: [{ code, message }] } });

/** A fake API: `routes` maps "METHOD path" to a response; anything else is a 404. */
function api(routes: Record<string, { status: number; body: unknown }>) {
  const seen: Seen[] = [];
  const fetchImpl = (async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.cloudflare.com/client/v4', '');
    const method = init.method ?? 'GET';
    const headers = new Headers(init.headers);
    seen.push({ method, path, auth: headers.get('Authorization'), ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
    const r = routes[`${method} ${path}`] ?? fail(404, 'not found', 10003);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { fetchImpl, seen };
}

const ZONES = {
  'GET /zones?name=workedall.example.org': ok([]),
  'GET /zones?name=example.org': ok([{ id: 'z1', name: 'example.org' }]),
};
const ENTRY = '/zones/z1/rulesets/phases/http_ratelimit/entrypoint';
const opts = { hostname: 'workedall.example.org', token: 'tok' };

describe('ensureApiRateLimit', () => {
  it('Free-plan rule: /api/ paths, per IP, 100 per 10 s, blocked for 10 s', () => {
    expect(apiRateLimitRule()).toEqual({
      description: API_RATE_LIMIT_DESCRIPTION,
      expression: 'starts_with(http.request.uri.path, "/api/")',
      action: 'block',
      ratelimit: { characteristics: ['cf.colo.id', 'ip.src'], period: 10, requests_per_period: 100, mitigation_timeout: 10 },
    });
  });

  it('zone candidates run from the longest suffix to the registrable-looking one', () => {
    expect(zoneCandidates('a.b.example.org.')).toEqual(['a.b.example.org', 'b.example.org', 'example.org']);
  });

  it('a zone with no rate-limiting rules gets its entry point with the rule (nothing replaced)', async () => {
    const a = api({ ...ZONES, [`PUT ${ENTRY}`]: ok({ id: 'rs1' }) });
    expect(await ensureApiRateLimit({ ...opts, fetchImpl: a.fetchImpl })).toEqual({ status: 'created', zone: 'example.org' });
    expect(a.seen.map((s) => `${s.method} ${s.path}`)).toEqual([
      'GET /zones?name=workedall.example.org',
      'GET /zones?name=example.org',
      `GET ${ENTRY}`,
      `PUT ${ENTRY}`,
    ]);
    expect(a.seen.at(-1)!.body).toEqual({ rules: [apiRateLimitRule()] });
    expect(a.seen.every((s) => s.auth === 'Bearer tok')).toBe(true);
  });

  it('the rule already there (a second site on the zone, or a re-run): nothing is written', async () => {
    const a = api({ ...ZONES, [`GET ${ENTRY}`]: ok({ id: 'rs1', rules: [{ description: API_RATE_LIMIT_DESCRIPTION, expression: 'tuned by the owner' }] }) });
    expect(await ensureApiRateLimit({ ...opts, fetchImpl: a.fetchImpl })).toEqual({ status: 'present', zone: 'example.org' });
    expect(a.seen.some((s) => s.method !== 'GET')).toBe(false);
  });

  it('an equivalent rule made by hand counts as present', async () => {
    const a = api({
      ...ZONES,
      [`GET ${ENTRY}`]: ok({ id: 'rs1', rules: [{ description: 'mine', expression: 'starts_with(http.request.uri.path, "/api/")' }] }),
    });
    expect((await ensureApiRateLimit({ ...opts, fetchImpl: a.fetchImpl })).status).toBe('present');
  });

  it('another rule in the zone: adds this one with POST, never PUT (which would replace it)', async () => {
    const a = api({
      ...ZONES,
      [`GET ${ENTRY}`]: ok({ id: 'rs1', rules: [{ description: 'login guard', expression: 'x' }] }),
      'POST /zones/z1/rulesets/rs1/rules': ok({ id: 'rs1' }),
    });
    expect((await ensureApiRateLimit({ ...opts, fetchImpl: a.fetchImpl })).status).toBe('created');
    expect(a.seen.some((s) => s.method === 'PUT')).toBe(false);
    expect(a.seen.at(-1)!.body).toEqual(apiRateLimitRule());
  });

  it('the Free quota taken by another rule: a warning that says what to do, and no failure', async () => {
    const a = api({
      ...ZONES,
      [`GET ${ENTRY}`]: ok({ id: 'rs1', rules: [{ description: 'login guard', expression: 'x' }] }),
      'POST /zones/z1/rulesets/rs1/rules': fail(400, 'exceeded maximum number of rules', 20217),
    });
    const r = await ensureApiRateLimit({ ...opts, fetchImpl: a.fetchImpl });
    expect(r.status).toBe('warning');
    expect(describeRateLimit(r)).toMatch(/1 other rate-limiting rule.*exceeded maximum number of rules \(20217\).*Free plan allows one/s);
    expect(describeRateLimit(r)).toContain('Security rules');
  });

  it('a token without the WAF permission: a warning with Cloudflare’s message and the manual steps', async () => {
    const a = api({ ...ZONES, [`GET ${ENTRY}`]: fail(403, 'Authentication error', 10000) });
    const r = await ensureApiRateLimit({ ...opts, fetchImpl: a.fetchImpl });
    expect(r).toMatchObject({ status: 'warning', zone: 'example.org' });
    expect(describeRateLimit(r)).toMatch(/HTTP 403: Authentication error \(10000\)/);
    expect(describeRateLimit(r)).toContain('Zone WAF: Edit');
  });

  it('no zone visible, a refused zone read, or a network error: warnings, never a throw', async () => {
    expect((await ensureApiRateLimit({ ...opts, fetchImpl: api({}).fetchImpl })).status).toBe('warning');
    const refused = api({ 'GET /zones?name=workedall.example.org': fail(403, 'no') });
    expect(describeRateLimit(await ensureApiRateLimit({ ...opts, fetchImpl: refused.fetchImpl }))).toContain('HTTP 403');
    const down = (async () => {
      throw new Error('getaddrinfo ENOTFOUND');
    }) as typeof fetch;
    expect(describeRateLimit(await ensureApiRateLimit({ ...opts, fetchImpl: down }))).toContain('ENOTFOUND');
  });

  it('without an API token nothing is called', async () => {
    const a = api(ZONES);
    expect((await ensureApiRateLimit({ hostname: 'workedall.example.org', token: undefined, fetchImpl: a.fetchImpl })).status).toBe('skipped');
    expect(a.seen).toEqual([]);
  });

  it('the token never appears in a result', async () => {
    const a = api({ ...ZONES, [`GET ${ENTRY}`]: fail(403, 'Authentication error') });
    const r = await ensureApiRateLimit({ ...opts, token: 'secret-token-value', fetchImpl: a.fetchImpl });
    expect(JSON.stringify(r)).not.toContain('secret-token-value');
  });
});
