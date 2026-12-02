/**
 * Change summary between two country-file versions (contracts/dxcc.md; 001 T042). Pure.
 *
 * Entities are matched by primary prefix, never by index (removing one entity shifts the index
 * of every later one). A prefix or exact call is "affected" when the entity, continent, CQ zone
 * or ITU zone that it resolves to differs between the versions. For prefixes that resolution is
 * the longest-prefix match of the prefix itself in each table, so a new longer prefix (R9X) that
 * captures calls previously decided by a shorter one (R9) is affected; every call whose lookup
 * changes therefore starts with an affected prefix or is an affected exact call.
 */
import type { Alias, AliasOverrides, CompiledCountryTable, Continent, CountryTable, Entity } from './types.js';

export interface EntityChange {
  primaryPrefix: string;
  name: string;
  changes: Partial<{
    name: { from: string; to: string };
    cqZone: { from: number; to: number };
    ituZone: { from: number; to: number };
    continent: { from: Continent; to: Continent };
    waeOnly: { from: boolean; to: boolean };
    dxcc: { from: number | null; to: number | null };
  }>;
}

export interface ContinentMove {
  match: string;
  kind: 'prefix' | 'exact';
  fromContinent: Continent | null;
  toContinent: Continent | null;
  fromEntity: string | null;
  toEntity: string | null;
}

export interface CountryFileDiff {
  /** Version dates (YYYY-MM-DD), null when a file has no marker. */
  from: string | null;
  to: string | null;
  entitiesAdded: { primaryPrefix: string; name: string }[];
  entitiesRemoved: { primaryPrefix: string; name: string }[];
  entitiesChanged: EntityChange[];
  prefixesAdded: string[];
  prefixesRemoved: string[];
  /** Present in both, pointing at a different entity or with different overrides. */
  prefixesChanged: string[];
  exactAdded: string[];
  exactRemoved: string[];
  exactChanged: string[];
  continentMoves: ContinentMove[];
  /** Prefixes whose resolved entity, continent or zones changed (sorted). */
  affectedPrefixes: string[];
  /** Exact calls whose resolved entity, continent or zones changed (sorted). */
  affectedExact: string[];
}

interface Resolution {
  entity: string;
  continent: Continent;
  cqZone: number;
  ituZone: number;
}

type Packed = [number] | [number, AliasOverrides];

/**
 * Read access to either a parsed table (Maps) or a compiled one (plain records straight from
 * JSON.parse). Diffing the compiled form directly skips building Maps, which is most of the cost
 * of loading a table (a Worker step runs this within 10 ms of CPU).
 */
interface View {
  version: CountryTable['version'];
  entities: Entity[];
  alias(key: string): Packed | undefined;
  exact(key: string): Packed | undefined;
  aliasKeys(): Iterable<string>;
  exactKeys(): Iterable<string>;
}

function viewOf(t: CountryTable | CompiledCountryTable): View {
  if ('format' in t) {
    const has = Object.prototype.hasOwnProperty;
    return {
      version: t.version,
      entities: t.entities,
      alias: (k) => (has.call(t.prefixes, k) ? t.prefixes[k] : undefined),
      exact: (k) => (has.call(t.exact, k) ? t.exact[k] : undefined),
      aliasKeys: () => Object.keys(t.prefixes),
      exactKeys: () => Object.keys(t.exact),
    };
  }
  const pack = (a: Alias | undefined): Packed | undefined => (a ? [a.entity, a.overrides] : undefined);
  return {
    version: t.version,
    entities: t.entities,
    alias: (k) => pack(t.aliases.get(k)),
    exact: (k) => pack(t.exactCalls.get(k)),
    aliasKeys: () => t.aliases.keys(),
    exactKeys: () => t.exactCalls.keys(),
  };
}

// Default sort() compares UTF-16 code units, the same order as `<`, and is much faster than a JS comparator.
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function resolve(t: View, p: Packed): Resolution {
  const e = t.entities[p[0]]!;
  const o = p[1];
  return { entity: e.primaryPrefix, continent: o?.continent ?? e.continent, cqZone: o?.cqZone ?? e.cqZone, ituZone: o?.ituZone ?? e.ituZone };
}

