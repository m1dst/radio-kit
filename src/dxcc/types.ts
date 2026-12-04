/** Types for `@sdarc/radio-kit/dxcc` (contracts/dxcc.md, data-model.md in Worked All spec 001). */

export type Continent = 'AF' | 'AN' | 'AS' | 'EU' | 'NA' | 'OC' | 'SA';
export const CONTINENTS: readonly Continent[] = ['AF', 'AN', 'AS', 'EU', 'NA', 'OC', 'SA'];

export interface Entity {
  /** Stable id within a file: the primary prefix without `*` (e.g. `DL`, `IT9`, `GM/s`). */
  primaryPrefix: string;
  name: string;
  /** True when the file marked the entity with `*` (counts only on CQ/WAE lists). */
  waeOnly: boolean;
  cqZone: number;
  ituZone: number;
  continent: Continent;
  /** Degrees, + north. */
  lat: number;
  /** Degrees, + east (the file stores + west). */
  lon: number;
  /** Hours, + east of UTC (the file stores the opposite sign). */
  utcOffset: number;
  /** ARRL DXCC entity number when known, else null (always null for CQ/WAE-only entities). */
  dxcc: number | null;
}

export interface AliasOverrides {
  cqZone?: number;
  ituZone?: number;
  continent?: Continent;
  lat?: number;
  lon?: number;
  utcOffset?: number;
}

export interface Alias {
  /** Index into `entities`. */
  entity: number;
  overrides: AliasOverrides;
}

export interface CountryFileVersion {
  id: string;
  /** YYYY-MM-DD */
  date: string;
}

/** A lookup-ready table, from parsing a file or loading a compiled table. */
export interface CountryTable {
  version: CountryFileVersion | null;
  entities: Entity[];
  aliases: ReadonlyMap<string, Alias>;
  exactCalls: ReadonlyMap<string, Alias>;
}

export interface CountryFile extends CountryTable {
  aliases: Map<string, Alias>;
  exactCalls: Map<string, Alias>;
  source: string;
}

export type LookupResult =
  | {
      kind: 'entity';
      entity: { name: string; primaryPrefix: string; dxcc: number | null; waeOnly: boolean };
      continent: Continent;
      cqZone: number;
      ituZone: number;
      lat: number;
      lon: number;
      matchedBy: 'exact' | 'prefix';
      matched: string;
    }
  | { kind: 'none'; reason: 'maritime-mobile' | 'aeronautical-mobile' }
  | { kind: 'unknown'; reason: 'no-match' | 'invalid-callsign' };

/** Serialised compiled form: `[entityIndex, overrides?]` per prefix and exact call. */
export interface CompiledCountryTable {
  format: 'radio-kit/cty-compiled@1';
  version: CountryFileVersion | null;
  entities: Entity[];
  prefixes: Record<string, [number] | [number, AliasOverrides]>;
  exact: Record<string, [number] | [number, AliasOverrides]>;
}

export class CountryFileError extends Error {
  constructor(
    readonly line: number,
    message: string,
  ) {
    super(`line ${line}: ${message}`);
    this.name = 'CountryFileError';
  }
}
