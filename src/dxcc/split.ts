/**
 * Splitting a country file for bounded processing (Worked All 003 T033): entities are independent,
 * so a file can be parsed in parts cut at entity boundaries, each part compiled, and the compiled
 * parts merged. The result equals compiling the whole file.
 */
import type { CompiledCountryTable } from './types.js';

/** Cuts the text into up to `parts` pieces of similar size, each starting at an entity header line. */
export function splitCountryFile(text: string, parts: number): string[] {
  // Entity boundaries: just after a line ending in ';', before the next line that isn't blank or a comment.
  const bounds: number[] = [];
  for (const m of text.matchAll(/;[ \t]*\r?\n(?:[ \t]*#[^\n]*\n|[ \t]*\r?\n)*(?=[^\s#])/g)) bounds.push(m.index + m[0].length);
  const cuts: number[] = [];
  for (let k = 1; k < parts; k++) {
    const target = (text.length * k) / parts;
    let best: number | undefined;
    for (const b of bounds) if (b > (cuts.at(-1) ?? 0) && (best === undefined || Math.abs(b - target) < Math.abs(best - target))) best = b;
    if (best !== undefined) cuts.push(best);
  }
  const out: string[] = [];
  let start = 0;
  for (const c of cuts) {
    out.push(text.slice(start, c));
    start = c;
  }
  out.push(text.slice(start));
  return out.filter((p) => p !== '');
}

/**
 * Merges compiled parts in file order: entity indexes are offset, and the first occurrence of a
 * prefix or exact call wins, as in a whole-file parse. Lookups give the same results as compiling
 * the whole file; only the key order of the records differs (still deterministic).
 *
 * For speed the first part's records are reused and extended in place: pass parts you own
 * (e.g. freshly JSON-parsed), not tables still in use elsewhere.
 */
export function mergeCompiledTables(parts: readonly CompiledCountryTable[]): CompiledCountryTable {
  const first = parts[0];
  if (!first) throw new Error('mergeCompiledTables needs at least one part');
  const entities = [...first.entities];
  const { prefixes, exact } = first;
  let version = first.version;
  const has = Object.prototype.hasOwnProperty;
  for (const p of parts.slice(1)) {
    const offset = entities.length;
    for (const e of p.entities) entities.push(e);
    version ??= p.version;
    for (const [rec, into] of [
      [p.prefixes, prefixes],
      [p.exact, exact],
    ] as const) {
      for (const k in rec) {
        if (!has.call(rec, k) || has.call(into, k)) continue;
        const v = rec[k]!;
        into[k] = v.length === 1 ? [v[0] + offset] : [v[0] + offset, v[1]];
      }
    }
  }
  return { format: first.format, version, entities, prefixes, exact };
}