function longestPrefix(t: View, s: string): Packed | undefined {
  for (let len = s.length; len > 0; len--) {
    const a = t.alias(len === s.length ? s : s.slice(0, len));
    if (a) return a;
  }
  return undefined;
}

function resolvePrefix(t: View, key: string): Resolution | null {
  const a = longestPrefix(t, key);
  return a ? resolve(t, a) : null;
}

function resolveExact(t: View, call: string): Resolution | null {
  const a = t.exact(call) ?? longestPrefix(t, call);
  return a ? resolve(t, a) : null;
}

const sameRes = (a: Resolution | null, b: Resolution | null) =>
  a === b || (a !== null && b !== null && a.entity === b.entity && a.continent === b.continent && a.cqZone === b.cqZone && a.ituZone === b.ituZone);

const OVERRIDE_KEYS = ['cqZone', 'ituZone', 'continent', 'lat', 'lon', 'utcOffset'] as const;

function sameAlias(ta: View, a: Packed, tb: View, b: Packed): boolean {
  if (ta.entities[a[0]]!.primaryPrefix !== tb.entities[b[0]]!.primaryPrefix) return false;
  const oa = a[1] ?? {};
  const ob = b[1] ?? {};
  for (const k of OVERRIDE_KEYS) if (oa[k] !== ob[k]) return false;
  return true;
}

function compareKeys(ta: View, tb: View, kind: 'alias' | 'exact') {
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  const getA = kind === 'alias' ? ta.alias : ta.exact;
  const getB = kind === 'alias' ? tb.alias : tb.exact;
  for (const k of kind === 'alias' ? ta.aliasKeys() : ta.exactKeys()) {
    const w = getB(k);
    if (!w) removed.push(k);
    else if (!sameAlias(ta, getA(k)!, tb, w)) changed.push(k);
  }
  for (const k of kind === 'alias' ? tb.aliasKeys() : tb.exactKeys()) if (!getA(k)) added.push(k);
  return { added: added.sort(), removed: removed.sort(), changed: changed.sort() };
}

function entityChanges(a: Entity, b: Entity): EntityChange['changes'] {
  const c: EntityChange['changes'] = {};
  if (a.name !== b.name) c.name = { from: a.name, to: b.name };
  if (a.cqZone !== b.cqZone) c.cqZone = { from: a.cqZone, to: b.cqZone };
  if (a.ituZone !== b.ituZone) c.ituZone = { from: a.ituZone, to: b.ituZone };
  if (a.continent !== b.continent) c.continent = { from: a.continent, to: b.continent };
  if (a.waeOnly !== b.waeOnly) c.waeOnly = { from: a.waeOnly, to: b.waeOnly };
  if (a.dxcc !== b.dxcc) c.dxcc = { from: a.dxcc, to: b.dxcc };
  return c;
}

export type DiffSection = 'entities' | 'prefixes' | 'exact';

/**
 * Accepts parsed or compiled tables (in any combination). `sections` limits the work to part of
 * the diff (the other fields come back empty), so a caller with a CPU budget can compute it in
 * steps and combine the parts with `mergeDiffs`.
 */
