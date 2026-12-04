/**
 * Compact serialisable country table for the Worker (research R7): parse once at update time,
 * store the JSON, load it with JSON.parse once per isolate. Deterministic: sorted keys.
 */
import type { Alias, AliasOverrides, CompiledCountryTable, CountryTable } from './types.js';

const FORMAT = 'radio-kit/cty-compiled@1';

function pack(map: Map<string, Alias>): CompiledCountryTable['prefixes'] {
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

function unpack(rec: CompiledCountryTable['prefixes']): Map<string, Alias> {
  const map = new Map<string, Alias>();
  for (const [key, v] of Object.entries(rec)) map.set(key, { entity: v[0], overrides: v[1] ?? {} });
  return map;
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
