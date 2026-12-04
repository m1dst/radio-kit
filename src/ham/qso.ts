/**
 * QSO wire format (browser → Worker) and normalisation. The browser and the Worker run
 * exactly this code, so the client preview matches the authoritative server decision.
 */
import { bandFromFrequency, normalizeBand } from './bands.js';
import { baseCallsign, isValidCallsign, normalizeCallsign } from './callsign.js';
import { parseLocator } from './locator.js';
import { compactUtc, parseAdifDateTime } from './time.js';

/** Compact record sent in import batches: raw ADIF strings for the fields we use. */
export interface QsoInput {
  call: string;
  station?: string | undefined;
  operator?: string | undefined;
  date: string;
  time: string;
  mode: string;
  submode?: string | undefined;
  band?: string | undefined;
  freq?: string | undefined;
  grid?: string | undefined;
  // Extended optional fields (radio-kit FR-010). Absent for War Machines; used by Worked All.
  propMode?: string | undefined;
  satName?: string | undefined;
  potaRef?: string | undefined;
  sotaRef?: string | undefined;
  wwffRef?: string | undefined;
  iota?: string | undefined;
  sig?: string | undefined;
  sigInfo?: string | undefined;
  state?: string | undefined;
  cnty?: string | undefined;
  txPwr?: string | undefined;
  myGrid?: string | undefined;
  bandRx?: string | undefined;
  // The entrant's own outdoor references (Worked All 016).
  myPotaRef?: string | undefined;
  mySotaRef?: string | undefined;
  myWwffRef?: string | undefined;
}

/** Normalised extended fields; present on NormalizedQso only when at least one was supplied. */
export interface QsoExtras {
  propMode?: string;
  satName?: string;
  potaRef?: string;
  sotaRef?: string;
  wwffRef?: string;
  iota?: string;
  sig?: string;
  sigInfo?: string;
  state?: string;
  cnty?: string;
  txPower?: number;
  myGrid?: string;
  bandRx?: string;
  myPotaRef?: string;
  mySotaRef?: string;
  myWwffRef?: string;
}

export const QSO_EXTENDED_FIELDS = [
  'propMode',
  'satName',
  'potaRef',
  'sotaRef',
  'wwffRef',
  'iota',
  'sig',
  'sigInfo',
  'state',
  'cnty',
  'txPwr',
  'myGrid',
  'bandRx',
  'myPotaRef',
  'mySotaRef',
  'myWwffRef',
] as const;

export type LocatorStatus = 'valid' | 'missing' | 'invalid';

export interface NormalizedQso {
  workedCallsign: string;
  stationCallsign: string | null;
  operator: string | null;
  qsoAt: number;
  band: string;
  /** Normalised mode (see normalizeMode), e.g. FT8, FT4, SSB, CW. */
  mode: string;
  /** Validated full locator (uppercase) or null when missing/invalid. */
  locator: string | null;
  locatorStatus: LocatorStatus;
  /** Extended fields, only when the input carried any. */
  extra?: QsoExtras;
}

export type QsoRejectReason =
  | 'INVALID_MODE'
  | 'MODE_NOT_ALLOWED'
  | 'BAND_NOT_ALLOWED'
  | 'INVALID_CALLSIGN'
  | 'INVALID_DATETIME'
  | 'UNSUPPORTED_BAND'
  | 'INVALID_STATION_CALLSIGN'
  | 'STATION_MISMATCH'
  | 'OUTSIDE_OPEN_GAMES'
  | 'MALFORMED_RECORD';

export type NormalizeResult = { ok: true; qso: NormalizedQso } | { ok: false; reason: QsoRejectReason };

export const QSO_FIELD_MAX = 32;

/**
 * Normalised mode (C-6, revised): the upper-cased ADIF MODE, except that MFSK with a SUBMODE is
 * identified by its submode (so legacy MFSK/FT8 is FT8 and MFSK/FT4 is FT4, as loggers mean it).
 * Returns null for an empty or malformed mode.
 */
export function normalizeMode(mode: string | undefined, submode: string | undefined): string | null {
  const m = (mode ?? '').trim().toUpperCase();
  const s = (submode ?? '').trim().toUpperCase();
  const out = m === 'MFSK' && s ? s : m;
  return /^[A-Z0-9][A-Z0-9-]{0,19}$/.test(out) ? out : null;
}

function opt(v: string | undefined): string | undefined {
  if (v === undefined) return undefined;
  const t = v.trim();
  return t.length ? t : undefined;
}

