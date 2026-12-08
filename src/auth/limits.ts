/** D1 fixed-window rate limits (War Machines' `rate_limits` table: bucket, window_start, count). */
import { fail } from '../http/errors.js';

export interface LimitSpec {
  /** Bucket name prefix, e.g. `login-fail-call`. */
  name: string;
  max: number;
  windowSeconds: number;
}

const windowStart = (now: number, spec: LimitSpec) => now - (now % spec.windowSeconds);

function rateLimited(spec: LimitSpec, now: number) {
  const retryAfter = windowStart(now, spec) + spec.windowSeconds - now;
  return fail('RATE_LIMITED', 'Too many attempts. Please wait and try again.', { retryAfterSeconds: retryAfter }, { 'Retry-After': String(retryAfter) });
}

/** Throws RATE_LIMITED (with Retry-After) if the bucket is already at its limit; does not increment. */
export async function checkLimit(db: D1Database, spec: LimitSpec, key: string, now: number): Promise<void> {
  const row = await db
    .prepare('SELECT count FROM rate_limits WHERE bucket = ?1 AND window_start = ?2')
    .bind(`${spec.name}:${key}`, windowStart(now, spec))
    .first<{ count: number }>();
  if (row && row.count >= spec.max) throw rateLimited(spec, now);
}

const UPSERT = `INSERT INTO rate_limits (bucket, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT (bucket) DO UPDATE SET count = CASE WHEN window_start = ?2 THEN count + 1 ELSE 1 END, window_start = ?2`;

export function incrementStatement(db: D1Database, spec: LimitSpec, key: string, now: number): D1PreparedStatement {
  return db.prepare(UPSERT).bind(`${spec.name}:${key}`, windowStart(now, spec));
}

/**
 * Counts one attempt and throws RATE_LIMITED when it is over the limit. Counting and checking are
 * one statement, so a burst of concurrent requests can't all pass a check made before any of them
 * was counted. Refused attempts count too, within the window only.
 */
export async function consumeLimit(db: D1Database, spec: LimitSpec, key: string, now: number): Promise<void> {
  const row = await db.prepare(`${UPSERT} RETURNING count`).bind(`${spec.name}:${key}`, windowStart(now, spec)).first<{ count: number }>();
  if ((row?.count ?? 0) > spec.max) throw rateLimited(spec, now);
}

/** Gives back one attempt counted in this window (never below zero). */
export function refundStatement(db: D1Database, spec: LimitSpec, key: string, now: number): D1PreparedStatement {
  return db
    .prepare('UPDATE rate_limits SET count = MAX(count - 1, 0) WHERE bucket = ?1 AND window_start = ?2')
    .bind(`${spec.name}:${key}`, windowStart(now, spec));
}
