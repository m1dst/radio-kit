/**
 * The kit reproduces War Machines' log reading, normalisation, station resolution, fingerprints,
 * callsign rules and random numbers as War Machines' own code gave them at 048f1ea (Worked All
 * 017 T007; War Machines spec 011). The snapshots and their inputs are copied, unedited, from
 * WarMachines/scripts/test/__characterisation__/ into test/fixtures/characterisation/war-machines-048f1ea/.
 *
 * The only allowed differences are the owner's accepted ones (Worked All 017
 * contracts/differences.md): D1, special-event callsigns; D2, an "RR73" locator is none. Each is
 * listed below by input. Any other mismatch is a new difference for the owner.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAdif, recordToQsoInput } from '../adif/index.js';
import { Prng } from '../random/index.js';
import { baseCallsign, isValidCallsign, normalizeCallsign, normalizeQso, qsoFingerprint, resolveStation, type QsoInput } from './index.js';

const DIR = new URL('../../test/fixtures/characterisation/war-machines-048f1ea/', import.meta.url);
const snapshot = <T>(name: string): T => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')) as T;

type Player = { callsign: string; aliases: string[] };
type Normalised = { index: number; ok: boolean; reason?: string; qso?: unknown; station?: unknown; fingerprint?: string | null };

function normalise(inputs: QsoInput[], player: Player): Normalised[] {
  return inputs.map((input, index) => {
    const n = normalizeQso(input);
    if (!n.ok) return { index, ok: false, reason: n.reason };
    const station = resolveStation(n.qso, player);
    return { index, ok: true, qso: n.qso, station, fingerprint: station.ok ? qsoFingerprint(n.qso, station.stationBase) : null };
  });
}

/** JSON round trip, as the snapshots were written (drops undefined keys). */
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/**
 * D1 and D2: the inputs whose kit result differs, found by comparing every input (Worked All 017
 * T007, 2026-12-04). Nothing else differs: the edge-case log, fingerprints, station resolution,
 * other locators (RR72, RR73XX) and random numbers are identical.
 */
const ACCEPTED: { snapshot: string; index: number; because: 'D1' | 'D2'; input: string }[] = [
  { snapshot: 'normalise-synthetic', index: 2, because: 'D2', input: 'grid RR73: a locator of none, not a valid one' },
  { snapshot: 'normalise-synthetic', index: 3, because: 'D2', input: 'grid rr73: a locator of none, not a valid one' },
  { snapshot: 'normalise-synthetic', index: 42, because: 'D1', input: 'LY100RADIO: accepted, not INVALID_CALLSIGN' },
  { snapshot: 'normalise-synthetic', index: 43, because: 'D1', input: '4UNR: accepted, not INVALID_CALLSIGN' },
  { snapshot: 'callsigns', index: 17, because: 'D1', input: 'LY100RADIO: valid' },
  { snapshot: 'callsigns', index: 18, because: 'D1', input: '4UNR: valid' },
  { snapshot: 'callsigns', index: 38, because: 'D1', input: 'GB100ABCDEFG: valid (a longer special-event suffix)' },
];

function compare(name: string, actual: Normalised[], expected: Normalised[]) {
  const allowed = new Set(ACCEPTED.filter((a) => a.snapshot === name).map((a) => a.index));
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < actual.length; i++) if (!allowed.has(i)) expect(actual[i], `${name} #${i}`).toEqual(expected[i]);
}

describe('War Machines characterisation at 048f1ea', () => {
  it('ADIF: the edge-case log parses to the same records and QSO inputs', () => {
    const snap = snapshot<{ parsed: unknown; qsoInputs: unknown }>('adif-edge-cases');
    const parsed = parseAdif(readFileSync(new URL('edge-cases.adi', DIR)));
    expect(plain(parsed)).toEqual(snap.parsed);
    expect(plain(parsed.records.map((r) => recordToQsoInput(r)))).toEqual(snap.qsoInputs);
  });

  it('the edge-case log normalises, resolves and fingerprints the same', () => {
    const snap = snapshot<{ player: Player; results: Normalised[] }>('normalise-edge-cases');
    const records = parseAdif(readFileSync(new URL('edge-cases.adi', DIR))).records.map((r) => recordToQsoInput(r));
    compare('normalise-edge-cases', plain(normalise(records, snap.player)), snap.results);
  });

  it('the synthetic records normalise, resolve and fingerprint the same, apart from D1 and D2', () => {
    const snap = snapshot<{ player: Player; records: QsoInput[]; results: Normalised[] }>('normalise-synthetic');
    compare('normalise-synthetic', plain(normalise(snap.records, snap.player)), snap.results);
  });

  it('callsigns: the same normal form, validity and base call, apart from D1', () => {
    const snap = snapshot<{ results: { call: string; normal: string; valid: boolean; base: string | null }[] }>('callsigns');
    const actual = snap.results.map(({ call }) => {
      const normal = normalizeCallsign(call);
      return { call, normal, valid: isValidCallsign(normal), base: baseCallsign(normal) };
    });
    compare('callsigns', actual as unknown as Normalised[], snap.results as unknown as Normalised[]);
  });

  it('random: the same first 1,000 outputs for each seed', () => {
    const snap = snapshot<{ results: Record<string, number[]> }>('prng');
    for (const [seed, expected] of Object.entries(snap.results)) {
      const p = new Prng(seed);
      expect(
        Array.from({ length: expected.length }, () => p.nextUint32()),
        seed,
      ).toEqual(expected);
    }
  });

  it('every accepted difference is D1 or D2', () => {
    for (const a of ACCEPTED) expect(['D1', 'D2']).toContain(a.because);
  });
});
