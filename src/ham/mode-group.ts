/**
 * Mode groups: CW, phone (voice), digital or other, for summaries such as "your CW, phone and
 * digital split". Works on ADIF MODE and SUBMODE as logged or as normalised by `normalizeMode`
 * (so FT4 and FT8 arrive either as MODE or as MFSK/SUBMODE).
 */
import { normalizeMode } from './qso.js';

export type ModeGroup = 'cw' | 'phone' | 'digital' | 'other';

/** Voice modes, including digital voice (D-STAR, DMR, C4FM, FreeDV, M17 are DIGITALVOICE submodes). */
const PHONE = new Set(['SSB', 'USB', 'LSB', 'AM', 'FM', 'DIGITALVOICE', 'DSTAR', 'DMR', 'C4FM', 'FREEDV', 'M17', 'VOI']);

/** Picture modes: neither CW, phone nor a text or data mode. */
const OTHER = new Set(['ATV', 'SSTV', 'FAX']);

/** The group of a mode. CW (and its CW submodes) is `cw`; anything unrecognised or empty is `other`. */
export function modeGroup(mode: string | undefined, submode?: string): ModeGroup {
  const m = normalizeMode(mode, submode);
  if (m === null) return 'other';
  const s = (submode ?? '').trim().toUpperCase();
  if (m === 'CW' || s === 'PCW') return 'cw';
  if (PHONE.has(m) || PHONE.has(s)) return 'phone';
  if (OTHER.has(m)) return 'other';
  return KNOWN_DIGITAL.has(m) || KNOWN_DIGITAL.has(s) ? 'digital' : 'other';
}

/** ADIF 3.1 data modes and their common submodes. */
const KNOWN_DIGITAL = new Set([
  'ARDOP',
  'CONTESTI',
  'DOMINO',
  'FSK441',
  'FT8',
  'FT4',
  'FST4',
  'FST4W',
  'ISCAT',
  'JS8',
  'JT4',
  'JT6M',
  'JT9',
  'JT44',
  'JT65',
  'MFSK',
  'MSK144',
  'MT63',
  'OLIVIA',
  'OPERA',
  'PAC',
  'PAX',
  'PKT',
  'PSK',
  'PSK31',
  'PSK63',
  'PSK125',
  'BPSK31',
  'QPSK31',
  'PSK2K',
  'Q15',
  'Q65',
  'QRA64',
  'ROS',
  'RTTY',
  'RTTYM',
  'T10',
  'THOR',
  'THRB',
  'TOR',
  'AMTORFEC',
  'GTOR',
  'V4',
  'VARA',
  'WINMOR',
  'WSPR',
  'FSK',
  'MFSK16',
  'JT65A',
  'JT65B',
  'JT65C',
  'JT9-1',
  'HELL',
  'FMHELL',
  'CHIP',
  'CHIP64',
  'CLO',
  'DYNAMIC',
]);

/** The groups with a fixed list of members: `other` also takes every unrecognised mode, so it has none. */
export type ListedModeGroup = Exclude<ModeGroup, 'other'>;

// Built on first use, not at import: top-level work can't be tree-shaken, so a product that never
// calls modeGroupMembers would still carry it in its bundle.
let members: Record<ListedModeGroup, readonly string[]> | undefined;

function membersOf(): Record<ListedModeGroup, readonly string[]> {
  const of = (group: ListedModeGroup, names: Iterable<string>) =>
    Object.freeze([...new Set(names)].filter((n) => normalizeMode(n, undefined) === n && modeGroup(n) === group).sort());
  return { cw: of('cw', ['CW']), phone: of('phone', PHONE), digital: of('digital', KNOWN_DIGITAL) };
}

/**
 * Every mode name that `modeGroup` puts in `group` on its own (no SUBMODE), as normalised mode
 * strings, sorted. A product can store this list to fix a group's members at one moment, so a later
 * kit version that moves a mode between groups does not change what it already saved. CW submodes
 * such as PCW are recognised only as a SUBMODE, so `cw` is just `CW`.
 */
export function modeGroupMembers(group: ListedModeGroup): readonly string[] {
  members ??= membersOf();
  return members[group];
}
