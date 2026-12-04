/**
 * `http` (001 T063; Worked All 004 T014): router, JSON bodies, error envelope, security headers,
 * origin check, product error codes and the test clock. Behaviour is War Machines'.
 */
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  API_SECURITY_HEADERS,
  assertSameOrigin,
  createApiHandler,
  defineErrorCodes,
  HttpError,
  jsonResponse,
  KIT_ERROR_STATUS,
  readJson,
  requireObject,
  requireString,
  Router,
  type BaseEnv,
  type RequestContext,
} from './index.js';

type Env = BaseEnv & { DB: D1Database };
const testEnv = env as unknown as Env;

function app(router: Router<Env>) {
  return createApiHandler<Env>({ prefix: '/api/v1', router, testClockHeader: 'X-TK-Test-Now' });
}
async function call(router: Router<Env>, req: Request, e: Env = testEnv): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await app(router)(req, e, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
const url = (p: string) => `https://kit.test/api/v1${p}`;

describe('Router', () => {
  const r = new Router<Env>().get('/things/:id', (c) => jsonResponse({ id: c.params.id })).post('/things', () => jsonResponse({ ok: true }, { status: 201 }));

  it('matches params (URI-decoded), serves HEAD from GET, and distinguishes 405 from 404', async () => {
    expect(await (await call(r, new Request(url('/things/a%20b')))).json()).toEqual({ id: 'a b' });
    expect((await call(r, new Request(url('/things/x'), { method: 'HEAD' }))).status).toBe(200);
    const notAllowed = await call(r, new Request(url('/things/x'), { method: 'POST' }));
    expect(notAllowed.status).toBe(405);
    expect(((await notAllowed.json()) as { error: { code: string } }).error.code).toBe('METHOD_NOT_ALLOWED');
    const missing = await call(r, new Request(url('/nothing')));
    expect(missing.status).toBe(404);
    const body = (await missing.json()) as { error: { code: string; message: string }; requestId: string };
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.requestId).toBe(missing.headers.get('X-Request-Id'));
    expect((await call(r, new Request('https://kit.test/api/v2/things/x'))).status).toBe(404);
    expect((await call(r, new Request(url('/things/%E0%A4%A')))).status).toBe(404);
  });

  it('sets the security headers, no-store and a request id on every response', async () => {
    const res = await call(r, new Request(url('/things/1'), { headers: { 'CF-Ray': 'ray-123' } }));
    for (const [k, v] of Object.entries(API_SECURITY_HEADERS)) expect(res.headers.get(k)).toBe(v);
    expect(res.headers.get('Content-Security-Policy')).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Request-Id')).toBe('ray-123');
  });
});

describe('readJson', () => {
  const r = new Router<Env>().post('/echo', async (c) => jsonResponse(requireObject(await readJson(c.request, 1024))));
  const post = (body: BodyInit, type = 'application/json', extra: Record<string, string> = {}) =>
    call(r, new Request(url('/echo'), { method: 'POST', body, headers: { 'Content-Type': type, ...extra } }));

  it('requires JSON, limits size (declared and streamed), rejects bad JSON and non-objects', async () => {
    expect((await post('{"a":1}')).status).toBe(200);
    expect((await post('a=1', 'application/x-www-form-urlencoded')).status).toBe(415);
    const big = await post(JSON.stringify({ a: 'x'.repeat(2000) }));
    expect(big.status).toBe(413);
    expect(((await big.json()) as { error: { details: unknown } }).error.details).toEqual({ maxBytes: 1024 });
    const stream = new ReadableStream({
      start(ctl) {
        ctl.enqueue(new TextEncoder().encode('{"a":"' + 'y'.repeat(1100) + '"}'));
        ctl.close();
      },
    });
    expect(
      (
        await call(
          r,
          new Request(url('/echo'), { method: 'POST', body: stream, headers: { 'Content-Type': 'application/json' }, duplex: 'half' } as RequestInit),
        )
      ).status,
    ).toBe(413);
    const bad = await post('{nope');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe('VALIDATION_FAILED');
    expect((await post('[1,2]')).status).toBe(400);
  });

  it('requireString reports the field', () => {
    expect(() => requireString({ a: '' }, 'a', 5)).toThrowError(HttpError);
    try {
      requireString({ a: 'toolong' }, 'a', 5);
    } catch (e) {
      expect((e as HttpError).details).toEqual({ field: 'a' });
    }
  });
});

