import { describe, expect, it } from 'vitest';
import { modeGroup, modeGroupMembers, type ListedModeGroup } from './mode-group.js';
import { normalizeMode } from './qso.js';

const GROUPS: ListedModeGroup[] = ['cw', 'phone', 'digital'];

describe('modeGroupMembers', () => {
  it.each(GROUPS)('every %s member is a normalised mode that modeGroup puts in that group', (group) => {
    const members = modeGroupMembers(group);
    expect(members.length).toBeGreaterThan(0);
    for (const m of members) {
      expect(normalizeMode(m, undefined)).toBe(m);
      expect(modeGroup(m)).toBe(group);
    }
  });

  it.each(GROUPS)('%s is sorted, without repeats, and frozen', (group) => {
    const members = modeGroupMembers(group);
    expect([...members].sort()).toEqual(members);
    expect(new Set(members).size).toBe(members.length);
    expect(Object.isFrozen(members)).toBe(true);
  });

  it('groups do not overlap', () => {
    const all = GROUPS.flatMap((g) => modeGroupMembers(g));
    expect(new Set(all).size).toBe(all.length);
  });

  it('cw is CW alone; phone and digital hold the common modes', () => {
    expect(modeGroupMembers('cw')).toEqual(['CW']);
    expect(modeGroupMembers('phone')).toEqual(
      expect.arrayContaining(['SSB', 'USB', 'LSB', 'AM', 'FM', 'DIGITALVOICE', 'DMR', 'DSTAR', 'C4FM', 'FREEDV', 'M17']),
    );
    expect(modeGroupMembers('digital')).toEqual(expect.arrayContaining(['FT8', 'FT4', 'JS8', 'RTTY', 'PSK', 'PSK31', 'OLIVIA', 'MSK144', 'Q65', 'MFSK']));
  });

  it('picture modes are in no listed group', () => {
    const all = GROUPS.flatMap((g) => modeGroupMembers(g));
    for (const m of ['SSTV', 'ATV', 'FAX']) expect(all).not.toContain(m);
  });
});
