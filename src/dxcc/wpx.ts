/**
 * CQ WPX prefix (CQ WPX rules §V.C.1; contracts/dxcc.md "WPX prefix").
 * - The prefix is the leading letter/numeral group up to and including its last digit.
 * - A portable designator becomes the prefix; one without digits gets a zero after its second
 *   letter (after its only letter for a one-letter designator: documented interpretation).
 * - A call without digits gets a zero after its first two letters.
 * - /P /M /MM /AM /A /E /J /R /QRP and similar are not prefixes, nor is free text that doesn't have
 *   the shape of a prefix (/SUB, /AWARD, /QRP4W: see designator.ts). The first designator wins.
 * - A single-digit designator replaces the call's digit (documented interpretation).
 */
import { baseCallsign, normalizeCallsign } from '../ham/callsign.js';
import { looksLikeDesignator } from './designator.js';

const IGNORED = new Set(['P', 'M', 'MM', 'AM', 'A', 'E', 'J', 'R', 'QRP', 'QRPP', 'LH', 'B']);

function prefixOf(call: string): string {
  const m = /^([A-Z0-9]*?\d+)[A-Z]+$/.exec(call);
  if (m) return m[1]!;
  if (/^[A-Z]+$/.test(call)) return `${call.slice(0, 2)}0`;
  // Unusual shapes (e.g. trailing digits): fall back to everything up to the last digit.
  const last = call.search(/\d(?!.*\d)/);
  return last >= 0 ? call.slice(0, last + 1) : `${call.slice(0, 2)}0`;
}

/** Calls without any digit (e.g. XEFTJW, RAEM) are valid for WPX though not base callsigns. */
function lettersOnlyCall(call: string): string | null {
  const segs = call.split('/');
  if (segs.length > 3) return null;
  const main = segs.find((s) => /^[A-Z]{3,12}$/.test(s) && !IGNORED.has(s));
  return main ?? null;
}

export function wpxPrefix(input: string): string | null {
  const call = normalizeCallsign(input);
  const base = baseCallsign(call) ?? lettersOnlyCall(call);
  if (base === null) return null;
  const others = call.split('/').filter((s) => s !== base && !IGNORED.has(s) && (/^\d$/.test(s) || looksLikeDesignator(s)));
  const designator = others[0];
  if (designator === undefined) return prefixOf(base);
  if (/^\d$/.test(designator)) {
    const p = prefixOf(base);
    return p.replace(/\d+$/, designator);
  }
  if (/\d/.test(designator)) return designator.slice(0, designator.search(/\d(?!.*\d)/) + 1);
  return `${designator.slice(0, 2)}0`;
}