export function diffCountryFiles(
  ta: CountryTable | CompiledCountryTable,
  tb: CountryTable | CompiledCountryTable,
  opts: { sections?: readonly DiffSection[] } = {},
): CountryFileDiff {
  const want = new Set<DiffSection>(opts.sections ?? ['entities', 'prefixes', 'exact']);
  const a = viewOf(ta);
  const b = viewOf(tb);
  const ea = new Map(a.entities.map((e) => [e.primaryPrefix, e]));
  const eb = new Map(b.entities.map((e) => [e.primaryPrefix, e]));
  const byPrefix = (x: { primaryPrefix: string }, y: { primaryPrefix: string }) => cmp(x.primaryPrefix, y.primaryPrefix);

  const entitiesAdded = !want.has('entities')
    ? []
    : [...eb.values()]
        .filter((e) => !ea.has(e.primaryPrefix))
        .map(({ primaryPrefix, name }) => ({ primaryPrefix, name }))
        .sort(byPrefix);
  const entitiesRemoved = !want.has('entities')
    ? []
    : [...ea.values()]
        .filter((e) => !eb.has(e.primaryPrefix))
        .map(({ primaryPrefix, name }) => ({ primaryPrefix, name }))
        .sort(byPrefix);
  const entitiesChanged: EntityChange[] = [];
  for (const [p, x] of want.has('entities') ? ea : []) {
    const y = eb.get(p);
    if (!y) continue;
    const changes = entityChanges(x, y);
    if (Object.keys(changes).length > 0) entitiesChanged.push({ primaryPrefix: p, name: y.name, changes });
  }
  entitiesChanged.sort(byPrefix);

  const none = { added: [], removed: [], changed: [] };
  const prefixes = want.has('prefixes') ? compareKeys(a, b, 'alias') : none;
  const exact = want.has('exact') ? compareKeys(a, b, 'exact') : none;

  const continentMoves: ContinentMove[] = [];
  const affectedPrefixes: string[] = [];
  const affectedExact: string[] = [];
  const check = (key: string, kind: 'prefix' | 'exact') => {
    const ra = kind === 'prefix' ? resolvePrefix(a, key) : resolveExact(a, key);
    const rb = kind === 'prefix' ? resolvePrefix(b, key) : resolveExact(b, key);
    if (sameRes(ra, rb)) return;
    (kind === 'prefix' ? affectedPrefixes : affectedExact).push(key);
    if (ra?.continent !== rb?.continent) {
      continentMoves.push({
        match: key,
        kind,
        fromContinent: ra?.continent ?? null,
        toContinent: rb?.continent ?? null,
        fromEntity: ra?.entity ?? null,
        toEntity: rb?.entity ?? null,
      });
    }
  };
  // Every key of either table, once (no union set or sort of thousands of keys: only the results are sorted).
  if (want.has('prefixes')) {
    for (const k of a.aliasKeys()) check(k, 'prefix');
    for (const k of prefixes.added) check(k, 'prefix');
  }
  if (want.has('exact')) {
    for (const k of a.exactKeys()) check(k, 'exact');
    for (const k of exact.added) check(k, 'exact');
  }
  affectedPrefixes.sort();
  affectedExact.sort();
  // Prefix moves first, then exact calls; both alphabetical.
  continentMoves.sort((x, y) => (x.kind === y.kind ? cmp(x.match, y.match) : x.kind === 'prefix' ? -1 : 1));

  return {
    from: a.version?.date ?? null,
    to: b.version?.date ?? null,
    entitiesAdded,
    entitiesRemoved,
    entitiesChanged,
    prefixesAdded: prefixes.added,
    prefixesRemoved: prefixes.removed,
    prefixesChanged: prefixes.changed,
    exactAdded: exact.added,
    exactRemoved: exact.removed,
    exactChanged: exact.changed,
    continentMoves,
    affectedPrefixes,
    affectedExact,
  };
}

/** Combines diffs of different sections of the same two versions (see `sections`). */
export function mergeDiffs(parts: readonly CountryFileDiff[]): CountryFileDiff {
  const first = parts[0];
  if (!first) throw new Error('mergeDiffs needs at least one part');
  const cat = <K extends keyof CountryFileDiff>(k: K) => parts.flatMap((p) => p[k] as unknown[]) as CountryFileDiff[K];
  const sortStr = (xs: string[]) => [...xs].sort();
  const byPrefix = (x: { primaryPrefix: string }, y: { primaryPrefix: string }) => cmp(x.primaryPrefix, y.primaryPrefix);
  return {
    from: first.from,
    to: first.to,
    entitiesAdded: [...cat('entitiesAdded')].sort(byPrefix),
    entitiesRemoved: [...cat('entitiesRemoved')].sort(byPrefix),
    entitiesChanged: [...cat('entitiesChanged')].sort(byPrefix),
    prefixesAdded: sortStr(cat('prefixesAdded')),
    prefixesRemoved: sortStr(cat('prefixesRemoved')),
    prefixesChanged: sortStr(cat('prefixesChanged')),
    exactAdded: sortStr(cat('exactAdded')),
    exactRemoved: sortStr(cat('exactRemoved')),
    exactChanged: sortStr(cat('exactChanged')),
    continentMoves: [...cat('continentMoves')].sort((x, y) => (x.kind === y.kind ? cmp(x.match, y.match) : x.kind === 'prefix' ? -1 : 1)),
    affectedPrefixes: sortStr(cat('affectedPrefixes')),
    affectedExact: sortStr(cat('affectedExact')),
  };
}
