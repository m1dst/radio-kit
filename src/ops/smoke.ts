/**
 * Read-only smoke checks against a deployed site (Worked All 009 research R1, R6; re-derived from
 * War Machines' `scripts/lib/smoke.ts`). Products supply their own checks; the kit supplies
 * waiting for the health and version endpoints (`/api/v1/health`, `/api/v1/version`).
 */

export interface WaitOptions {
  timeoutMs?: number;
  intervalMs?: number;
  /** For tests. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Waits until the health endpoint answers 200 (a new workers.dev route can take a minute). */
export async function waitForHealthy(base: string, opts: WaitOptions = {}): Promise<boolean> {
  const f = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? realSleep;
  const now = opts.now ?? Date.now;
  const until = now() + (opts.timeoutMs ?? 120_000);
  while (now() < until) {
    try {
      if ((await f(`${base}/api/v1/health`, { headers: { 'Cache-Control': 'no-cache' } })).ok) return true;
    } catch {
      /* not reachable yet */
    }
    await sleep(opts.intervalMs ?? 4000);
  }
  return false;
}

/**
 * Waits until the site reports `version` `stableReads` times in a row (Cloudflare rolls a version
 * out over a few seconds, so one matching answer can be followed by an old one). Returns the last
 * version seen, so a timeout can say what was there.
 */
export async function waitForVersion(base: string, version: string, opts: WaitOptions & { stableReads?: number } = {}): Promise<string | null> {
  const f = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? realSleep;
  const now = opts.now ?? Date.now;
  const stable = opts.stableReads ?? 3;
  const until = now() + (opts.timeoutMs ?? 90_000);
  let last: string | null = null;
  let streak = 0;
  while (now() < until) {
    let current: string | null = null;
    try {
      const r = await f(`${base}/api/v1/version`, { headers: { 'Cache-Control': 'no-cache' } });
      if (r.ok) current = ((await r.json()) as { version?: string }).version ?? null;
    } catch {
      /* not reachable yet */
    }
    if (current !== null) last = current;
    streak = current === version ? streak + 1 : 0;
    if (streak >= stable) return current;
    await sleep(opts.intervalMs ?? 2000);
  }
  return last;
}

export interface SmokeCheck {
  name: string;
  /** Resolves with a detail line, or throws with the reason. */
  run: (base: string, fetchImpl: typeof fetch) => Promise<string>;
}

export interface SmokeResult {
  name: string;
  ok: boolean;
  detail: string;
}

export async function runSmoke(base: string, checks: SmokeCheck[], opts: { fetchImpl?: typeof fetch } = {}): Promise<SmokeResult[]> {
  const f = opts.fetchImpl ?? fetch;
  const results: SmokeResult[] = [];
  for (const c of checks) {
    try {
      results.push({ name: c.name, ok: true, detail: await c.run(base, f) });
    } catch (e) {
      results.push({ name: c.name, ok: false, detail: e instanceof Error ? e.message : String(e) });
    }
  }
  return results;
}
