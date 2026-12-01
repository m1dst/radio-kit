/**
 * Supported amateur bands (ADIF band enumeration subset) with frequency ranges in MHz.
 * A QSO is on a supported band when its ADIF BAND is one of these or, failing that,
 * when its FREQ falls inside one of the ranges.
 */
export const BANDS: ReadonlyArray<{ band: string; lowMHz: number; highMHz: number }> = [
  { band: '2190m', lowMHz: 0.1357, highMHz: 0.1378 },
  { band: '630m', lowMHz: 0.472, highMHz: 0.479 },
  { band: '560m', lowMHz: 0.501, highMHz: 0.504 },
  { band: '160m', lowMHz: 1.8, highMHz: 2.0 },
  { band: '80m', lowMHz: 3.5, highMHz: 4.0 },
  { band: '60m', lowMHz: 5.06, highMHz: 5.45 },
  { band: '40m', lowMHz: 7.0, highMHz: 7.3 },
  { band: '30m', lowMHz: 10.1, highMHz: 10.15 },
  { band: '20m', lowMHz: 14.0, highMHz: 14.35 },
  { band: '17m', lowMHz: 18.068, highMHz: 18.168 },
  { band: '15m', lowMHz: 21.0, highMHz: 21.45 },
  { band: '12m', lowMHz: 24.89, highMHz: 24.99 },
  { band: '10m', lowMHz: 28.0, highMHz: 29.7 },
  { band: '8m', lowMHz: 40.0, highMHz: 45.0 },
  { band: '6m', lowMHz: 50.0, highMHz: 54.0 },
  { band: '5m', lowMHz: 54.000001, highMHz: 69.9 },
  { band: '4m', lowMHz: 70.0, highMHz: 71.0 },
  { band: '2m', lowMHz: 144.0, highMHz: 148.0 },
  { band: '1.25m', lowMHz: 222.0, highMHz: 225.0 },
  { band: '70cm', lowMHz: 420.0, highMHz: 450.0 },
  { band: '33cm', lowMHz: 902.0, highMHz: 928.0 },
  { band: '23cm', lowMHz: 1240.0, highMHz: 1300.0 },
  { band: '13cm', lowMHz: 2300.0, highMHz: 2450.0 },
];

const BAND_SET = new Set(BANDS.map((b) => b.band));

/** Normalises an ADIF BAND value (case-insensitive) or returns null if unsupported. */
export function normalizeBand(input: string | undefined | null): string | null {
  if (!input) return null;
  const b = input.trim().toLowerCase();
  return BAND_SET.has(b) ? b : null;
}

/** Maps an ADIF FREQ value (MHz, decimal) to a supported band, or null. */
export function bandFromFrequency(input: string | undefined | null): string | null {
  if (!input) return null;
  const s = input.trim();
  if (!/^\d{1,5}(\.\d{1,9})?$/.test(s)) return null;
  const mhz = Number(s);
  for (const b of BANDS) if (mhz >= b.lowMHz && mhz <= b.highMHz) return b.band;
  return null;
}
