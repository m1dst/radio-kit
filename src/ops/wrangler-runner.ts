/**
 * Runs the installation's Wrangler (the optional peer dependency): remote exports, migrations,
 * account lookups, secrets and deploys. Tests pass a fake runner.
 *
 * Secret values go on `stdin`, never in the arguments, and are never logged.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export interface WranglerResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface WranglerRunOptions {
  /** Written to the child's standard input, then closed (secret values). */
  stdin?: string;
  /** Extra environment variables (for example `CLOUDFLARE_ACCOUNT_ID`). */
  env?: Record<string, string | undefined>;
}

export type WranglerRunner = (args: string[], opts?: WranglerRunOptions) => Promise<WranglerResult>;

/** A runner for the Wrangler entry point at `bin`, started with this Node (no shell). */
export function wranglerRunnerFor(bin: string): WranglerRunner {
  return (args, opts = {}) =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [bin, ...args], {
        env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', ...opts.env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
      child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
      child.on('error', reject);
      child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
      // A child that exits without reading its input must not crash the parent (EPIPE).
      child.stdin.on('error', () => undefined);
      child.stdin.end(opts.stdin ?? '');
    });
}

/** The Wrangler bin in the consumer's node_modules (resolved from `cwd`). */
export function wranglerBinPath(cwd = process.cwd()): string {
  return join(dirname(createRequire(join(cwd, 'package.json')).resolve('wrangler/package.json')), 'bin', 'wrangler.js');
}

/** Wrangler from the consumer's node_modules, non-interactive, without metrics. */
export const wranglerRunner: WranglerRunner = (args, opts) => wranglerRunnerFor(wranglerBinPath())(args, opts);

/** Wrangler's `--persist-to` is the state folder; `openD1`'s is its `v3` subfolder. */
export function wranglerPersistDir(persistTo: string): string {
  return /[\\/]v3[\\/]?$/.test(persistTo) ? dirname(persistTo.replace(/[\\/]$/, '')) : persistTo;
}
