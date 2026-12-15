/**
 * ADIF (.adi) writer: the parser's inverse (Worked All 035). Pure TypeScript, no dependencies; runs
 * in browsers, Web Workers and Node.
 *
 * - Lengths are UTF-8 **bytes** (ADIF 3.1), so non-ASCII values read back correctly with `parseAdif`.
 * - Empty values are left out. Field order is fixed, so the same contact always gives the same text.
 * - Output is per record, so a caller can write a large log page by page and join the parts.
 */
import { compactUtc } from '../ham/time.js';

export const ADIF_VERSION = '3.1.4';

const encoder = new TextEncoder();
/** Letters, digits and `_` only: what `parseAdif` reads back (stricter than ADIF 3.1, which most loggers also are). */
const NAME = /^[A-Za-z0-9_]+$/;

function byteLength(s: string): number {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0x7f) return encoder.encode(s).length;
  return s.length;
}

/** One field, `<NAME:LEN>value ` (LEN in UTF-8 bytes); '' for null, undefined or ''. */
export function adifField(name: string, value: string | number | null | undefined): string {
  if (!NAME.test(name)) throw new RangeError(`Not an ADIF field name: ${JSON.stringify(name)}`);
  if (value === null || value === undefined) return '';
  const v = String(value);
  return v === '' ? '' : `<${name}:${byteLength(v)}>${v} `;
}

export interface AdifHeaderOptions {
  /** PROGRAMID, e.g. 'WorkedAll'. */
  programId: string;
  programVersion?: string | undefined;
  /** CREATED_TIMESTAMP, Unix seconds (UTC); omitted when not given. */
  createdAt?: number | undefined;
  /** A first line before any tag (ADIF requires the header not to start with `<`). */
  text?: string | undefined;
}

/** A header ending `<EOH>\n`. */
export function adifHeader(options: AdifHeaderOptions): string {
  const stamp = options.createdAt === undefined ? undefined : compactUtc(options.createdAt).replace('T', ' ');
  return (
    `${options.text ?? 'ADIF export'}\n` +
    adifField('ADIF_VER', ADIF_VERSION) +
    adifField('CREATED_TIMESTAMP', stamp) +
    adifField('PROGRAMID', options.programId) +
    adifField('PROGRAMVERSION', options.programVersion) +
    '<EOH>\n'
  );
}

type Text = string | null | undefined;

/** One contact to write. Keys match `QsoInput`; the date and time come from one instant. */
export interface AdifQso {
  call: string;
  /** Unix seconds (UTC): QSO_DATE and TIME_ON (HHMMSS). */
  qsoAt: number;
  mode: string;
  station?: Text;
  operator?: Text;
  band?: Text;
  submode?: Text;
  freq?: Text;
  grid?: Text;
  propMode?: Text;
  satName?: Text;
  potaRef?: Text;
  sotaRef?: Text;
  wwffRef?: Text;
  iota?: Text;
  sig?: Text;
  sigInfo?: Text;
  state?: Text;
  cnty?: Text;
  txPwr?: Text;
  myGrid?: Text;
  bandRx?: Text;
  myPotaRef?: Text;
  mySotaRef?: Text;
  myWwffRef?: Text;
  /** Further fields written as given, after the standard ones (e.g. `APP_…` fields). */
  extra?: Readonly<Record<string, string | number>> | undefined;
}

/** After CALL, QSO_DATE and TIME_ON, in this order. Mirrors `recordToQsoInput`'s fields. */
const FIELDS: ReadonlyArray<[Exclude<keyof AdifQso, 'call' | 'qsoAt' | 'extra'>, string]> = [
  ['station', 'STATION_CALLSIGN'],
  ['operator', 'OPERATOR'],
  ['band', 'BAND'],
  ['bandRx', 'BAND_RX'],
  ['freq', 'FREQ'],
  ['mode', 'MODE'],
  ['submode', 'SUBMODE'],
  ['grid', 'GRIDSQUARE'],
  ['myGrid', 'MY_GRIDSQUARE'],
  ['propMode', 'PROP_MODE'],
  ['satName', 'SAT_NAME'],
  ['potaRef', 'POTA_REF'],
  ['sotaRef', 'SOTA_REF'],
  ['wwffRef', 'WWFF_REF'],
  ['myPotaRef', 'MY_POTA_REF'],
  ['mySotaRef', 'MY_SOTA_REF'],
  ['myWwffRef', 'MY_WWFF_REF'],
  ['iota', 'IOTA'],
  ['sig', 'SIG'],
  ['sigInfo', 'SIG_INFO'],
  ['state', 'STATE'],
  ['cnty', 'CNTY'],
  ['txPwr', 'TX_PWR'],
];

/** One record ending `<EOR>\n`. */
export function qsoToAdif(qso: AdifQso): string {
  const at = compactUtc(qso.qsoAt);
  let out = adifField('CALL', qso.call) + adifField('QSO_DATE', at.slice(0, 8)) + adifField('TIME_ON', at.slice(9));
  for (const [key, name] of FIELDS) out += adifField(name, qso[key]);
  if (qso.extra) for (const [name, value] of Object.entries(qso.extra)) out += adifField(name, value);
  return out + '<EOR>\n';
}
