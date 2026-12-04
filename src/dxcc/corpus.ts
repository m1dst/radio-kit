/**
 * The reference corpus (Worked All 020; 001 FR-025, SC-003; research R9 and decision D11): calls
 * built from a country file, each with the answer the file itself gives. Expectations never come
 * from `lookup`, so a disagreement means the lookup misreads the file.
 * - alias calls: each alias prefix plus a suffix such that no longer alias, and no exact call,
 *   also matches; expected: that alias's entity, continent and zones after its overrides;
 * - exact calls: each `=CALL`, expected to resolve to its own entry;
 * - special cases: hand-verified calls (`corpus-special-cases.ts`) with their reasons.
 */
import { baseCallsign } from '../ham/callsign.js';
import { lookup } from './lookup.js';
import type { Alias, Continent, CountryFile, CountryTable, LookupResult } from './types.js';

/** An entity with the fields the corpus checks; `none:<reason>` or `unknown:<reason>` otherwise. */
export type CorpusExpectation = { primaryPrefix: string; continent?: Continent; cqZone?: number; ituZone?: number } | `none:${string}` | `unknown:${string}`;

export interface CorpusCall {
  call: string;
  kind: 'alias' | 'exact' | 'special' | 'extra';
  /** The alias prefix, the exact call, or the special case's reason. */
  source: string;
  expected: CorpusExpectation | null;
}

export interface SpecialCase {
  call: string;
  /** An entity's primary prefix, or `none:<reason>` / `unknown:<reason>`. */
  expect: string;
  reason: string;
}

export interface Corpus {
  version: string | null;
  calls: CorpusCall[];
  skipped: {
    /** Alias prefixes for which every suffix tried is matched by a longer alias or an exact call. */
    coveredByLonger: string[];
    /** `alias:<prefix>` or `exact:<call>` entries that don't make a valid callsign. */
    notCallsigns: string[];
    /** Special cases whose expected entity isn't in this file. */
    notApplicable: string[];
  };
}

export interface CorpusReport {
  version: string | null;
  counts: Record<CorpusCall['kind'], number>;
  agreed: number;
  disagreements: { call: string; kind: CorpusCall['kind']; source: string; expected: string; actual: string }[];
  extra: { call: string; actual: string }[];
}

export { SPECIAL_CASE_LIST as SPECIAL_CASES } from './corpus-special-cases.js';

/** Tried in order; the first that is a valid call no longer alias or exact call matches wins. */
const SUFFIXES = ['1ZZ', '0ZZ', '9ZZ', 'ZZ', '1QQ', '0QQ', '9QQ', 'QQ', '2XX', 'XX', '7ZZ', '8QQ'];

function expectationOf(file: CountryTable, alias: Alias): CorpusExpectation {
  const e = file.entities[alias.entity]!;
  const o = alias.overrides;
  return { primaryPrefix: e.primaryPrefix, continent: o.continent ?? e.continent, cqZone: o.cqZone ?? e.cqZone, ituZone: o.ituZone ?? e.ituZone };
}

const isCall = (call: string) => baseCallsign(call) === call;

function longerAliasMatches(file: CountryTable, prefix: string, call: string): boolean {
  for (let len = call.length; len > prefix.length; len--) if (file.aliases.has(call.slice(0, len))) return true;
  return false;
}

export function buildCorpus(file: CountryFile | CountryTable, opts: { specialCases?: readonly SpecialCase[]; extraCalls?: readonly string[] } = {}): Corpus {
  const calls: CorpusCall[] = [];
  const skipped: Corpus['skipped'] = { coveredByLonger: [], notCallsigns: [], notApplicable: [] };

  for (const prefix of [...file.aliases.keys()].sort()) {
    const candidates = SUFFIXES.map((s) => prefix + s).filter(isCall);
    if (!candidates.length) {
      skipped.notCallsigns.push(`alias:${prefix}`);
      continue;
    }
    const call = candidates.find((c) => !file.exactCalls.has(c) && !longerAliasMatches(file, prefix, c));
    if (!call) {
      skipped.coveredByLonger.push(prefix);
      continue;
    }
    calls.push({ call, kind: 'alias', source: prefix, expected: expectationOf(file, file.aliases.get(prefix)!) });
  }

  for (const call of [...file.exactCalls.keys()].sort()) {
    if (baseCallsign(call) === null) {
      skipped.notCallsigns.push(`exact:${call}`);
      continue;
    }
    calls.push({ call, kind: 'exact', source: call, expected: expectationOf(file, file.exactCalls.get(call)!) });
  }

  const prefixes = new Set(file.entities.map((e) => e.primaryPrefix));
  for (const s of opts.specialCases ?? []) {
    const named = !/^(none|unknown):/.test(s.expect);
    if (named && !prefixes.has(s.expect)) {
      skipped.notApplicable.push(s.call);
      continue;
    }
    calls.push({ call: s.call, kind: 'special', source: s.reason, expected: named ? { primaryPrefix: s.expect } : (s.expect as CorpusExpectation) });
  }

  for (const call of opts.extraCalls ?? []) calls.push({ call, kind: 'extra', source: 'extra', expected: null });
  return { version: file.version?.id ?? null, calls, skipped };
}

const describe = (r: LookupResult): string =>
  r.kind === 'entity' ? `${r.entity.primaryPrefix} ${r.continent} CQ${r.cqZone} ITU${r.ituZone}` : `${r.kind}:${r.reason}`;
const describeExpected = (e: CorpusExpectation): string =>
  typeof e === 'string'
    ? e
    : [e.primaryPrefix, e.continent, e.cqZone !== undefined ? `CQ${e.cqZone}` : '', e.ituZone !== undefined ? `ITU${e.ituZone}` : ''].filter(Boolean).join(' ');

function agrees(expected: CorpusExpectation, r: LookupResult): boolean {
  if (typeof expected === 'string') return r.kind !== 'entity' && `${r.kind}:${r.reason}` === expected;
  return (
    r.kind === 'entity' &&
    r.entity.primaryPrefix === expected.primaryPrefix &&
    (expected.continent === undefined || r.continent === expected.continent) &&
    (expected.cqZone === undefined || r.cqZone === expected.cqZone) &&
    (expected.ituZone === undefined || r.ituZone === expected.ituZone)
  );
}

export function runCorpus(table: CountryTable, corpus: Corpus): CorpusReport {
  const report: CorpusReport = { version: corpus.version, counts: { alias: 0, exact: 0, special: 0, extra: 0 }, agreed: 0, disagreements: [], extra: [] };
  for (const c of corpus.calls) {
    report.counts[c.kind]++;
    const r = lookup(table, c.call);
    if (c.expected === null) {
      report.extra.push({ call: c.call, actual: describe(r) });
      continue;
    }
    if (agrees(c.expected, r)) report.agreed++;
    else report.disagreements.push({ call: c.call, kind: c.kind, source: c.source, expected: describeExpected(c.expected), actual: describe(r) });
  }
  return report;
}