export function normalizeQso(input: QsoInput): NormalizeResult {
  const mode = normalizeMode(input.mode, input.submode);
  if (mode === null) return { ok: false, reason: 'INVALID_MODE' };
  const worked = normalizeCallsign(input.call ?? '');
  if (!isValidCallsign(worked)) return { ok: false, reason: 'INVALID_CALLSIGN' };
  const qsoAt = parseAdifDateTime(input.date, input.time);
  if (qsoAt === null) return { ok: false, reason: 'INVALID_DATETIME' };
  const band = normalizeBand(input.band) ?? bandFromFrequency(input.freq);
  if (!band) return { ok: false, reason: 'UNSUPPORTED_BAND' };
  const stationRaw = opt(input.station);
  const operatorRaw = opt(input.operator);
  const station = stationRaw ? normalizeCallsign(stationRaw) : null;
  const operator = operatorRaw ? normalizeCallsign(operatorRaw) : null;
  if (station !== null && !isValidCallsign(station)) return { ok: false, reason: 'INVALID_STATION_CALLSIGN' };
  // An unusable OPERATOR is ignored rather than rejecting the QSO (it is optional metadata).
  const operatorOk = operator !== null && isValidCallsign(operator) ? operator : null;
  // FT8 loggers sometimes save the sign-off "RR73" as the locator. It is a real square (in the
  // Arctic Ocean) but never meant as one, so it counts as no locator.
  const gridLogged = opt(input.grid);
  const gridRaw = gridLogged && gridLogged.toUpperCase() !== 'RR73' ? gridLogged : undefined;
  const parsed = gridRaw ? parseLocator(gridRaw) : null;
  const locatorStatus: LocatorStatus = !gridRaw ? 'missing' : parsed ? 'valid' : 'invalid';
  const qso: NormalizedQso = {
    workedCallsign: worked,
    stationCallsign: station,
    operator: operatorOk,
    qsoAt,
    band,
    mode,
    locator: parsed ? parsed.full : null,
    locatorStatus,
  };
  const extra = normalizeExtras(input);
  if (extra) qso.extra = extra;
  return { ok: true, qso };
}

const UPPER_FIELDS = ['propMode', 'potaRef', 'sotaRef', 'wwffRef', 'iota', 'sig', 'sigInfo', 'state', 'cnty', 'myPotaRef', 'mySotaRef', 'myWwffRef'] as const;

function normalizeExtras(input: QsoInput): QsoExtras | null {
  const out: QsoExtras = {};
  for (const k of UPPER_FIELDS) {
    const v = opt(input[k]);
    if (v !== undefined) out[k] = v.toUpperCase();
  }
  const sat = opt(input.satName);
  if (sat !== undefined) out.satName = sat.toUpperCase();
  const pwr = opt(input.txPwr);
  if (pwr !== undefined) {
    const m = /^(\d{1,5}(?:\.\d{1,3})?)/.exec(pwr);
    if (m) out.txPower = Number(m[1]);
  }
  const myGrid = parseLocator(opt(input.myGrid));
  if (myGrid) out.myGrid = myGrid.full;
  const bandRx = normalizeBand(input.bandRx);
  if (bandRx) out.bandRx = bandRx;
  return Object.keys(out).length ? out : null;
}

export interface PlayerIdentity {
  /** Player's base callsign. */
  callsign: string;
  /** Approved alias base callsigns. */
  aliases: readonly string[];
}

export type StationSource = 'station_callsign' | 'operator' | 'assumed';

export type StationResolution = { ok: true; source: StationSource; stationBase: string; stationCallsign: string } | { ok: false; reason: 'STATION_MISMATCH' };

/**
 * Station identity (C-2, ADR-0018): STATION_CALLSIGN, else OPERATOR, else trust-based fallback to
 * the authenticated player. Matching is by base callsign against the player and approved aliases.
 * When STATION_CALLSIGN names another station (a club or contest call such as M1T) but OPERATOR is
 * the player, the QSO is credited to the player as operator.
 */
export function resolveStation(qso: NormalizedQso, player: PlayerIdentity): StationResolution {
  const allowed = new Set([player.callsign, ...player.aliases]);
  if (qso.stationCallsign === null && qso.operator === null) {
    return { ok: true, source: 'assumed', stationBase: player.callsign, stationCallsign: player.callsign };
  }
  const match = (call: string | null) => {
    if (call === null) return null;
    const base = baseCallsign(call);
    return base !== null && allowed.has(base) ? { base, call } : null;
  };
  const station = match(qso.stationCallsign);
  if (station) return { ok: true, source: 'station_callsign', stationBase: station.base, stationCallsign: station.call };
  const operator = match(qso.operator);
  if (operator) return { ok: true, source: 'operator', stationBase: operator.base, stationCallsign: operator.call };
  return { ok: false, reason: 'STATION_MISMATCH' };
}

/** Stable QSO identity (C-4): STATIONBASE|WORKED|YYYYMMDDTHHMMSS|BAND|MODE. */
export function qsoFingerprint(qso: NormalizedQso, stationBase: string): string {
  return `${stationBase}|${qso.workedCallsign}|${compactUtc(qso.qsoAt)}|${qso.band}|${qso.mode}`;
}

/** Validates the shape of an untrusted wire record (types and bounded lengths). */
export function isQsoInputShape(value: unknown): value is QsoInput {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const required = ['call', 'date', 'time', 'mode'] as const;
  const optional = ['station', 'operator', 'submode', 'band', 'freq', 'grid', ...QSO_EXTENDED_FIELDS] as const;
  for (const k of required) {
    if (typeof v[k] !== 'string' || (v[k] as string).length > QSO_FIELD_MAX) return false;
  }
  for (const k of optional) {
    if (v[k] !== undefined && v[k] !== null && (typeof v[k] !== 'string' || (v[k] as string).length > QSO_FIELD_MAX)) return false;
  }
  for (const k of Object.keys(v)) {
    if (!(required as readonly string[]).includes(k) && !(optional as readonly string[]).includes(k)) return false;
  }
  return true;
}
