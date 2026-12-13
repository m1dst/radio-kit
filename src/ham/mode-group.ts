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
