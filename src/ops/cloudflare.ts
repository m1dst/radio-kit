/**
 * Cloudflare account operations through the installation's Wrangler (Worked All 009 research R1;
 * re-derived from War Machines' `scripts/lib/cloudflare.ts`): sign-in, D1 lookup and create,
 * secrets, migrations, deploy and the point-in-time bookmark.
 *
 * Nothing here deletes or replaces a resource. Secret values travel on stdin or in a temporary
 * 0600 file that is deleted at once; they never appear in arguments, errors or logs.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wranglerRunner, type WranglerResult, type WranglerRunner } from './wrangler-runner.js';

export type Env = Record<string, string | undefined>;

export interface WhoAmI {
  loggedIn: boolean;
  email?: string;
  accounts: { id: string; name: string }[];
  /** Wrangler's own message when the check failed (never contains a token). */
  error?: string;
}

export interface D1Info {
  uuid: string;
  name: string;
}

/** A Free-plan (or account) limit Cloudflare refused with. */
export class CloudflareLimitError extends Error {
  constructor(
    readonly limit: 'workers' | 'databases',
    message: string,
  ) {
    super(message);
  }
}

/** The first JSON value in mixed Wrangler output. */
export function parseJsonOutput<T>(text: string): T {
  const start = text.search(/[[{]/);
  if (start < 0) throw new Error(`Expected JSON from Wrangler, got: ${text.slice(0, 300)}`);
  return JSON.parse(text.slice(start)) as T;
}

const tail = (r: WranglerResult) => (r.stderr || r.stdout).trim().slice(-1500);

async function must(run: WranglerRunner, args: string[], env: Env, what: string): Promise<WranglerResult> {
  const r = await run(args, { env });
  if (r.code !== 0) throw new Error(`${what} failed (wrangler exit ${r.code}):\n${tail(r)}`);
  return r;
}

export async function whoami(run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<WhoAmI> {
  const r = await run(['whoami', '--json'], { env });
  const error = tail(r).slice(-600) || undefined;
  if (r.code !== 0) return { loggedIn: false, accounts: [], ...(error ? { error } : {}) };
  try {
    const j = parseJsonOutput<{ loggedIn?: boolean; email?: string; accounts?: { id: string; name: string }[] }>(r.stdout);
    return { loggedIn: j.loggedIn !== false, ...(j.email ? { email: j.email } : {}), accounts: (j.accounts ?? []).map((a) => ({ id: a.id, name: a.name })) };
  } catch {
    return { loggedIn: false, accounts: [], ...(error ? { error } : {}) };
  }
}

export async function listD1(run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<D1Info[]> {
  const r = await must(run, ['d1', 'list', '--json'], env, 'Listing D1 databases');
  return parseJsonOutput<D1Info[]>(r.stdout).map((d) => ({ uuid: d.uuid, name: d.name }));
}

export async function findD1(name: string, run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<D1Info | null> {
  return (await listD1(run, env)).find((d) => d.name === name) ?? null;
}

/** Creates the database only if it doesn't exist (never deletes or replaces one). */
export async function ensureD1(name: string, run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<{ db: D1Info; created: boolean }> {
  const existing = await findD1(name, run, env);
  if (existing) return { db: existing, created: false };
  const r = await run(['d1', 'create', name], { env });
  if (r.code !== 0) {
    if (/limit|maximum number of databases|10\s*databases/i.test(tail(r)))
      throw new CloudflareLimitError('databases', `Cloudflare refused a new database: the account has reached its D1 database limit. ${tail(r).slice(-300)}`);
    throw new Error(`Creating D1 database ${name} failed:\n${tail(r)}`);
  }
  const created = await findD1(name, run, env);
  if (!created) throw new Error(`D1 database ${name} was created but couldn't be found afterwards`);
  return { db: created, created: true };
}

/** Database size, when Wrangler reports it. */
export async function d1Info(name: string, run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<{ sizeBytes: number | null }> {
  const r = await must(run, ['d1', 'info', name, '--json'], env, 'Reading D1 info');
  const j = parseJsonOutput<Record<string, unknown>>(r.stdout);
  const size = j.database_size ?? j.file_size;
  return { sizeBytes: typeof size === 'number' ? size : null };
}

/** Applies migrations (forward only; applied ones are skipped). */
export async function applyMigrations(database: string, config: string, run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<string> {
  const r = await must(run, ['d1', 'migrations', 'apply', database, '--remote', '-c', config], env, 'Applying migrations');
  return r.stdout;
}

/** Migration files not yet applied to the remote database. */
export async function pendingMigrations(database: string, config: string, run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<string[]> {
  const r = await must(run, ['d1', 'migrations', 'list', database, '--remote', '-c', config], env, 'Listing migrations');
  if (/No migrations to apply/i.test(r.stdout)) return [];
  return [...new Set([...r.stdout.matchAll(/\b\d{4}_[a-z0-9_]+\.sql\b/g)].map((m) => m[0]))];
}

/** Secret names on the Worker, or null if the Worker doesn't exist yet. */
export async function secretNames(config: string, run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<string[] | null> {
  const r = await run(['secret', 'list', '-c', config, '--format', 'json'], { env });
  if (r.code !== 0) return null;
  try {
    return parseJsonOutput<{ name: string }[]>(r.stdout).map((s) => s.name);
  } catch {
    return null;
  }
}

/** Sets one secret; the value goes on stdin. */
export async function putSecret(config: string, name: string, value: string, run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<void> {
  const r = await run(['secret', 'put', name, '-c', config], { stdin: value, env });
  if (r.code !== 0) throw new Error(`Setting secret ${name} failed:\n${tail(r).split(value).join('***')}`);
}

export function parseWorkersDevUrl(output: string): string | null {
  const m = /https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.workers\.dev/i.exec(output);
  return m ? m[0] : null;
}

/**
 * Deploys the Worker and its assets. New secrets (a generated salt, say) go with the version
 * through a temporary 0600 file, deleted straight afterwards, also when the deploy fails.
 */
export async function deployWorker(opts: {
  config: string;
  secrets?: Record<string, string>;
  message?: string;
  env?: Env;
  run?: WranglerRunner;
}): Promise<{ url: string | null; output: string }> {
  const run = opts.run ?? wranglerRunner;
  const args = ['deploy', '-c', opts.config];
  if (opts.message) args.push('--message', opts.message.slice(0, 100));
  let dir: string | null = null;
  try {
    if (opts.secrets && Object.keys(opts.secrets).length) {
      dir = mkdtempSync(join(tmpdir(), 'rk-secrets-'));
      const file = join(dir, 'secrets.json');
      writeFileSync(file, JSON.stringify(opts.secrets), { mode: 0o600 });
      args.push('--secrets-file', file);
    }
    const r = await run(args, { env: opts.env ?? {} });
    const output = r.stdout + r.stderr;
    if (r.code !== 0) {
      let text = tail(r);
      for (const v of Object.values(opts.secrets ?? {})) if (v) text = text.split(v).join('***');
      if (/workers\.dev subdomain|register a workers\.dev/i.test(text))
        throw new Error(
          'Your Cloudflare account has no workers.dev subdomain yet. Open the Cloudflare dashboard → Workers & Pages once to choose one (free), then run this again.',
        );
      if (/exceeded the limit of \d+ (?:workers|scripts)|script limit|code: 10037/i.test(text))
        throw new CloudflareLimitError(
          'workers',
          `Cloudflare refused the deploy: the account has reached its limit of Workers per account (100 on the Free plan). Remove a Worker you no longer use, or use another account.\n${text.slice(-300)}`,
        );
      throw new Error(`Deploy failed (wrangler exit ${r.code}):\n${text}`);
    }
    return { url: parseWorkersDevUrl(output), output };
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

/** The database's current point-in-time bookmark (the rollback handle), or null if unavailable. */
export async function timeTravelBookmark(database: string, config: string, run: WranglerRunner = wranglerRunner, env: Env = {}): Promise<string | null> {
  const r = await run(['d1', 'time-travel', 'info', database, '--json', '-c', config], { env });
  if (r.code !== 0) return null;
  try {
    return parseJsonOutput<{ bookmark?: string }>(r.stdout).bookmark ?? null;
  } catch {
    return null;
  }
}
