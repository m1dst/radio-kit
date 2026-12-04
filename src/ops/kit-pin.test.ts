/**
 * Worked All 018 T006 (FR-005, FR-006; SC-002; 001 T048): the kit-pin check. Synthetic
 * package.json and package-lock.json pairs; the owner is the placeholder `example` (forkability).
 */
import { describe, expect, it } from 'vitest';
import { kitPinProblems } from './kit-pin.js';

const NAME = '@sdarc/radio-kit';
const SHA = 'a'.repeat(40);
const TAG = 'github:example/radio-kit#v0.1.0';

const pkg = (spec: string) => ({ name: 'product', dependencies: { [NAME]: spec } });
const lock = (
  spec: string,
  entry: Record<string, unknown> | null = { version: '0.1.0', resolved: `git+ssh://git@github.com/example/radio-kit.git#${SHA}` },
  extra: Record<string, unknown> = {},
) => ({
  lockfileVersion: 3,
  packages: { '': { dependencies: { [NAME]: spec } }, ...(entry ? { [`node_modules/${NAME}`]: entry } : {}), ...extra },
});
const check = (spec: string, l: unknown = lock(spec), strict = false) => kitPinProblems({ packageJson: pkg(spec), packageLock: l, strict });

describe('kit pin', () => {
  it('passes for a release tag the lock resolves to a full commit', () => {
    const r = check(TAG);
    expect(r).toMatchObject({ state: 'released', version: '0.1.0', sha: SHA, problems: [] });
    expect(kitPinProblems({ packageJson: pkg(TAG), packageLock: lock(TAG), strict: true }).state).toBe('released');
  });

  it('accepts git+https and git+ssh sources too', () => {
    for (const spec of ['git+https://github.com/example/radio-kit.git#v0.2.3', 'git+ssh://git@github.com/example/radio-kit.git#v0.2.3'])
      expect(check(spec, lock(spec, { version: '0.2.3', resolved: `git+https://github.com/example/radio-kit.git#${SHA}` })).state).toBe('released');
  });

  it('a folder link is pending locally and refused in strict mode', () => {
    const local = check('file:../radio-kit', lock('file:../radio-kit', { resolved: '../radio-kit', link: true }));
    expect(local).toMatchObject({ state: 'pending', problems: [] });
    const strict = check('file:../radio-kit', lock('file:../radio-kit', { resolved: '../radio-kit', link: true }), true);
    expect(strict.state).toBe('refused');
    expect(strict.problems.join('\n')).toMatch(/folder link/);
  });

  it.each([
    ['link:../radio-kit', /local path/],
    ['../radio-kit', /local path/],
    ['latest', /isn't a git release tag/],
    ['^0.1.0', /isn't a git release tag/],
    ['github:example/radio-kit#main', /isn't a release tag/],
    [`github:example/radio-kit#${SHA}`, /isn't a release tag/],
    ['github:example/radio-kit#semver:^0.1', /semver range/],
  ])('refuses %s', (spec, problem) => {
    const r = check(spec);
    expect(r.state).toBe('refused');
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toMatch(problem);
  });

  it('refuses a lock whose root spec differs from package.json', () => {
    const r = check(TAG, lock('github:example/radio-kit#v0.0.9'));
    expect(r.problems.join('\n')).toMatch(/lock file records .*v0\.0\.9.*run npm install/);
  });

  it('refuses a missing lock entry, a lock without a full sha, and a lock version that differs', () => {
    expect(check(TAG, lock(TAG, null)).problems.join('\n')).toMatch(/no lock entry/);
    expect(check(TAG, lock(TAG, { version: '0.1.0', resolved: 'git+ssh://git@github.com/example/radio-kit.git#v0.1.0' })).problems.join('\n')).toMatch(
      /full commit/,
    );
    expect(check(TAG, lock(TAG, { version: '0.0.9', resolved: `git+ssh://git@github.com/example/radio-kit.git#${SHA}` })).problems.join('\n')).toMatch(
      /version 0\.0\.9.*v0\.1\.0/,
    );
  });

  it('refuses a second copy of the kit anywhere in the lock', () => {
    const r = check(TAG, lock(TAG, undefined, { [`node_modules/other/node_modules/${NAME}`]: { version: '0.0.9' } }));
    expect(r.state).toBe('refused');
    expect(r.problems.join('\n')).toMatch(/second copy.*node_modules\/other\/node_modules\/@sdarc\/radio-kit/);
  });

  it('refuses no lock file, and a product without the kit', () => {
    expect(check(TAG, null).problems.join('\n')).toMatch(/no package-lock\.json/);
    expect(check('file:../radio-kit', null, true).problems.join('\n')).toMatch(/no package-lock\.json/);
    expect(kitPinProblems({ packageJson: { name: 'x' }, packageLock: null }).problems.join('\n')).toMatch(/isn't a dependency/);
  });
});

describe('check-kit-pin command', () => {
  it('reads the folder, prints one line per problem, and exits 1 only when refused', async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { main } = await import('./check-kit-pin.js');
    const d = mkdtempSync(join(tmpdir(), 'kit-pin-'));
    try {
      writeFileSync(join(d, 'package.json'), JSON.stringify(pkg('file:../radio-kit')));
      const out: string[] = [];
      expect(
        main(
          [],
          d,
          (l) => out.push(l),
          (l) => out.push(l),
        ),
      ).toBe(0);
      expect(
        main(
          ['--strict'],
          d,
          (l) => out.push(l),
          (l) => out.push(l),
        ),
      ).toBe(1);
      expect(out.join('\n')).toMatch(/not released yet[\s\S]*✗ .*folder link[\s\S]*✗ no package-lock\.json/);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('knows when it is the program, also through a link (real paths compared)', async () => {
    const { isProgram } = await import('./check-kit-pin.js');
    const { fileURLToPath, pathToFileURL } = await import('node:url');
    const self = fileURLToPath(new URL('./check-kit-pin.ts', import.meta.url));
    expect(isProgram(self, pathToFileURL(self).href)).toBe(true);
    expect(isProgram(undefined, pathToFileURL(self).href)).toBe(false);
    expect(isProgram(fileURLToPath(import.meta.url), pathToFileURL(self).href)).toBe(false);
  });
});