describe('assertSameOrigin', () => {
  const r = new Router<Env>().post('/write', (c) => {
    assertSameOrigin(c);
    return jsonResponse({ ok: true });
  });
  const write = (origin: string | null, e: Env = testEnv) =>
    call(
      r,
      new Request(url('/write'), { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) } }),
      e,
    );

  it('accepts the site origin only; extra dev origins only in development', async () => {
    expect((await write('https://kit.test')).status).toBe(200);
    const missing = await write(null);
    expect(missing.status).toBe(403);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe('CSRF_REJECTED');
    expect((await write('https://evil.test')).status).toBe(403);
    expect((await write('http://localhost:5173', { ...testEnv, DEV_ALLOWED_ORIGINS: 'http://localhost:5173' })).status).toBe(403);
    expect((await write('http://localhost:5173', { ...testEnv, ENVIRONMENT: 'development', DEV_ALLOWED_ORIGINS: 'http://localhost:5173' })).status).toBe(200);
  });
});

describe('error codes', () => {
  it('product codes merge with the kit codes and carry their status', async () => {
    const codes = defineErrorCodes({ GAME_NOT_OPEN: 409, ENTRY_CLOSED: 409 });
    expect(codes.status.ENTRY_CLOSED).toBe(409);
    expect(codes.status.NOT_FOUND).toBe(404);
    const r = new Router<Env>().get('/closed', () => {
      throw codes.fail('ENTRY_CLOSED', 'Closed.', { at: 1 });
    });
    const res = await call(r, new Request(url('/closed')));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: 'ENTRY_CLOSED', message: 'Closed.', details: { at: 1 } } });
    expect(KIT_ERROR_STATUS).not.toHaveProperty('GAME_NOT_OPEN');
  });

  it('a product code cannot redefine a kit code (type level)', () => {
    // @ts-expect-error NOT_FOUND is a kit code (and it throws at run time too).
    expect(() => defineErrorCodes({ NOT_FOUND: 400 })).toThrow(/kit code/);
    expectTypeOf(defineErrorCodes({ X: 400 }).status.RATE_LIMITED).toEqualTypeOf<number>();
  });

  it('unexpected errors become INTERNAL_ERROR without leaking the message; quota errors become QUOTA_EXCEEDED', async () => {
    const r = new Router<Env>()
      .get('/boom', () => {
        throw new Error('secret detail');
      })
      .get('/quota', () => {
        throw new Error('D1_ERROR: daily limit exceeded');
      });
    const boom = await call(r, new Request(url('/boom')));
    expect(boom.status).toBe(500);
    expect(JSON.stringify(await boom.json())).not.toContain('secret detail');
    expect((await call(r, new Request(url('/quota')))).status).toBe(503);
  });
});

describe('test clock', () => {
  const r = new Router<Env>().get('/now', (c: RequestContext<Env>) => jsonResponse({ now: c.now }));
  it('honours the product test-clock header only when ENVIRONMENT=test', async () => {
    const req = () => new Request(url('/now'), { headers: { 'X-TK-Test-Now': '1800000000' } });
    expect(await (await call(r, req(), { ...testEnv, ENVIRONMENT: 'test' })).json()).toEqual({ now: 1800000000 });
    const real = (await (await call(r, req(), { ...testEnv, ENVIRONMENT: 'production' })).json()) as { now: number };
    expect(real.now).not.toBe(1800000000);
  });
});

describe('response headers from handlers', () => {
  it('merges Set-Cookie and other handler headers', async () => {
    const r = new Router<Env>().get('/cookie', (c) => {
      c.responseHeaders.append('Set-Cookie', 'a=1; Path=/');
      return jsonResponse({});
    });
    expect((await call(r, new Request(url('/cookie')))).headers.get('Set-Cookie')).toBe('a=1; Path=/');
  });
});
