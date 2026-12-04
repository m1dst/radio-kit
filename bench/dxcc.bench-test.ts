/// <reference types="vite/client" />
/**
 * Worked All 020 (001 FR-026, SC-004; T045): the country lookup's speed in workerd. Loading the
 * compiled table happens once per isolate (a cold start); classifying an upload batch is 500
 * lookups, given raw (mixed case, stray spaces) so normalisation is timed too. Targets: load
 * ≤ 3 ms (001's 2 ms, settled at 3 ms by the owner on 2026-12-04: parsing the JSON alone takes
 * about 2.4 ms), 500 lookups under 1 ms. Worked All's budget (FREE_TIER_BUDGET): load ≤ 4 ms.
 * Uses the real `.cache/cty.dat` (git-ignored, never committed) and skips without it.
 * Opt-in: `npm run bench`.
 */
import { describe, expect, it } from 'vitest';
import { buildCorpus, compileCountryTable, loadCompiledTable, lookup, parseCountryFile, SPECIAL_CASES } from '../src/dxcc/index.js';

const real = Object.values(import.meta.glob('../.cache/cty.dat', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>)[0];
const RUNS = 9;

/**
 * Median ms per call over `RUNS` timed blocks of `reps` calls each, after a warm-up. workerd keeps
 * its clock coarse (it doesn't advance within short synchronous work), so each block repeats the
 * work enough to span many clock steps, and the block's time is divided by `reps`.
 */
function median(fn: () => void, reps: number): number {
  fn();
  const times: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    for (let r = 0; r < reps; r++) fn();
    times.push((performance.now() - t0) / reps);
  }
  times.sort((a, b) => a - b);
  return times[RUNS >> 1]!;
}

describe.skipIf(!real)('dxcc speed (real country file)', () => {
  const file = parseCountryFile(real ?? '', { source: 'bench' });
  const json = JSON.stringify(compileCountryTable(file));
  const table = loadCompiledTable(JSON.parse(json));
  // 500 calls from the corpus, spread over its kinds, made "raw" as a log would give them.
  const corpus = buildCorpus(file, { specialCases: SPECIAL_CASES }).calls;
  const step = Math.max(1, Math.floor(corpus.length / 500));
  const calls = Array.from({ length: 500 }, (_, i) => corpus[(i * step) % corpus.length]!.call).map((c, i) => (i % 3 === 0 ? ` ${c.toLowerCase()} ` : c));

  it(`load ≤ 3 ms and 500 lookups < 1 ms (medians of ${RUNS} blocks; ${file.version?.id ?? 'no version'})`, () => {
    let load = median(() => loadCompiledTable(JSON.parse(json)), 50);
    if (load > 3) load = median(() => loadCompiledTable(JSON.parse(json)), 50); // load-sensitive: one rerun
    let resolved = 0;
    const lookups = median(() => {
      resolved = 0;
      for (const c of calls) if (lookup(table, c).kind === 'entity') resolved++;
    }, 200);
    console.log(
      `[bench] dxcc ${file.version?.id}: load ${load.toFixed(2)} ms (target 3 ms; Worked All budget 4 ms), ` +
        `500 lookups ${lookups.toFixed(3)} ms (target 1 ms); compiled ${(json.length / 1024).toFixed(0)} KB; ${resolved} of 500 resolved to an entity`,
    );
    expect(resolved).toBeGreaterThan(450);
    expect(lookups).toBeLessThan(1);
    expect(load).toBeLessThanOrEqual(3);
  });
});

describe.skipIf(!!real)('dxcc speed (no real file)', () => {
  it('skips: no .cache/cty.dat on this computer', () => console.log('[bench] .cache/cty.dat absent: dxcc benchmark skipped'));
});
