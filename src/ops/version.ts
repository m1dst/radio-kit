/**
 * The deployed version and build (Worked All 009 research R1; re-derived from War Machines'
 * `scripts/lib/manifest.ts`). The version is `major.minor` from package.json plus the number of
 * commits as the patch, so every deployed change gets a higher number without anyone bumping it.
 * The build is the short commit plus the build minute (UTC).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

type GitFn = (cwd?: string) => string | null;

const git = (args: string[], cwd?: string): string | null => {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
};

const defaultCount: GitFn = (cwd) => {
  const out = git(['rev-list', '--count', 'HEAD'], cwd);
  return out && /^\d+$/.test(out) ? out : null;
};
const defaultSha: GitFn = (cwd) => git(['rev-parse', 'HEAD'], cwd);

export interface VersionOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  /** An environment variable that overrides the commit count (for example in a source archive build). */
  buildNumberVar?: string;
  /** For tests. */
  gitCount?: GitFn;
}

export function productVersion(packageJsonPath: string, opts: VersionOptions = {}): string {
  const version = (JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version: string }).version;
  const [major = '0', minor = '0'] = version.split('.');
  const env = opts.env ?? process.env;
  const override = opts.buildNumberVar ? env[opts.buildNumberVar] : undefined;
  const n = override && /^\d{1,9}$/.test(override) ? override : (opts.gitCount ?? defaultCount)(opts.cwd);
  return n === null ? version : `${major}.${minor}.${Number(n)}`;
}

export interface BuildIdOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  now?: Date;
  gitSha?: GitFn;
}

export function buildId(opts: BuildIdOptions = {}): string {
  const env = opts.env ?? process.env;
  const sha = env.GITHUB_SHA || (opts.gitSha ?? defaultSha)(opts.cwd);
  const at = (opts.now ?? new Date()).toISOString();
  const minute = at.slice(0, 16).replace(/[-T:]/g, '');
  return `${sha && /^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 7) : 'local'}-${minute}`;
}
