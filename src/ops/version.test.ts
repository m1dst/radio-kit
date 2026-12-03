/** Product version and build id (Worked All 009 T020). */
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildId, productVersion } from './index.js';
import { tempRepo } from './test-git.js';

const repo = tempRepo('radio-kit-version-');
afterAll(() => repo.dispose());
repo.write('package.json', '{ "version": "1.4.9" }\n');
repo.commit('one');
repo.commit('two');
repo.commit('three');
const pkg = join(repo.dir, 'package.json');

describe('productVersion', () => {
  it('is major.minor from package.json plus the commit count', () => {
    expect(productVersion(pkg, { cwd: repo.dir, env: {} })).toBe('1.4.3');
  });
  it('takes the build number from the environment variable when set', () => {
    expect(productVersion(pkg, { cwd: repo.dir, env: { WA_BUILD_NUMBER: '120' }, buildNumberVar: 'WA_BUILD_NUMBER' })).toBe('1.4.120');
    expect(productVersion(pkg, { cwd: repo.dir, env: { WA_BUILD_NUMBER: 'x' }, buildNumberVar: 'WA_BUILD_NUMBER' })).toBe('1.4.3');
  });
  it("is the package's version without git", () => {
    const dir = join(repo.dir, '..');
    const lone = join(dir, `rk-version-lone-${process.pid}.json`);
    writeFileSync(lone, '{ "version": "2.0.0-dev" }');
    try {
      expect(productVersion(lone, { cwd: dir, env: {}, gitCount: () => null })).toBe('2.0.0-dev');
    } finally {
      rmSync(lone, { force: true });
    }
  });
});

describe('buildId', () => {
  it('is the short commit plus the build minute', () => {
    const sha = repo.git('rev-parse', '--short=7', 'HEAD').trim();
    expect(buildId({ cwd: repo.dir, env: {}, now: new Date(Date.UTC(2026, 11, 3, 8, 12, 45)) })).toBe(`${sha}-202612030812`);
  });
  it('uses a given sha (CI) and falls back to "local" without git', () => {
    expect(buildId({ env: { GITHUB_SHA: 'abcdef1234567890' }, now: new Date(Date.UTC(2026, 0, 1)) })).toBe('abcdef1-202601010000');
    expect(buildId({ cwd: join(repo.dir, '..'), env: {}, now: new Date(Date.UTC(2026, 0, 1)), gitSha: () => null })).toBe('local-202601010000');
  });
});
