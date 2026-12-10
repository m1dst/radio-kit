/**
 * `npm run release:check [-- --skip-tests]` (Worked All 013 FR-007): is this checkout ready to be
 * tagged as a release? It reads only:
 * - the version (strict semver, no pre-release);
 * - a changelog heading for it;
 * - a clean working tree;
 * - no existing tag for it;
 * - lint and the format check (Worked All 018; `--skip-tests` doesn't skip them);
 * - typecheck and tests.
 *
 * It never pushes or tags. When everything passes it prints the owner's remaining steps.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ReleaseCheckResult {
  ok: boolean;
  lines: string[];
}

export type Runner = (cmd: string, args: string[], cwd: string) => number;

const SEMVER = /^\d+\.\d+\.\d+$/;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** npm through its JavaScript entry and Node itself: no `.cmd` shim, no shell (works on Windows too). */
const npmRun: Runner = (_cmd, args, cwd) => {
  const cli = [process.env.npm_execpath, join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((p): p is string =>
    Boolean(p && p.endsWith('.js') && existsSync(p)),
  );
  if (!cli) {
    console.log("✗ can't find npm's npm-cli.js; run this through npm run release:check");
    return 1;
  }
  return spawnSync(process.execPath, [cli, ...args], { cwd, stdio: 'inherit' }).status ?? 1;
};

export function releaseCheck(root: string, opts: { runTests: boolean; run?: Runner }): ReleaseCheckResult {
  const lines: string[] = [];
  let ok = true;
  const fail = (line: string) => {
    ok = false;
    lines.push(`✗ ${line}`);
  };
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  const version = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: string }).version ?? '';
  if (SEMVER.test(version)) lines.push(`✓ version ${version}`);
  else fail(/^\d+\.\d+\.\d+-/.test(version) ? `version ${version} is a pre-release; set the release version first` : `version "${version}" isn't X.Y.Z`);

  const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const heading = new RegExp(`^## ${escape(version)} — (\\d{4}-\\d{2}-\\d{2})$`, 'm').exec(changelog);
  if (heading) lines.push(`✓ CHANGELOG.md has "## ${version} — ${heading[1]}"`);
  else fail(`CHANGELOG.md has no "## ${version} — YYYY-MM-DD" heading`);

  if (git('status', '--porcelain').trim()) fail('working tree has uncommitted changes; commit or stash them');
  else lines.push('✓ working tree clean');

  const tag = `v${version}`;
  if (git('tag', '--list', tag).trim()) fail(`tag ${tag} already exists (already tagged)`);
  else lines.push(`✓ tag ${tag} not yet created`);

  // Worked All 018 (FR-003): lint and the format check, which `--skip-tests` doesn't skip.
  const run = opts.run ?? npmRun;
  for (const [name, args] of [
    ['lint', ['run', 'lint']],
    ['format check', ['run', 'format:check']],
  ] as const) {
    if (!ok) break;
    if (run('npm', [...args], root) !== 0) fail(`npm ${args.join(' ')} failed (${name})`);
    else lines.push(`✓ ${name} passes`);
  }

  if (!opts.runTests) lines.push('– typecheck and tests skipped (--skip-tests)');
  else if (ok) {
    if (run('npm', ['run', 'typecheck'], root) !== 0) fail('npm run typecheck failed');
    else if (run('npm', ['test'], root) !== 0) fail('npm test failed');
    else lines.push('✓ typecheck and tests pass');
  }

  if (ok)
    lines.push(
      '',
      'Ready. The owner’s steps (each needs owner approval):',
      '  git push origin main',
      `  git tag -a ${tag} -m "radio-kit ${version}"`,
      `  git push origin ${tag}`,
      `  then adopt it: in Worked All, npm run kit:switch -- --tag ${tag} (its docs/CI.md); in War Machines, update the tag in package.json and run npm install`,
    );
  else lines.push('', 'Not ready to release.');
  return { ok, lines };
}

function main(argv: string[]): number {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const r = releaseCheck(root, { runTests: !argv.includes('--skip-tests') });
  for (const l of r.lines) console.log(l);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
