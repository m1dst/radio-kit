/** Minimal method + path-pattern router (War Machines ADR-0009). Patterns: `/things/:id`. */
import { fail } from './errors.js';

/** Environment fields the kit reads. Products extend it with their bindings. */
export interface BaseEnv {
  ENVIRONMENT?: string;
  DEV_ALLOWED_ORIGINS?: string;
}

export interface RequestContext<E extends BaseEnv = BaseEnv> {
  request: Request;
  env: E;
  url: URL;
  params: Record<string, string>;
  requestId: string;
  /** Unix seconds; injectable in tests through the product's test-clock header. */
  now: number;
  ctx: ExecutionContext;
  /** Response headers to merge (e.g. Set-Cookie). */
  responseHeaders: Headers;
  log: (level: 'info' | 'warn' | 'error', event: string, fields?: Record<string, unknown>) => void;
}

export type Handler<E extends BaseEnv = BaseEnv> = (c: RequestContext<E>) => Promise<Response> | Response;

interface Route<E extends BaseEnv> {
  method: string;
  pattern: string;
  parts: string[];
  handler: Handler<E>;
}

export class Router<E extends BaseEnv = BaseEnv> {
  private routes: Route<E>[] = [];

  on(method: string, pattern: string, handler: Handler<E>): this {
    this.routes.push({ method, pattern, parts: pattern.split('/').filter(Boolean), handler });
    return this;
  }
  get(p: string, h: Handler<E>): this {
    return this.on('GET', p, h);
  }
  post(p: string, h: Handler<E>): this {
    return this.on('POST', p, h);
  }

  /** Every registered `METHOD pattern`, for tests that check what a product exposes. */
  list(): string[] {
    return this.routes.map((r) => `${r.method} ${r.pattern}`);
  }

  match(method: string, path: string): { handler: Handler<E>; params: Record<string, string> } {
    const segs = path.split('/').filter(Boolean);
    let pathMatched = false;
    for (const r of this.routes) {
      if (r.parts.length !== segs.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < segs.length; i++) {
        const p = r.parts[i]!;
        const s = segs[i]!;
        if (p.startsWith(':')) {
          try {
            params[p.slice(1)] = decodeURIComponent(s);
          } catch {
            ok = false;
            break;
          }
        } else if (p !== s) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      pathMatched = true;
      if (r.method === method || (method === 'HEAD' && r.method === 'GET')) return { handler: r.handler, params };
    }
    if (pathMatched) throw fail('METHOD_NOT_ALLOWED', `Method ${method} is not allowed for this endpoint`);
    throw fail('NOT_FOUND', 'No such API endpoint');
  }
}
