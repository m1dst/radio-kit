/**
 * `@sdarc/radio-kit/flags` (Worked All 028): which flag each DXCC entity shows, and the pictures
 * (`./flags/png/<code>.png`, 32 × 24). Flags are decoration: callers show the name or callsign as
 * the text.
 */
import { lookup, type CountryTable } from '../dxcc/index.js';
import { ENTITY_FLAGS } from './table.js';

export { ENTITY_FLAGS, type EntityFlag } from './table.js';

/** A picture's code: `fr`, `gb-sct`, `un`, `xx` (the placeholder) … */
export type FlagCode = string;

/** The placeholder, for an entity with no suitable flag or none in the table yet. */
export const PLACEHOLDER_FLAG: FlagCode = 'xx';

/** The flag an entity shows, by its country file primary prefix; the placeholder when unknown. */
export function flagForEntity(primaryPrefix: string): FlagCode {
  return ENTITY_FLAGS[primaryPrefix]?.flag ?? PLACEHOLDER_FLAG;
}

/**
 * The flag of the entity `table` gives `call`, or null when it gives none (maritime or aeronautical
 * mobile, unknown, invalid): an unknown is never shown as a country.
 */
export function flagForCallsign(table: CountryTable, call: string): FlagCode | null {
  const r = lookup(table, call);
  return r.kind === 'entity' ? flagForEntity(r.entity.primaryPrefix) : null;
}

/** Primary prefixes in `table` with no row in the flag table, sorted. */
export function unmappedEntities(table: CountryTable): string[] {
  return table.entities
    .map((e) => e.primaryPrefix)
    .filter((p) => !ENTITY_FLAGS[p])
    .sort();
}
