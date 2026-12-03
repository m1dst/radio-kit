/** Git helpers for the CI checks (Worked All 009 T008), in a throwaway repository. */
import { afterAll, describe, expect, it } from 'vitest';
import { changedFiles, fileAtRevision, resolveBase, trackedFiles } from './index.js';
import { tempRepo } from './test-git.js';

const repo = tempRepo();
afterAll(() => repo.dispose());

repo.write('a.txt', 'a\n');
repo.write('b.txt', 'b\n');
repo.write('dir/c.txt', 'c\n');
const base = repo.commit('base');
repo.write('a.txt', 'a changed\n');
repo.remove('b.txt');
repo.git('mv', 'dir/c.txt', 'dir/renamed.txt');
repo.write('new.txt', 'new\n');
repo.commit('change');

describe('resolveBase', () => {
  it('returns the full sha of a known commit', () => {
    expect(resolveBase(base.slice(0, 8), repo.dir)).toBe(base);
  });
  it('returns null for no base, the all-zero sha and an unknown commit', () => {
    expect(resolveBase(undefined, repo.dir)).toBeNull();
    expect(resolveBase('0000000000000000000000000000000000000000', repo.dir)).toBeNull();
    expect(resolveBase('1234567890abcdef1234567890abcdef12345678', repo.dir)).toBeNull();
  });
});

describe('changedFiles', () => {
  it('lists added, modified, deleted and renamed paths (renames as delete plus add)', () => {
    const files = changedFiles(base, repo.dir).sort((x, y) => x.path.localeCompare(y.path));
    expect(files).toEqual([
      { status: 'M', path: 'a.txt' },
      { status: 'D', path: 'b.txt' },
      { status: 'D', path: 'dir/c.txt' },
      { status: 'A', path: 'dir/renamed.txt' },
      { status: 'A', path: 'new.txt' },
    ]);
  });
  it('limits to paths', () => {
    expect(changedFiles(base, repo.dir, ['dir']).map((f) => f.path)).toEqual(['dir/c.txt', 'dir/renamed.txt']);
  });
});

describe('trackedFiles and fileAtRevision', () => {
  it('lists tracked files and reads a file at a revision', () => {
    expect(trackedFiles(repo.dir).sort()).toEqual(['a.txt', 'dir/renamed.txt', 'new.txt']);
    expect(fileAtRevision(base, 'b.txt', repo.dir)).toBe('b\n');
    expect(fileAtRevision(base, 'missing.txt', repo.dir)).toBeNull();
  });
});
