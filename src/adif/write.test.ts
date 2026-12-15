import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseAdifDateTime } from '../ham/time.js';
import type { QsoInput } from '../ham/qso.js';
import { adifField, adifHeader, parseAdif, qsoToAdif, recordToQsoInput, type AdifQso } from './index.js';

const fixture = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const AT = Date.UTC(2026, 11, 15, 10, 42, 7) / 1000; // 2026-12-15 10:42:07 UTC

describe('adifField', () => {
  it('writes <NAME:LEN>value with a trailing space', () => {
    expect(adifField('CALL', 'DL1AA')).toBe('<CALL:5>DL1AA ');
    expect(adifField('TX_PWR', 100)).toBe('<TX_PWR:3>100 ');
  });

  it('leaves out empty values', () => {
    expect(adifField('CALL', null)).toBe('');
    expect(adifField('CALL', undefined)).toBe('');
    expect(adifField('CALL', '')).toBe('');
  });

  it('counts UTF-8 bytes, not characters', () => {
    expect(adifField('QTH', 'ÄÖÜ')).toBe('<QTH:6>ÄÖÜ ');
    expect(adifField('COMMENT', '📻')).toBe('<COMMENT:4>📻 ');
  });

  it.each(['', 'A B', 'A:B', 'A,B', 'A<B', 'A>B', 'A{B', 'A}B', 'A-B', 'ÄB'])('refuses the name %j', (name) => {
    expect(() => adifField(name, 'x')).toThrow(RangeError);
  });
});

describe('adifHeader', () => {
  it('names the version, program and time, and ends the header', () => {
    const h = adifHeader({ programId: 'WorkedAll', programVersion: '1.2.3', createdAt: AT, text: 'Worked All export' });
    expect(h.startsWith('Worked All export\n')).toBe(true);
    expect(h).toContain('<ADIF_VER:5>3.1.4 ');
    expect(h).toContain('<PROGRAMID:9>WorkedAll ');
    expect(h).toContain('<PROGRAMVERSION:5>1.2.3 ');
    expect(h).toContain('<CREATED_TIMESTAMP:15>20261215 104207 ');
    expect(h.endsWith('<EOH>\n')).toBe(true);
  });

  it('leaves out what is not given', () => {
    const h = adifHeader({ programId: 'X' });
    expect(h).not.toContain('PROGRAMVERSION');
    expect(h).not.toContain('CREATED_TIMESTAMP');
    expect(parseAdif(h).header).toMatchObject({ ADIF_VER: '3.1.4', PROGRAMID: 'X' });
  });
});

describe('qsoToAdif', () => {
  const qso: AdifQso = {
    call: 'DL1AA',
    qsoAt: AT,
    band: '20m',
    mode: 'SSB',
    submode: 'USB',
    station: 'M1DST',
    grid: 'JO62',
    potaRef: 'DE-0001',
    myGrid: '',
    extra: { APP_WORKEDALL_SCRABBLE_2026_BONUS: 'yes' },
  };

  it('writes date and time with seconds, fields in a fixed order, extras last', () => {
    expect(qsoToAdif(qso)).toBe(
      '<CALL:5>DL1AA <QSO_DATE:8>20261215 <TIME_ON:6>104207 <STATION_CALLSIGN:5>M1DST <BAND:3>20m <MODE:3>SSB <SUBMODE:3>USB ' +
        '<GRIDSQUARE:4>JO62 <POTA_REF:7>DE-0001 <APP_WORKEDALL_SCRABBLE_2026_BONUS:3>yes <EOR>\n',
    );
  });

  it('writes extras that read back', () => {
    expect(parseAdif(qsoToAdif(qso)).records[0]).toMatchObject({ APP_WORKEDALL_SCRABBLE_2026_BONUS: 'yes' });
  });

  it('is deterministic', () => {
    expect(qsoToAdif({ ...qso })).toBe(qsoToAdif(qso));
  });

  it('refuses an extra field with an invalid name', () => {
    expect(() => qsoToAdif({ ...qso, extra: { 'APP X': '1' } })).toThrow(RangeError);
  });
});

/** The same contact, compared the way products use it: the instant, not the ADIF time spelling. */
function comparable(q: QsoInput) {
  const { date, time, ...rest } = q;
  return { ...rest, at: parseAdifDateTime(date, time) };
}

function toAdifQso(q: QsoInput, at: number): AdifQso {
  const { date: _d, time: _t, ...rest } = q;
  return { ...rest, qsoAt: at };
}

describe.each([
  ['edge cases', '../../test/fixtures/adif/edge-cases.adi'],
  ['War Machines characterisation', '../../test/fixtures/characterisation/war-machines-048f1ea/edge-cases.adi'],
  [
    'extended, non-ASCII and angle brackets',
    null,
  ],
])('round trip: %s', (_name, path) => {
  const text =
    path === null
      ? adifHeader({ programId: 'T' }) +
        '<CALL:6>DL1TST <QSO_DATE:8>20260301 <TIME_ON:4>1200 <BAND:3>20m <MODE:2>CW <STATE:3>ÄÖÜ <CNTY:5>a<b>c ' +
        '<SIG:4>WWFF <SIG_INFO:9>DLFF-0001 <PROP_MODE:3>SAT <SAT_NAME:4>QO-1 <BAND_RX:3>3cm <MY_GRIDSQUARE:6>IO91WM ' +
        '<MY_POTA_REF:7>GB-0001 <MY_SOTA_REF:9>G/LD-0001 <MY_WWFF_REF:9>GFF-0001 <SOTA_REF:9>DM/BW-001 <WWFF_REF:9>DLFF-0002 ' +
        '<IOTA:6>EU-005 <TX_PWR:3>100 <OPERATOR:5>M0TST <FREQ:6>14.025 <EOR>'
      : fixture(path);

  it('reads back what it wrote', () => {
    const inputs = parseAdif(text)
      .records.map((r) => recordToQsoInput(r, { extended: true }))
      .map((q) => ({ q, at: parseAdifDateTime(q.date, q.time) }))
      .filter((x): x is { q: QsoInput; at: number } => x.at !== null && x.q.call !== '' && x.q.mode !== '');
    expect(inputs.length).toBeGreaterThan(0);
    const written = adifHeader({ programId: 'T' }) + inputs.map((x) => qsoToAdif(toAdifQso(x.q, x.at))).join('');
    const back = parseAdif(written);
    expect(back.errors).toEqual([]);
    expect(back.records.map((r) => comparable(recordToQsoInput(r, { extended: true })))).toEqual(inputs.map((x) => comparable(x.q)));
  });
});
