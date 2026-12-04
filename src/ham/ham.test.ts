import { describe, expect, it } from 'vitest';
import {
  baseCallsign,
  bandFromFrequency,
  isValidBaseCallsign,
  isValidCallsign,
  monthIdOf,
  monthWindow,
  normalizeBand,
  normalizeCallsign,
  normalizeQso,
  parseAdifDateTime,
  parseLocator,
  qsoFingerprint,
  resolveStation,
} from './index.js';

describe('callsigns', () => {
  it.each([
    'M0IEP',
    '2E0LMI',
    'G4ZAM',
    'DL1ABC',
    'K1A',
    'GB13COL',
    '4X4AA',
    'OH2XO',
    'VK2ABC',
    'LY100RADIO',
    'DA2026SKI',
    'SP1956POZ',
    'YO1BRANCUSI',
    'TM101WARD',
    'DA3650JAHR',
    '4UNR',
  ])('accepts base callsign %s', (c) => {
    expect(isValidBaseCallsign(c)).toBe(true);
    expect(isValidCallsign(c)).toBe(true);
  });
  it.each(['', 'ABC', '1234', 'M0', 'DL1ABC!', 'TOOLONGCALLSIGN123', 'G4ZAM/P/X/Y', 'TNX', 'RR73;', 'EA9367'])('rejects %s', (c) => {
    expect(isValidCallsign(c)).toBe(false);
  });
  it('normalises case and whitespace', () => {
    expect(normalizeCallsign('  dl1abc/p ')).toBe('DL1ABC/P');
  });
  it.each([
    ['DL1ABC/P', 'DL1ABC'],
    ['EA8/DL1ABC', 'DL1ABC'],
    ['DL1ABC/EA8', 'DL1ABC'],
    ['F/G4ZAM/M', 'G4ZAM'],
    ['OH2/G4ZAM', 'G4ZAM'],
    ['M0IEP/QRP', 'M0IEP'],
    ['M0IEP', 'M0IEP'],
    ['EA1SS/5WQRP', 'EA1SS'],
    ['LY100RADIO/P', 'LY100RADIO'],
  ])('base callsign of %s is %s', (full, base) => {
    expect(baseCallsign(full)).toBe(base);
  });
  it('rejects slashes for base callsigns used at registration', () => {
    expect(isValidBaseCallsign('DL1ABC/P')).toBe(false);
  });
});

describe('bands', () => {
  it.each([
    ['20M', '20m'],
    ['20m', '20m'],
    [' 40m ', '40m'],
    ['70CM', '70cm'],
    ['6m', '6m'],
  ])('normalises %s', (b, n) => expect(normalizeBand(b)).toBe(n));
  it('rejects unknown bands', () => {
    expect(normalizeBand('11m')).toBeNull();
    expect(normalizeBand('')).toBeNull();
  });
  it.each([
    ['14.074', '20m'],
    ['7.074', '40m'],
    ['50.313', '6m'],
    ['144.174', '2m'],
    ['1.840', '160m'],
    ['28.074000', '10m'],
  ])('derives band from %s MHz', (f, b) => expect(bandFromFrequency(f)).toBe(b));
  it('rejects out-of-band frequencies', () => {
    expect(bandFromFrequency('27.5')).toBeNull();
    expect(bandFromFrequency('abc')).toBeNull();
  });
});

describe('UTC time', () => {
  it('parses HHMMSS and HHMM', () => {
    expect(parseAdifDateTime('20261103', '120130')).toBe(Date.UTC(2026, 10, 3, 12, 1, 30) / 1000);
    expect(parseAdifDateTime('20261103', '1201')).toBe(Date.UTC(2026, 10, 3, 12, 1, 0) / 1000);
  });
  it('rejects impossible dates and times', () => {
    expect(parseAdifDateTime('20260230', '1200')).toBeNull();
    expect(parseAdifDateTime('20261301', '1200')).toBeNull();
    expect(parseAdifDateTime('20261103', '2460')).toBeNull();
    expect(parseAdifDateTime('20261103', '12')).toBeNull();
    expect(parseAdifDateTime('2026113', '1200')).toBeNull();
    expect(parseAdifDateTime('18991231', '1200')).toBeNull();
  });
  it('computes month ids and half-open windows', () => {
    const lastSecondOfNov = Date.UTC(2026, 11, 1) / 1000 - 1;
    expect(monthIdOf(lastSecondOfNov)).toBe('2026-11');
    expect(monthIdOf(lastSecondOfNov + 1)).toBe('2026-12');
    expect(monthWindow('2026-12')).toEqual({ start: Date.UTC(2026, 11, 1) / 1000, end: Date.UTC(2027, 0, 1) / 1000 });
    expect(monthWindow('2026-13')).toBeNull();
  });
});

describe('Maidenhead locator syntax', () => {
  it.each(['JO20', 'jo20', 'JO20AB', 'JN58td', 'IO91wm42', 'AA00', 'RR99xx99'])('accepts %s', (l) => {
    expect(parseLocator(l)).not.toBeNull();
  });
  it.each(['', 'JO2', 'JS20', 'J020', 'JO20A', 'JO20AY', 'JO20AB1', 'JO20AB123', 'ZZ00'])('rejects %s', (l) => {
    expect(parseLocator(l)).toBeNull();
  });
  it('returns the four-character square uppercased', () => {
    expect(parseLocator('jn58td')?.square).toBe('JN58');
    expect(parseLocator('jn58td')?.full).toBe('JN58TD');
  });
});

