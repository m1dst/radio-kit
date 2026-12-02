/**
 * Runs the installation's Wrangler (the optional peer dependency) for the few things backup and
 * restore can't do through a D1 binding: a remote export and applying migrations. Tests pass a
 * fake runner.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export interface WranglerResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type WranglerRunner = (args: string[]) => Promise<WranglerResult>;

/** Wrangler from the consumer's node_modules, non-interactive, without metrics. */
export const wranglerRunner: WranglerRunner = (args) =>
  new Promise((resolve, reject) => {
    const bin = join(dirname(createRequire(join(process.cwd(), 'package.json')).resolve('wrangler/package.json')), 'bin', 'wrangler.js');
    const child = spawn(process.execPath, [bin, ...args], {
      env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });

/** Wrangler's `--persist-to` is the state folder; `openD1`'s is its `v3` subfolder. */
export function wranglerPersistDir(persistTo: string): string {
  return /[\\/]v3[\\/]?$/.test(persistTo) ? dirname(persistTo.replace(/[\\/]$/, '')) : persistTo;
}
