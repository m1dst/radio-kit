/**
 * Compact serialisable country table for the Worker (research R7): parse once at update time,
 * store the JSON, load it with JSON.parse once per isolate. Deterministic: sorted keys.
 */
import type { Alias, AliasOverrides, CompiledCountryTable, CountryTable } from './types.js';

const FORMAT = 'radio-kit/cty-compiled@1';

function pack(map: ReadonlyMap<string, Alias>): CompiledCountryTable['prefixes'] {
  const out: CompiledCountryTable['prefixes'] = {};
  for (const key of [...map.keys()].sort()) {
    const a = map.get(key)!;
    const o = sortedOverrides(a.overrides);
    out[key] = o ? [a.entity, o] : [a.entity];
  }
  return out;
}

function sortedOverrides(o: AliasOverrides): AliasOverrides | null {
  const keys = Object.keys(o).sort() as Array<keyof AliasOverrides>;
  if (keys.length === 0) return null;
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = o[k];
  return out as AliasOverrides;
}

const NO_OVERRIDES: AliasOverrides = Object.freeze({});

/**
 * A read-only map over the compiled record, without copying it (Worked All 020): building a Map of
 * every prefix took as long as parsing the JSON. Entries are made on demand by `get`; results are
 * identical (proven by the reference corpus).
 */
class PackedAliases implements ReadonlyMap<string, Alias> {
  #size: number | undefined;
  constructor(private readonly rec: CompiledCountryTable['prefixes']) {}
  get size(): number {
    return (this.#size ??= Object.keys(this.rec).length);
  }
  has(key: string): boolean {
    return Object.hasOwn(this.rec, key);
  }
  get(key: string): Alias | undefined {
    const v = Object.hasOwn(this.rec, key) ? this.rec[key] : undefined;
    return v && { entity: v[0], overrides: v[1] ?? NO_OVERRIDES };
  }
  *entries(): MapIterator<[string, Alias]> {
    for (const key of Object.keys(this.rec)) yield [key, this.get(key)!];
  }
  *keys(): MapIterator<string> {
    yield* Object.keys(this.rec);
  }
  *values(): MapIterator<Alias> {
    for (const key of Object.keys(this.rec)) yield this.get(key)!;
  }
  forEach(fn: (value: Alias, key: string, map: ReadonlyMap<string, Alias>) => void): void {
    for (const [k, v] of this.entries()) fn(v, k, this);
  }
  [Symbol.iterator](): MapIterator<[string, Alias]> {
    return this.entries();
  }
}

function unpack(rec: CompiledCountryTable['prefixes']): ReadonlyMap<string, Alias> {
  return new PackedAliases(rec);
}

export function compileCountryTable(table: CountryTable): CompiledCountryTable {
  return {
    format: FORMAT,
    version: table.version,
    entities: table.entities.map((e) => ({ ...e })),
    prefixes: pack(table.aliases),
    exact: pack(table.exactCalls),
  };
}

export function loadCompiledTable(json: CompiledCountryTable): CountryTable {
  if (json?.format !== FORMAT) throw new Error(`Unsupported compiled country table format: ${String(json?.format)}`);
  return { version: json.version, entities: json.entities, aliases: unpack(json.prefixes), exactCalls: unpack(json.exact) };
}
