import { describe, expect, it } from 'vitest';
import { buildFetchOptions } from './options.js';
import { QrzOptionError } from './errors.js';

describe('buildFetchOptions (QRZ Logbook FETCH grammar)', () => {
  it('joins the allowed options with commas and no spaces, in a fixed order', () => {
    expect(buildFetchOptions({ max: 125, afterLogid: 4012 })).toBe('MAX:125,AFTERLOGID:4012');
    expect(buildFetchOptions({ logidsOnly: true, max: 250 })).toBe('MAX:250,TYPE:LOGIDS');
    expect(buildFetchOptions({ modSince: '2026-12-12', afterLogid: 0, max: 1 })).toBe('MAX:1,AFTERLOGID:0,MODSINCE:2026-12-12');
    expect(buildFetchOptions({ between: { from: '2026-01-01', to: '2026-12-31' } })).toBe('BETWEEN:2026-01-01+2026-12-31');
    expect(buildFetchOptions({})).toBe('');
  });

  it.each([
    ['MAX of 0', { max: 0 }],
    ['MAX over 250', { max: 251 }],
    ['a fractional MAX', { max: 1.5 }],
    ['a negative AFTERLOGID', { afterLogid: -1 }],
    ['an AFTERLOGID that is not a safe integer', { afterLogid: 2 ** 60 }],
    ['a MODSINCE that is not a date', { modSince: '2026-13-01' }],
    ['a MODSINCE with more after it', { modSince: '2026-12-12,ACTION:DELETE' }],
    ['a BETWEEN running backwards', { between: { from: '2026-12-31', to: '2026-01-01' } }],
    ['a BETWEEN with a bad date', { between: { from: '2026-02-30', to: '2026-03-01' } }],
    ['logidsOnly that is not a boolean', { logidsOnly: 'yes' }],
    ['an unknown option', { action: 'DELETE' }],
    ['a string where a number belongs', { max: '125' }],
  ])('refuses %s', (_, o) => {
    expect(() => buildFetchOptions(o as never)).toThrow(QrzOptionError);
  });

  it('refuses anything that is not a plain object', () => {
    for (const o of [null, 'MAX:1', 5, []]) expect(() => buildFetchOptions(o as never)).toThrow(QrzOptionError);
  });
});
