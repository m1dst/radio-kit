/** The API entry point: request ids, the test clock, error envelopes and one JSON log line per request. */
import { classifyPlatformError, fail, HttpError } from './errors.js';
import { errorResponse } from './response.js';
import type { BaseEnv, RequestContext, Router } from './router.js';

export function logLine(level: string, event: string, fields: Record<string, unknown>): void {
  const line = JSON.stringify({ level, event, ...fields });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export interface ApiHandlerOptions<E extends BaseEnv> {
  /** e.g. `/api/v1` */
  prefix: string;
  router: Router<E>;
  /** Header naming a Unix time to use as "now", honoured only when `ENVIRONMENT === 'test'` (e.g. `X-WM-Test-Now`). */
  testClockHeader: string;
}

export function createApiHandler<E extends BaseEnv>(opts: ApiHandlerOptions<E>) {
  const { prefix, router, testClockHeader } = opts;
  const requestNow = (request: Request, env: E): number => {
    if (env.ENVIRONMENT === 'test') {
      const t = Number(request.headers.get(testClockHeader));
      if (Number.isInteger(t) && t > 0) return t;
    }
    return Math.floor(Date.now() / 1000);
  };

  return async function handleApi(request: Request, env: E, ctx: ExecutionContext): Promise<Response> {
    const started = Date.now();
    const url = new URL(request.url);
    const requestId = request.headers.get('CF-Ray') ?? crypto.randomUUID();
    const c: RequestContext<E> = {
      request,
      env,
      url,
      params: {},
      requestId,
      now: requestNow(request, env),
      ctx,
      responseHeaders: new Headers(),
      log: (level, event, fields = {}) => logLine(level, event, { requestId, ...fields }),
    };
    let response: Response;
    let code: string | undefined;
    try {
      if (!url.pathname.startsWith(prefix + '/') && url.pathname !== prefix) throw fail('NOT_FOUND', `Unknown API version. Use ${prefix}/.`);
      const path = url.pathname.slice(prefix.length) || '/';
      const { handler, params } = router.match(request.method, path);
      c.params = params;
      response = await handler(c);
    } catch (err) {
      const apiErr = err instanceof HttpError ? err : classifyPlatformError(err);
      if (apiErr) {
        code = apiErr.code;
        response = errorResponse(apiErr, requestId);
      } else {
        code = 'INTERNAL_ERROR';
        // The error class and message only: never request bodies, cookies or keys.
        c.log('error', 'unhandled_error', { error: err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 500) : 'unknown' });
        response = errorResponse(fail('INTERNAL_ERROR', 'Something went wrong. Please try again later.'), requestId);
      }
    }
    const headers = new Headers(response.headers);
    headers.set('X-Request-Id', requestId);
    c.responseHeaders.forEach((v, k) => headers.append(k, v));
    logLine(code && code !== 'NOT_FOUND' ? 'warn' : 'info', 'request', {
      requestId,
      method: request.method,
      path: url.pathname,
      status: response.status,
      ms: Date.now() - started,
      ...(code ? { code } : {}),
    });
    return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
  };
}
