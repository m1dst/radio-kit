/**
 * Amateur radio callsign normalisation and validation.
 *
 * A *base callsign* is the licence callsign without prefix/suffix designators
 * (e.g. `DL1ABC` in `EA8/DL1ABC/P`). Players register with a base callsign; logged
 * station callsigns are matched by base callsign (clarification C-2).
 */

/**
 * Prefix (1–4 alphanumerics) + one digit + up to 8 more alphanumerics ending in a letter, which
 * admits special-event calls such as LY100RADIO, DA2026SKI, SP1956POZ and YO1BRANCUSI; or a
 * digit-led prefix followed only by letters, such as the UN's 4UNR. Relaxed after real club logs
 * showed these being rejected (Worked All, Scrabble 2026 replay).
 */
const BASE_CALL_RE = /^(?:[A-Z0-9]{1,4}[0-9][A-Z0-9]{0,7}[A-Z]|[0-9][A-Z]{2,5})$/;
const SEGMENT_RE = /^[A-Z0-9]{1,13}$/;
export const MAX_CALLSIGN_LENGTH = 20;

export function normalizeCallsign(input: string): string {
  return input.trim().toUpperCase();
}

function hasLetterAndDigit(s: string): boolean {
  return /[A-Z]/.test(s) && /[0-9]/.test(s);
}

/** True for a bare licence callsign (no `/` designators). Input must already be normalised. */
export function isValidBaseCallsign(call: string): boolean {
  return call.length >= 3 && call.length <= 13 && BASE_CALL_RE.test(call) && hasLetterAndDigit(call);
}

/**
 * Returns the base callsign contained in a (normalised) callsign with optional
 * designators, or `null` when no segment is a plausible base callsign.
 * The longest qualifying segment wins; ties go to the first.
 */
export function baseCallsign(call: string): string | null {
  const normalized = normalizeCallsign(call);
  if (normalized.length === 0 || normalized.length > MAX_CALLSIGN_LENGTH) return null;
  const segments = normalized.split('/');
  if (segments.length > 3 || segments.some((s) => !SEGMENT_RE.test(s))) return null;
  let best: string | null = null;
  for (const seg of segments) {
    if (isValidBaseCallsign(seg) && (best === null || seg.length > best.length)) best = seg;
  }
  return best;
}

/** True for a callsign with up to two designators, e.g. `EA8/DL1ABC/P`. */
export function isValidCallsign(call: string): boolean {
  return baseCallsign(call) !== null && normalizeCallsign(call) === call.trim().toUpperCase();
}
