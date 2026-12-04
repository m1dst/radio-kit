/**
 * Hand-verified special cases for the reference corpus (Worked All 020; 001 spec edge cases).
 * Synthetic callsigns only. `expect` is the primary prefix of the entity the call belongs to, or
 * `none:<reason>` / `unknown:<reason>`. A case whose entity isn't in the file being checked is
 * counted as "not applicable", so one list serves the synthetic fixture and the real file.
 * A TypeScript module rather than JSON, so consumers need no JSON-module setting to compile the kit.
 */
import type { SpecialCase } from './corpus.js';

export const SPECIAL_CASE_LIST: readonly SpecialCase[] = [
  {
    call: 'EA8/DL1ABC/P',
    expect: 'EA8',
    reason: 'A location prefix before the call decides the country; /P is an operating suffix, not a location (001 edge cases).',
  },
  { call: 'DL1ABC/MM', expect: 'none:maritime-mobile', reason: 'Maritime mobile counts for no country (DXCC rules; 001 edge cases).' },
  { call: 'DL1ABC/AM', expect: 'none:aeronautical-mobile', reason: 'Aeronautical mobile counts for no country (DXCC rules).' },
  { call: 'M1ABC/QRP', expect: 'G', reason: '/QRP is an operating suffix, not a location (001 edge cases).' },
  { call: 'M1ABC/P', expect: 'G', reason: '/P (portable) is an operating suffix.' },
  { call: 'M1ABC/M', expect: 'G', reason: '/M (mobile) is an operating suffix.' },
  { call: 'M1ABC/3', expect: 'G', reason: 'A call-area digit replaces the call’s digit: M3 is still England (001 edge cases).' },
  { call: 'UA1ABC/9', expect: 'UA9', reason: 'A call-area digit that moves the call: UA9 is Asiatic Russia.' },
  { call: 'GB2XYZ', expect: 'G', reason: 'A UK special-event call resolves by its GB prefix to England (001 edge cases).' },
  { call: '2E0ABC', expect: 'G', reason: 'A UK intermediate call (2E) resolves to England.' },
  { call: 'GM3ABC', expect: 'GM', reason: 'A regional prefix (GM) resolves to Scotland, not England.' },
  { call: 'IT9ABC', expect: 'IT9', reason: 'A longer prefix (IT9, Sicily) beats the shorter one (I, Italy).' },
  {
    call: 'VER20261130',
    expect: 'unknown:invalid-callsign',
    reason: 'The file’s version marker (=VER…) is a version, never an exact call; with no digit-letter call shape it isn’t a callsign.',
  },
  {
    call: 'RAEM',
    expect: 'unknown:invalid-callsign',
    reason:
      'Calls without a digit aren’t callsigns under the kit’s rules (both products); their WPX prefix is a separate function (wpxPrefix). Known limitation (020 analysis I1).',
  },
];
