/**
 * Git helpers for CI checks that compare a branch with its base (Worked All 009; re-derived from
 * War Machines' `scripts/lib/git.ts`). `git` is run directly, never through a shell.
 */
import { execFileSync } from 'node:child_process';

export interface ChangedFile {
  /** git name-status letter: A, M, D or T (renames are reported as D plus A). */
  status: string;
  path: string;
}

function git(args: string[], cwd?: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

/**
 * The full sha of `base` if it names a commit in this clone; null when no base is given, it is the
 * all-zero sha GitHub sends for a new branch, or it isn't present (a shallow clone).
 */
export function resolveBase(base: string | undefined, cwd?: string): string | null {
  if (!base || /^0+$/.test(base)) return null;
  try {
    return git(['rev-parse', '--verify', '--quiet', `${base}^{commit}`], cwd).trim() || null;
  } catch {
    return null;
  }
}

/** Files changed between the merge base of `base` and HEAD, optionally under `paths`. */
export function changedFiles(base: string, cwd?: string, paths: string[] = []): ChangedFile[] {
  const out = git(['diff', '--name-status', '-z', '--no-renames', `${base}...HEAD`, '--', ...paths], cwd);
  const parts = out.split('\0').filter(Boolean);
  const files: ChangedFile[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) files.push({ status: parts[i]![0]!, path: parts[i + 1]! });
  return files;
}

/** Every tracked file, with forward slashes. */
export function trackedFiles(cwd?: string): string[] {
  return git(['ls-files', '-z'], cwd).split('\0').filter(Boolean);
}

/** A file's text at a revision, or null if it doesn't exist there. */
export function fileAtRevision(revision: string, path: string, cwd?: string): string | null {
  try {
    return git(['show', `${revision}:${path}`], cwd);
  } catch {
    return null;
  }
}
