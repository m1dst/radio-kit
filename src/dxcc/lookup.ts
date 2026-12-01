/** Country lookup (contracts/dxcc.md "Lookup algorithm"). Pure and deterministic. */
import { baseCallsign, normalizeCallsign } from '../ham/callsign.js';
import { looksLikeDesignator, OPERATING_SUFFIXES } from './designator.js';
import type { Alias, CountryTable, LookupResult } from './types.js';


function longestPrefix(table: CountryTable, s: string): { key: string; alias: Alias } | null {
  for (let len = s.length; len > 0; len--) {
    const key = s.slice(0, len);
    const alias = table.aliases.get(key);
    if (alias) return { key, alias };
  }
  return null;
}

function result(table: CountryTable, alias: Alias, matchedBy: 'exact' | 'prefix', matched: string): LookupResult {
  const e = table.entities[alias.entity]!;
  const o = alias.overrides;
  return {
    kind: 'entity',
    entity: { name: e.name, primaryPrefix: e.primaryPrefix, dxcc: e.dxcc, waeOnly: e.waeOnly },
    continent: o.continent ?? e.continent,
    cqZone: o.cqZone ?? e.cqZone,
    ituZone: o.ituZone ?? e.ituZone,
    lat: o.lat ?? e.lat,
    lon: o.lon ?? e.lon,
    matchedBy,
    matched,
  };
}

/** Replaces the call-area digit of a base call (the last digit of its leading prefix). */
function withCallArea(base: string, digit: string): string {
  const m = /^([A-Z0-9]*?)(\d)([A-Z]+)$/.exec(base);
  return m ? `${m[1]}${digit}${m[3]}` : base;
}

export function lookup(table: CountryTable, input: string): LookupResult {
  const call = normalizeCallsign(input);
  const base = baseCallsign(call);
  if (base === null) return { kind: 'unknown', reason: 'invalid-callsign' };

  const exactFull = table.exactCalls.get(call);
  if (exactFull) return result(table, exactFull, 'exact', call);

  const segments = call.split('/');
  if (segments.includes('MM')) return { kind: 'none', reason: 'maritime-mobile' };
  if (segments.includes('AM')) return { kind: 'none', reason: 'aeronautical-mobile' };

  let deciding = base;
  let callArea: string | null = null;
  for (const seg of segments) {
    if (seg === base || OPERATING_SUFFIXES.has(seg)) continue;
    if (/^\d$/.test(seg)) {
      callArea = seg;
      continue;
    }
    // The first location designator (F, EA8, VP2E…) decides; free text such as /SUB or /AWARD doesn't.
    if (deciding === base && looksLikeDesignator(seg) && longestPrefix(table, seg)) deciding = seg;
  }

  if (deciding === base) {
    const exactBase = table.exactCalls.get(base);
    if (exactBase) return result(table, exactBase, 'exact', base);
    if (callArea !== null) deciding = withCallArea(base, callArea);
  }
  const hit = longestPrefix(table, deciding);
  return hit ? result(table, hit.alias, 'prefix', hit.key) : { kind: 'unknown', reason: 'no-match' };
}
