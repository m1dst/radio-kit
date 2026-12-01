/**
 * Location designators (contracts/dxcc.md "Lookup algorithm", "WPX prefix").
 *
 * In a call such as EA8/DL1ABC or DL1ABC/VP9 the extra part says where the station is. Loggers also
 * append free text (DL1ABC/SUB, IQ8GT/AWARD, EA1SS/5WQRP, PA6RCG/JAMBOREE), which must not be read
 * as a country just because it starts with a known prefix (SU, AW, 5W, JA). A part counts as a
 * location designator only if it has the shape of an ITU prefix: one or two characters (letters,
 * digit + letter, or letter + digit), optionally followed by one digit and an optional letter.
 * F, EA8, VP9, JD1, 3D2, KH6, VP2E and W0 qualify; SUB, AWARD, DX80, 5WQRP and QRP4W don't.
 * Found with real club logs (Scrabble 2026 replay in Worked All).
 */
const PREFIX_SHAPE = /^(?:[A-Z]{1,2}|[0-9][A-Z]|[A-Z][0-9])(?:[0-9][A-Z]?)?$/;

/** Suffixes that describe how the station operates, never where: portable, mobile, rover, QRP… */
export const OPERATING_SUFFIXES: ReadonlySet<string> = new Set(['P', 'M', 'A', 'B', 'E', 'J', 'R', 'QRP', 'QRPP', 'LH']);

export function looksLikeDesignator(part: string): boolean {
  return PREFIX_SHAPE.test(part) && !OPERATING_SUFFIXES.has(part);
}
