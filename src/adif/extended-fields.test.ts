import { describe, expect, it } from 'vitest';
import { normalizeQso } from '../ham/index.js';
import { parseAdif, recordToQsoInput } from './index.js';

const base = { CALL: 'DL1ABC', QSO_DATE: '20270301', TIME_ON: '1200', MODE: 'SSB', BAND: '20m' };

describe('extended ADIF fields (FR-010)', () => {
  it('maps the optional fields Worked All needs', () => {
    const q = recordToQsoInput(
      {
        ...base,
        PROP_MODE: 'sat',
        SAT_NAME: 'QO-100',
        POTA_REF: 'GB-0001',
        SOTA_REF: 'G/SP-004',
        WWFF_REF: 'GFF-0001',
        IOTA: 'EU-005',
        SIG: 'WAB',
        SIG_INFO: 'SU18',
        STATE: 'MA',
        CNTY: 'MA,Middlesex',
        TX_PWR: '100',
        MY_GRIDSQUARE: 'IO91gm',
        BAND_RX: '3cm',
      },
      { extended: true },
    );
    expect(q).toMatchObject({
      propMode: 'sat',
      satName: 'QO-100',
      potaRef: 'GB-0001',
      sotaRef: 'G/SP-004',
      wwffRef: 'GFF-0001',
      iota: 'EU-005',
      sig: 'WAB',
      sigInfo: 'SU18',
      state: 'MA',
      cnty: 'MA,Middlesex',
      txPwr: '100',
      myGrid: 'IO91gm',
      bandRx: '3cm',
    });
  });

  it('carries normalised extras through normalizeQso', () => {
    const r = normalizeQso(recordToQsoInput({ ...base, PROP_MODE: 'rpt', TX_PWR: '50W', MY_GRIDSQUARE: 'io91gm' }, { extended: true }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.qso.extra).toEqual({ propMode: 'RPT', txPower: 50, myGrid: 'IO91GM' });
  });

  it('ignores extended fields unless asked, so War Machines output is unchanged', () => {
    const q = recordToQsoInput({ ...base, PROP_MODE: 'SAT', MY_GRIDSQUARE: 'IO91' });
    expect('propMode' in q || 'myGrid' in q).toBe(false);
  });

  it('leaves records without extended fields exactly as before (no extra key)', () => {
    const q = recordToQsoInput(base);
    expect(Object.keys(q).sort()).toEqual(['band', 'call', 'date', 'freq', 'grid', 'mode', 'operator', 'station', 'submode', 'time']);
    const r = normalizeQso(q);
    expect(r.ok && 'extra' in r.qso).toBe(false);
  });

  it('parses the War Machines edge-case fixture without error', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(new URL('../../test/fixtures/adif/edge-cases.adi', import.meta.url), 'utf8');
    const parsed = parseAdif(text);
    expect(parsed.records.length).toBeGreaterThan(0);
  });
});

describe("the entrant's own outdoor references (Worked All 016)", () => {
  it('reads MY_POTA_REF, MY_SOTA_REF and MY_WWFF_REF with { extended: true }', () => {
    const q = recordToQsoInput({ ...base, MY_POTA_REF: 'GB-0010', MY_SOTA_REF: 'G/SP-004', MY_WWFF_REF: 'GFF-0010' }, { extended: true });
    expect(q).toMatchObject({ myPotaRef: 'GB-0010', mySotaRef: 'G/SP-004', myWwffRef: 'GFF-0010' });
  });

  it('upper-cases and trims them, and keeps a list as logged', () => {
    const r = normalizeQso(recordToQsoInput({ ...base, MY_POTA_REF: ' gb-0010,gb-0011 ', MY_SOTA_REF: 'g/sp-004' }, { extended: true }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.qso.extra).toEqual({ myPotaRef: 'GB-0010,GB-0011', mySotaRef: 'G/SP-004' });
  });

  it('gives no key for an empty or absent value', () => {
    const q = recordToQsoInput({ ...base, MY_POTA_REF: '  ' }, { extended: true });
    expect('myPotaRef' in q || 'mySotaRef' in q || 'myWwffRef' in q).toBe(false);
    const r = normalizeQso(q);
    expect(r.ok && 'extra' in r.qso).toBe(false);
  });

  it('ignores them without { extended: true }', () => {
    const q = recordToQsoInput({ ...base, MY_POTA_REF: 'GB-0010', MY_SOTA_REF: 'G/SP-004', MY_WWFF_REF: 'GFF-0010' });
    expect('myPotaRef' in q || 'mySotaRef' in q || 'myWwffRef' in q).toBe(false);
  });
});
