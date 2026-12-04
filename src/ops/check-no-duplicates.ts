/**
 * `tsx node_modules/@sdarc/radio-kit/src/ops/check-no-duplicates.ts [--allowed <file.json>]`
 * (Worked All 018; 001 T085): scans the product's tracked files in the current folder for copies of
 * the kit's code. `--allowed` names a JSON list of `{ path, name?, reason }`. Exit 1 on any copy.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { trackedFiles } from './git.js';
import { duplicateProblems, type AllowedCopy } from './no-duplicates.js';
import { isProgram } from './program.js';

/** The kit's own folder (this file is `<kit>/src/ops/check-no-duplicates.ts`). */
export const KIT_ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function main(argv: string[], cwd = process.cwd(), log = console.log, err = console.error, kitRoot = KIT_ROOT, files?: string[]): number {
  const a = argv.indexOf('--allowed');
  const allowedFile = a >= 0 ? argv[a + 1] : undefined;
  if (allowedFile && !existsSync(join(cwd, allowedFile))) {
    err(`✗ ${allowedFile} not found`);
    return 1;
  }
  const allowed = allowedFile ? (JSON.parse(readFileSync(join(cwd, allowedFile), 'utf8')) as AllowedCopy[]) : [];
  const productFiles = files ?? trackedFiles(cwd);
  const found = duplicateProblems({ kitRoot, productRoot: cwd, productFiles, allowed });
  for (const f of found) err(`✗ ${f.productPath}${f.name ? `#${f.name}` : ''} duplicates radio-kit ${f.kitPath}${f.name ? `#${f.name}` : ''}`);
  if (found.length) {
    err('  Use the kit’s export instead, or list an adapter with a reason (constitution VI).');
    return 1;
  }
  log(`✓ no copies of radio-kit code (${productFiles.length} tracked files; ${allowed.length} allowed adapter(s))`);
  return 0;
}

if (isProgram(process.argv[1], import.meta.url)) process.exitCode = main(process.argv.slice(2));
