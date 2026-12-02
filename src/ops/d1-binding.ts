/**
 * A real `D1Database` binding for local tooling (organiser CLIs, scripts), opened with wrangler's
 * `getPlatformProxy`: the local Miniflare database, or the installation's real database through
 * wrangler's remote bindings. Tools then use the same prepared-statement code as the Worker:
 * values are always bound parameters, never rendered into SQL text (Worked All constitution VII),
 * and bound values aren't subject to D1's 100 KB statement limit.
 *
 * Remote bindings need the D1 binding marked `"remote": true`. Installations keep that off in
 * their committed config, so remote mode writes a derived config beside the original (same
 * directory, so relative paths still resolve) and deletes it on `dispose()`.
 *
 * Chosen over War Machines' `wrangler d1 execute` adapter, which renders values into SQL text.
 * If a future wrangler drops remote D1 bindings, the fallback is the D1 REST API `/query` with
 * `params` behind the same `D1Database` shape (Worked All 003 research R14).
 */
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface OpenD1Options {
  /** The installation's wrangler config (JSON or JSONC). */
  configPath: string;
  /** The D1 binding name in that config, e.g. `DB`. */
  binding: string;
  /** True: the real database through remote bindings (needs wrangler login). False: local Miniflare. */
  remote: boolean;
  /**
   * Local state directory. Default: `.wrangler/state/v3` beside the config file, where
   * `wrangler d1 … --local --config <file>` and `wrangler dev` keep it, so they share one database.
   */
  persistTo?: string;
  /** Wrangler environment name, if the config uses environments. */
  environment?: string;
  /** For tests: replaces wrangler's `getPlatformProxy`. */
  getPlatformProxy?: GetPlatformProxy;
}

type GetPlatformProxy = (opts: {
  configPath?: string;
  environment?: string;
  persist?: boolean | { path: string };
  remoteBindings?: boolean;
}) => Promise<{ env: Record<string, unknown>; dispose(): Promise<void> }>;

export interface OpenD1Result {
  db: D1Database;
  dispose(): Promise<void>;
}

interface RawD1 {
  binding: string;
  remote?: boolean;
  [k: string]: unknown;
}

async function readRawConfig(configPath: string): Promise<Record<string, unknown> & { d1_databases?: RawD1[] }> {
  const { experimental_readRawConfig } = await import('wrangler');
  return experimental_readRawConfig({ config: configPath }).rawConfig as Record<string, unknown> & { d1_databases?: RawD1[] };
}

export async function openD1(opts: OpenD1Options): Promise<OpenD1Result> {
  const raw = await readRawConfig(opts.configPath);
  const d1 = raw.d1_databases?.find((d) => d.binding === opts.binding);
  if (!d1) throw new Error(`${opts.configPath} has no D1 binding "${opts.binding}"`);

  const getPlatformProxy: GetPlatformProxy = opts.getPlatformProxy ?? ((await import('wrangler')).getPlatformProxy as unknown as GetPlatformProxy);
  let configPath = opts.configPath;
  let derived: string | null = null;
  if (opts.remote) {
    derived = join(dirname(opts.configPath), `.${randomUUID()}.remote.generated.json`);
    const config = { ...raw, d1_databases: raw.d1_databases!.map((d) => (d.binding === opts.binding ? { ...d, remote: true } : d)) };
    writeFileSync(derived, JSON.stringify(config, null, 2));
    configPath = derived;
  }
  const cleanup = () => {
    if (derived) rmSync(derived, { force: true });
  };
  try {
    const proxy = await getPlatformProxy({
      configPath,
      ...(opts.environment ? { environment: opts.environment } : {}),
      persist: { path: opts.persistTo ?? join(dirname(opts.configPath), '.wrangler', 'state', 'v3') },
      remoteBindings: opts.remote,
    });
    const db = proxy.env[opts.binding] as D1Database | undefined;
    if (!db) {
      await proxy.dispose();
      throw new Error(`wrangler returned no binding "${opts.binding}"`);
    }
    return {
      db,
      dispose: async () => {
        try {
          await proxy.dispose();
        } finally {
          cleanup();
        }
      },
    };
  } catch (e) {
    cleanup();
    throw e;
  }
}