describe('QSO normalisation', () => {
  const base = { call: 'oh2xo', date: '20261102', time: '123900', mode: 'FT8', band: '20M', grid: 'kp20' };
  it('normalises a valid FT8 QSO', () => {
    const r = normalizeQso(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.qso).toMatchObject({ workedCallsign: 'OH2XO', band: '20m', mode: 'FT8', locator: 'KP20' });
    expect(r.qso.qsoAt).toBe(Date.UTC(2026, 10, 2, 12, 39) / 1000);
  });
  it('normalises modes: MFSK takes its submode, others keep MODE; malformed modes are rejected', () => {
    const mode = (m: string, s?: string) => {
      const r = normalizeQso({ ...base, mode: m, submode: s });
      return r.ok ? r.qso.mode : r.reason;
    };
    expect(mode('MFSK', 'FT8')).toBe('FT8');
    expect(mode('mfsk', 'ft4')).toBe('FT4');
    expect(mode('MFSK')).toBe('MFSK');
    expect(mode('FT8')).toBe('FT8');
    expect(mode('SSB', 'USB')).toBe('SSB');
    expect(mode(' cw ')).toBe('CW');
    expect(mode('')).toBe('INVALID_MODE');
    expect(mode('FT 8')).toBe('INVALID_MODE');
  });
  it('derives band from frequency when BAND is missing or invalid', () => {
    const r = normalizeQso({ ...base, band: undefined, freq: '14.074' });
    expect(r.ok && r.qso.band).toBe('20m');
    expect(normalizeQso({ ...base, band: '11m', freq: '7.074' })).toMatchObject({ ok: true, qso: { band: '40m' } });
    expect(normalizeQso({ ...base, band: undefined, freq: undefined })).toMatchObject({ ok: false, reason: 'UNSUPPORTED_BAND' });
  });
  it('keeps missing/invalid locators as eligible contacts (consume allowance, no shot)', () => {
    expect(normalizeQso({ ...base, grid: undefined })).toMatchObject({ ok: true, qso: { locator: null, locatorStatus: 'missing' } });
    expect(normalizeQso({ ...base, grid: 'XX99' })).toMatchObject({ ok: true, qso: { locator: null, locatorStatus: 'invalid' } });
    // An FT8 sign-off saved as the locator is no locator.
    for (const grid of ['RR73', 'rr73']) expect(normalizeQso({ ...base, grid })).toMatchObject({ ok: true, qso: { locator: null, locatorStatus: 'missing' } });
  });
  it('rejects invalid worked callsigns and datetimes', () => {
    expect(normalizeQso({ ...base, call: '??' })).toMatchObject({ ok: false, reason: 'INVALID_CALLSIGN' });
    expect(normalizeQso({ ...base, date: '20261340' })).toMatchObject({ ok: false, reason: 'INVALID_DATETIME' });
  });
  it('rejects an invalid station callsign', () => {
    expect(normalizeQso({ ...base, station: 'NOT A CALL' })).toMatchObject({ ok: false, reason: 'INVALID_STATION_CALLSIGN' });
  });
});

describe('station identity and fingerprints', () => {
  const player = { callsign: 'G4ZAM', aliases: ['GB2WM'] };
  const mk = (extra: Record<string, string | undefined>) => {
    const r = normalizeQso({ call: 'DL1ABC', date: '20261102', time: '1239', mode: 'FT8', band: '20m', ...extra });
    if (!r.ok) throw new Error('fixture invalid');
    return r.qso;
  };
  it('uses STATION_CALLSIGN, then OPERATOR, then assumed', () => {
    expect(resolveStation(mk({ station: 'G4ZAM/P', operator: 'M0XXX' }), player)).toEqual({
      ok: true,
      source: 'station_callsign',
      stationBase: 'G4ZAM',
      stationCallsign: 'G4ZAM/P',
    });
    expect(resolveStation(mk({ operator: 'G4ZAM' }), player)).toEqual({ ok: true, source: 'operator', stationBase: 'G4ZAM', stationCallsign: 'G4ZAM' });
    expect(resolveStation(mk({}), player)).toEqual({ ok: true, source: 'assumed', stationBase: 'G4ZAM', stationCallsign: 'G4ZAM' });
  });
  it('accepts approved aliases and rejects other stations', () => {
    expect(resolveStation(mk({ station: 'GB2WM' }), player)).toMatchObject({ ok: true, stationBase: 'GB2WM' });
    expect(resolveStation(mk({ station: 'M0IEP' }), player)).toEqual({ ok: false, reason: 'STATION_MISMATCH' });
    expect(resolveStation(mk({ station: 'M0IEP', operator: 'M0XXX' }), player)).toEqual({ ok: false, reason: 'STATION_MISMATCH' });
  });
  it('credits the operator when another station (e.g. a contest call) logged the QSO', () => {
    expect(resolveStation(mk({ station: 'M1T', operator: 'G4ZAM' }), player)).toEqual({
      ok: true,
      source: 'operator',
      stationBase: 'G4ZAM',
      stationCallsign: 'G4ZAM',
    });
    expect(resolveStation(mk({ station: 'M1T', operator: 'GB2WM/P' }), player)).toMatchObject({ ok: true, source: 'operator', stationBase: 'GB2WM' });
  });
  it('builds stable fingerprints that collapse same-second duplicates only', () => {
    const a = mk({ station: 'G4ZAM' });
    const b = mk({ station: 'G4ZAM/P' });
    expect(qsoFingerprint(a, 'G4ZAM')).toBe('G4ZAM|DL1ABC|20261102T123900|20m|FT8');
    expect(qsoFingerprint(b, 'G4ZAM')).toBe(qsoFingerprint(a, 'G4ZAM'));
    const c = mk({ band: '40m' });
    expect(qsoFingerprint(c, 'G4ZAM')).not.toBe(qsoFingerprint(a, 'G4ZAM'));
  });
});
