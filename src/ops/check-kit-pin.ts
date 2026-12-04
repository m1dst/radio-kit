/**
 * `tsx node_modules/@sdarc/radio-kit/src/ops/check-kit-pin.ts [--strict] [--name <package>]`
 * (Worked All 018; 001 T050): reads package.json and package-lock.json in the current folder.
 * Exit 0 when released (or a folder link in local mode), 1 with one line per problem.
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kitPinProblems } from './kit-pin.js';

export function main(argv: string[], cwd = process.cwd(), log = console.log, err = console.error): number {
  const strict = argv.includes('--strict');
  const n = argv.indexOf('--name');
  const name = n >= 0 ? argv[n + 1] : undefined;
  const read = (f: string) => (existsSync(join(cwd, f)) ? (JSON.parse(readFileSync(join(cwd, f), 'utf8')) as unknown) : null);
  const r = kitPinProblems({ packageJson: read('package.json') ?? {}, packageLock: read('package-lock.json'), ...(name ? { name } : {}), strict });
  const label = name ?? 'radio-kit';
  if (r.state === 'released') log(`✓ ${label} v${r.version} (lock pinned to ${r.sha?.slice(0, 12)})`);
  else if (r.state === 'pending') log(`✓ ${label} is a folder link (not released yet; strict mode refuses this)`);
  else for (const p of r.problems) err(`✗ ${p}`);
  return r.state === 'refused' ? 1 : 0;
}

/** True when this file is the program, also when run through a linked node_modules folder. */
export function isProgram(argv1: string | undefined, moduleUrl: string): boolean {
  if (!argv1) return false;
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return resolve(p);
    }
  };
  return real(argv1) === real(fileURLToPath(moduleUrl));
}

if (isProgram(process.argv[1], import.meta.url)) process.exitCode = main(process.argv.slice(2));
