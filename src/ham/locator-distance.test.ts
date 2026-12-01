import { describe, expect, it } from 'vitest';
import { distanceKm, locatorCentre } from './index.js';

describe('locatorCentre', () => {
  it('returns the centre of 4-, 6- and 8-character squares', () => {
    expect(locatorCentre('IO91')).toEqual({ lat: 51.5, lon: -1 });
    const six = locatorCentre('IO91gm')!;
    expect(six.lat).toBeCloseTo(51.5208, 3);
    expect(six.lon).toBeCloseTo(-1.4583, 3);
    const eight = locatorCentre('IO91GM45')!;
    expect(eight.lat).toBeCloseTo(51.5229, 3);
    expect(eight.lon).toBeCloseTo(-1.4625, 3);
  });
  it('returns null for invalid locators', () => {
    expect(locatorCentre('ZZ99')).toBeNull();
    expect(locatorCentre('')).toBeNull();
  });
});

describe('distanceKm', () => {
  it('measures great-circle distance between locators', () => {
    expect(distanceKm('IO91', 'IO91')).toBe(0);
    const d = distanceKm('IO91', 'JO62')!;
    expect(d).toBeGreaterThan(940);
    expect(d).toBeLessThan(980);
  });
  it('accepts positions as well as locators', () => {
    const d = distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 180 })!;
    expect(d).toBeCloseTo(Math.PI * 6371, 0);
  });
  it('returns null when either side is invalid', () => {
    expect(distanceKm('IO91', 'nope')).toBeNull();
  });
});
