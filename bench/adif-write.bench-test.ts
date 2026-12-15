/**
 * Worked All 035 (research R3): writing ADIF in the browser. 100,000 contacts, the largest log an
 * upload may hold, written with `qsoToAdif` and joined. Target: well under 1 s (measured in Node at
 * about 2–2.5 µs a contact while planning). Measured 2026-12-15: 250 ms (2.5 µs a contact, 17 MB)
 * in workerd, about 340 ms in Node. Opt-in: `npm run bench`.
 */
import { describe, expect, it } from 'vitest';
import { adifHeader, parseAdif, qsoToAdif, type AdifQso } from '../src/adif/index.js';

const N = 100_000;
const start = Date.UTC(2020, 0, 1) / 1000;
const qsos: AdifQso[] = Array.from({ length: N }, (_, i) => ({
  call: `G${i}TST`,
  qsoAt: start + i * 97,
  band: i % 2 ? '20m' : '40m',
  mode: i % 3 ? 'SSB' : 'CW',
  station: 'M1DST',
  grid: 'IO91WM',
  myGrid: 'IO92AB',
  potaRef: i % 7 ? null : 'GB-0001',
  txPwr: '100',
  extra: i % 11 ? undefined : { 'APP_WORKEDALL_SCRABBLE-2026_BONUS': 'yes' },
}));

describe('ADIF writer speed', () => {
  it(`writes ${N.toLocaleString()} contacts well under 1 s`, () => {
    qsoToAdif(qsos[0]!); // warm-up
    const t0 = performance.now();
    const parts = [adifHeader({ programId: 'Bench', createdAt: start })];
    for (const q of qsos) parts.push(qsoToAdif(q));
    const text = parts.join('');
    const ms = performance.now() - t0;
    console.log(`qsoToAdif: ${N} contacts in ${ms.toFixed(0)} ms (${((ms * 1000) / N).toFixed(2)} µs each), ${(text.length / 1048576).toFixed(1)} MB`);
    expect(ms).toBeLessThan(1000);
    expect(parseAdif(text).records).toHaveLength(N);
  });
});
