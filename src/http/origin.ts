import { fail } from './errors.js';
import type { BaseEnv, RequestContext } from './router.js';

/**
 * State-changing requests must be JSON (enforced by `readJson`) and carry an Origin equal to the
 * Worker's own origin. In development, extra origins (e.g. the Vite dev server) may be allowed.
 */
export function assertSameOrigin<E extends BaseEnv>(c: RequestContext<E>): void {
  const origin = c.request.headers.get('Origin');
  const allowed = new Set([c.url.origin]);
  if (c.env.ENVIRONMENT === 'development' && c.env.DEV_ALLOWED_ORIGINS) {
    for (const o of c.env.DEV_ALLOWED_ORIGINS.split(',')) if (o.trim()) allowed.add(o.trim());
  }
  if (!origin || !allowed.has(origin)) {
    c.log('warn', 'csrf_rejected', { origin: origin ?? null });
    throw fail('CSRF_REJECTED', 'Cross-site request rejected.');
  }
}
