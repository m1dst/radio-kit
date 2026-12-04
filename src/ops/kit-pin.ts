/**
 * The kit-pin check (Worked All 018 R4; 001 contracts/releases.md, T048/T050): a product depends on
 * an exact release tag of the kit, and its lock file pins that tag to a full commit. A folder link
 * is "pending" until the first release: allowed in local mode, refused in strict mode (hosted CI
 * after the tag). Offline, and it names no owner, so forks work unchanged.
 */

export interface KitPinInput {
  packageJson: unknown;
  /** The parsed package-lock.json, or null when there is none. */
  packageLock: unknown;
  /** The kit's package name (default `@sdarc/radio-kit`). */
  name?: string;
  strict?: boolean;
}

export interface KitPinResult {
  state: 'released' | 'pending' | 'refused';
  version?: string;
  sha?: string;
  problems: string[];
}

type Deps = Record<string, string>;
interface Pkg {
  dependencies?: Deps;
  devDependencies?: Deps;
}
interface LockEntry {
  version?: string;
  resolved?: string;
  dependencies?: Deps;
  devDependencies?: Deps;
}
interface Lock {
  packages?: Record<string, LockEntry>;
}

const TAG = /^v(\d+\.\d+\.\d+)$/;
const GIT_SOURCE = /^(?:github:[\w.-]+\/[\w.-]+|git\+(?:https|ssh):\/\/\S+)$/;
const specOf = (p: Pkg | LockEntry | undefined, name: string) => p?.dependencies?.[name] ?? p?.devDependencies?.[name];

export function kitPinProblems(o: KitPinInput): KitPinResult {
  const name = o.name ?? '@sdarc/radio-kit';
  const spec = specOf(o.packageJson as Pkg, name);
  const refused = (...problems: string[]): KitPinResult => ({ state: 'refused', problems });
  if (!spec) return refused(`${name} isn't a dependency in package.json`);

  const lock = (o.packageLock ?? null) as Lock | null;
  if (spec.startsWith('file:')) {
    if (!o.strict) return { state: 'pending', problems: [] };
    return refused(`${name} is a folder link (${spec}); strict mode needs a release tag (#vX.Y.Z)`, ...(lock ? [] : ['no package-lock.json']));
  }
  if (spec.startsWith('link:') || /^[./~]/.test(spec)) return refused(`${name} is a local path (${spec}); use a release tag (#vX.Y.Z)`);
  const hash = spec.lastIndexOf('#');
  if (hash < 0 || !GIT_SOURCE.test(spec.slice(0, hash))) return refused(`${name} "${spec}" isn't a git release tag (expected <git source>#vX.Y.Z)`);
  const ref = spec.slice(hash + 1);
  if (ref.startsWith('semver:')) return refused(`${name} "${spec}" is a semver range; use an exact release tag (#vX.Y.Z)`);
  const tag = TAG.exec(ref);
  if (!tag) return refused(`${name} ref "${ref}" isn't a release tag vX.Y.Z (a branch moves; a commit hides the version)`);
  const version = tag[1]!;

  if (!lock) return refused('no package-lock.json: run npm install and commit it');
  const problems: string[] = [];
  const packages = lock.packages ?? {};
  const lockSpec = specOf(packages[''], name);
  if (lockSpec !== spec) problems.push(`the lock file records ${name} as "${lockSpec ?? '(nothing)'}", not "${spec}": run npm install`);
  const key = `node_modules/${name}`;
  const entry = packages[key];
  let sha: string | undefined;
  if (!entry) problems.push(`no lock entry for ${key}: run npm install`);
  else {
    sha = /#([0-9a-f]{40})$/.exec(entry.resolved ?? '')?.[1];
    if (!sha) problems.push(`the lock entry for ${key} isn't pinned to a full commit sha (resolved: ${entry.resolved ?? 'none'})`);
    if (entry.version !== version) problems.push(`the lock has ${name} version ${entry.version ?? '(none)'}, but the tag is v${version}`);
  }
  for (const k of Object.keys(packages)) if (k !== key && k.endsWith(`/${key}`)) problems.push(`a second copy of ${name} at ${k}`);
  return problems.length ? { state: 'refused', problems } : { state: 'released', version, ...(sha ? { sha } : {}), problems };
}
