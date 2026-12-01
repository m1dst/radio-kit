/**
 * Maidenhead locator syntax (4, 6 or 8 characters). Geographic mapping to board
 * cells lives in the game engine; this module only validates and normalises.
 */
export interface ParsedLocator {
  /** Full normalised locator: field+square uppercase, subsquare uppercase, extended digits. */
  full: string;
  /** First four characters, used for play. */
  square: string;
  /** Lower-left corner of the 4-character square in degrees. */
  lon: number;
  lat: number;
}

const LOCATOR_RE = /^([A-R]{2})([0-9]{2})(?:([A-X]{2})([0-9]{2})?)?$/;

export function parseLocator(input: string | undefined | null): ParsedLocator | null {
  if (!input) return null;
  const s = input.trim().toUpperCase();
  const m = LOCATOR_RE.exec(s);
  if (!m) return null;
  const field = m[1]!;
  const sq = m[2]!;
  const lon = (field.charCodeAt(0) - 65) * 20 - 180 + Number(sq[0]) * 2;
  const lat = (field.charCodeAt(1) - 65) * 10 - 90 + Number(sq[1]);
  return { full: s, square: field + sq, lon, lat };
}
