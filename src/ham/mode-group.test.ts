import { describe, expect, it } from 'vitest';
import { modeGroup } from './mode-group.js';

describe('modeGroup', () => {
  it.each([
    ['CW', undefined, 'cw'],
    ['cw', undefined, 'cw'],
    ['SSB', 'USB', 'phone'],
    ['AM', undefined, 'phone'],
    ['FM', undefined, 'phone'],
    ['DIGITALVOICE', 'C4FM', 'phone'],
    ['DIGITALVOICE', 'DSTAR', 'phone'],
    ['DIGITALVOICE', 'DMR', 'phone'],
    ['FT8', undefined, 'digital'],
    ['MFSK', 'FT4', 'digital'],
    ['MFSK', 'JS8', 'digital'],
    ['MFSK', 'Q65', 'digital'],
    ['RTTY', undefined, 'digital'],
    ['PSK', 'PSK31', 'digital'],
    ['JT65', undefined, 'digital'],
    ['OLIVIA', undefined, 'digital'],
    ['HELL', undefined, 'digital'],
    ['WSPR', undefined, 'digital'],
    ['DYNAMIC', 'VARA HF', 'digital'],
    ['SSTV', undefined, 'other'],
    ['ATV', undefined, 'other'],
    ['FAX', undefined, 'other'],
    ['WHATEVER', undefined, 'other'],
    ['', undefined, 'other'],
    [undefined, undefined, 'other'],
  ] as const)('%s / %s → %s', (mode, submode, group) => {
    expect(modeGroup(mode, submode)).toBe(group);
  });
});
