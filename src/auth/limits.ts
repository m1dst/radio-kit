/** D1 fixed-window rate limits (War Machines' `rate_limits` table: bucket, window_start, count). */
import { fail } from '../http/errors.js';

export interface LimitSpec {
  /** Bucket name prefix, e.g. `login-fail-call`. */
  name: string;
  max: number;
  windowSeconds: number;
}

const windowStart = (now: number, spec: LimitSpec) => now - (now % spec.windowSeconds);

/** Throws RATE_LIMITED (with Retry-After) if the bucket is already at its limit; does not increment. */
export async function checkLimit(db: D1Database, spec: LimitSpec, key: string, now: number): Promise<void> {
  const ws = windowStart(now, spec);
  const row = await db
    .prepare('SELECT count FROM rate_limits WHERE bucket = ?1 AND window_start = ?2')
    .bind(`${spec.name}:${key}`, ws)
    .first<{ count: number }>();
  if (row && row.count >= spec.max) {
    const retryAfter = ws + spec.windowSeconds - now;
    throw fail('RATE_LIMITED', 'Too many attempts. Please wait and try again.', { retryAfterSeconds: retryAfter }, { 'Retry-After': String(retryAfter) });
  }
}

export function incrementStatement(db: D1Database, spec: LimitSpec, key: string, now: number): D1PreparedStatement {
  const ws = windowStart(now, spec);
  return db
    .prepare(
      `INSERT INTO rate_limits (bucket, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT (bucket) DO UPDATE SET count = CASE WHEN window_start = ?2 THEN count + 1 ELSE 1 END, window_start = ?2`,
    )
    .bind(`${spec.name}:${key}`, ws);
}

/** Check, then increment; throws when the limit is exceeded. */
export async function consumeLimit(db: D1Database, spec: LimitSpec, key: string, now: number): Promise<void> {
  await checkLimit(db, spec, key, now);
  await incrementStatement(db, spec, key, now).run();
}
