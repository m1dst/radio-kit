/**
 * The QRZ Logbook API's FETCH options, as a closed grammar. Only these can be built, so a caller
 * that forwards a browser's request (a relay) can never ask QRZ for anything but a read.
 */
import { QrzOptionError } from './errors.js';

export interface FetchOptions {
  /** Records per reply, 1–250. */
  max?: number;
  /** Only records with a log id at or above this (QRZ's AFTERLOGID is inclusive). */
  afterLogid?: number;
  /** Only records changed on or after this date (YYYY-MM-DD). */
  modSince?: string;
  /** Only contacts dated within these days (YYYY-MM-DD, inclusive). */
  between?: { from: string; to: string };
  /** Only the log ids, not the records. */
  logidsOnly?: boolean;
}

const KEYS = new Set(['max', 'afterLogid', 'modSince', 'between', 'logidsOnly']);
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isDate(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const m = DATE.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === v;
}

/** Builds the OPTION value, e.g. `MAX:125,AFTERLOGID:4012`; throws QrzOptionError on anything else. */
export function buildFetchOptions(o: FetchOptions): string {
  if (typeof o !== 'object' || o === null || Array.isArray(o)) throw new QrzOptionError('not an object');
  for (const k of Object.keys(o)) if (!KEYS.has(k)) throw new QrzOptionError(`unknown option ${JSON.stringify(k).slice(0, 40)}`);
  const parts: string[] = [];
  if (o.max !== undefined) {
    if (!Number.isInteger(o.max) || o.max < 1 || o.max > 250) throw new QrzOptionError('MAX must be a whole number from 1 to 250');
    parts.push(`MAX:${o.max}`);
  }
  if (o.afterLogid !== undefined) {
    if (!Number.isSafeInteger(o.afterLogid) || o.afterLogid < 0) throw new QrzOptionError('AFTERLOGID must be a whole number, 0 or more');
    parts.push(`AFTERLOGID:${o.afterLogid}`);
  }
  if (o.modSince !== undefined) {
    if (!isDate(o.modSince)) throw new QrzOptionError('MODSINCE must be a date, YYYY-MM-DD');
    parts.push(`MODSINCE:${o.modSince}`);
  }
  if (o.between !== undefined) {
    const b = o.between as unknown;
    if (typeof b !== 'object' || b === null) throw new QrzOptionError('BETWEEN needs from and to');
    const { from, to } = b as { from: unknown; to: unknown };
    if (!isDate(from) || !isDate(to) || from > to) throw new QrzOptionError('BETWEEN needs two dates, the first not after the second');
    parts.push(`BETWEEN:${from}+${to}`);
  }
  if (o.logidsOnly !== undefined) {
    if (typeof o.logidsOnly !== 'boolean') throw new QrzOptionError('logidsOnly must be true or false');
    if (o.logidsOnly) parts.push('TYPE:LOGIDS');
  }
  return parts.join(',');
}
