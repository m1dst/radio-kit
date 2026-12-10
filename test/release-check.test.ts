/**
 * Worked All 013 T021 (FR-007): the release check. It reads only: version, changelog, a clean tree,
 * no existing tag, then typecheck and tests. It runs no git push or tag; it prints the owner's steps.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { releaseCheck } from '../scripts/release-check.js';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });

/** A temporary repository prepared for a release; `over` changes it before the commit. */
function repo(version = '0.1.0', changelog = `# Changelog\n\n## Unreleased\n\n## ${version} — 2026-12-04\n\n- First release.\n`): string {
  const d = mkdtempSync(join(tmpdir(), 'kit-release-'));
  dirs.push(d);
  git(d, 'init', '-q', '-b', 'main');
  git(d, 'config', 'user.email', 'release@example.invalid');
  git(d, 'config', 'user.name', 'Release Test');
  git(d, 'config', 'commit.gpgsign', 'false');
  git(d, 'config', 'tag.gpgsign', 'false');
  writeFileSync(join(d, 'package.json'), JSON.stringify({ name: '@sdarc/radio-kit', version }, null, 2));
  writeFileSync(join(d, 'CHANGELOG.md'), changelog);
  git(d, 'add', '.');
  git(d, 'commit', '-q', '-m', 'prepare');
  return d;
}

const ran: string[][] = [];
const passing = (cmd: string, args: string[]) => {
  ran.push([cmd, ...args]);
  return 0;
};

describe('release check', () => {
  it('a prepared release passes and lists the four owner steps; runs typecheck and tests, and nothing outward', () => {
    ran.length = 0;
    const r = releaseCheck(repo(), { runTests: true, run: passing });
    expect(r.ok).toBe(true);
    const out = r.lines.join('\n');
    expect(out).toContain('✓ version 0.1.0');
    expect(out).toContain('✓ CHANGELOG.md has "## 0.1.0 — 2026-12-04"');
    expect(out).toContain('✓ working tree clean');
    expect(out).toContain('✓ tag v0.1.0 not yet created');
    expect(out).toContain('✓ lint passes');
    expect(out).toContain('✓ format check passes');
    expect(out).toContain('✓ typecheck and tests pass');
    for (const step of ['git push origin main', 'git tag -a v0.1.0 -m "radio-kit 0.1.0"', 'git push origin v0.1.0', 'npm run kit:switch -- --tag v0.1.0'])
      expect(out).toContain(step);
    expect(ran).toEqual([
      ['npm', 'run', 'lint'],
      ['npm', 'run', 'format:check'],
      ['npm', 'run', 'typecheck'],
      ['npm', 'test'],
    ]);
  });

  // Worked All 018 (FR-003): lint and the format check are release steps, named when they fail.
  it('a lint problem fails, names the step and runs nothing after it', () => {
    ran.length = 0;
    const r = releaseCheck(repo(), { runTests: true, run: (cmd, args) => (ran.push([cmd, ...args]), args[1] === 'lint' ? 1 : 0) });
    expect(r.ok).toBe(false);
    expect(r.lines.join('\n')).toMatch(/✗ npm run lint failed \(lint\)/);
    expect(ran).toEqual([['npm', 'run', 'lint']]);
    expect(r.lines.join('\n')).not.toContain('git push');
  });

  it('a formatting difference fails and names the step', () => {
    const r = releaseCheck(repo(), { runTests: true, run: (_cmd, args) => (args[1] === 'format:check' ? 1 : 0) });
    expect(r.ok).toBe(false);
    expect(r.lines.join('\n')).toMatch(/✗ npm run format:check failed \(format check\)/);
  });

  it('a pre-release version fails', () => {
    const r = releaseCheck(repo('0.1.0-dev'), { runTests: false });
    expect(r.ok).toBe(false);
    expect(r.lines.join('\n')).toMatch(/✗ version 0\.1\.0-dev is a pre-release/);
    expect(r.lines.join('\n')).not.toContain('git push');
  });

  it('a missing changelog heading fails', () => {
    const r = releaseCheck(repo('0.1.0', '# Changelog\n\n## Unreleased\n\n- Work.\n'), { runTests: false });
    expect(r.ok).toBe(false);
    expect(r.lines.join('\n')).toMatch(/✗ CHANGELOG\.md has no "## 0\.1\.0 — YYYY-MM-DD" heading/);
  });

  it('a dirty working tree fails', () => {
    const d = repo();
    writeFileSync(join(d, 'stray.txt'), 'x');
    const r = releaseCheck(d, { runTests: false });
    expect(r.ok).toBe(false);
    expect(r.lines.join('\n')).toMatch(/✗ working tree has uncommitted changes/);
  });

  it('an existing tag fails ("already tagged")', () => {
    const d = repo();
    git(d, 'tag', 'v0.1.0');
    const r = releaseCheck(d, { runTests: false });
    expect(r.ok).toBe(false);
    expect(r.lines.join('\n')).toMatch(/✗ tag v0\.1\.0 already exists \(already tagged\)/);
  });

  it('failing tests fail', () => {
    const r = releaseCheck(repo(), { runTests: true, run: (cmd, args) => (args[0] === 'test' ? 1 : 0) });
    expect(r.ok).toBe(false);
    expect(r.lines.join('\n')).toMatch(/✗ npm test failed/);
  });

  it('--skip-tests skips typecheck and tests, not lint or the format check', () => {
    ran.length = 0;
    const r = releaseCheck(repo(), { runTests: false, run: passing });
    expect(r.ok).toBe(true);
    expect(ran).toEqual([
      ['npm', 'run', 'lint'],
      ['npm', 'run', 'format:check'],
    ]);
    expect(r.lines.join('\n')).toContain('typecheck and tests skipped (--skip-tests)');
  });
});
