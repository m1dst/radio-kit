/**
 * Worked All 020 (001 FR-025, SC-003; research R9, D11): the lookup against the country file itself.
 * Every alias prefix (with a suffix no longer alias matches) and every exact call must resolve to
 * the file's own entry; the special cases to their recorded results. The synthetic fixture always;
 * the real file (`.cache/cty.dat`, git-ignored, never committed) when present.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildCorpus, parseCountryFile, runCorpus, SPECIAL_CASES } from './index.js';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const SYNTHETIC = here('../../fixtures/cty/basic.dat');
const REAL = here('../../.cache/cty.dat');

describe('the reference corpus on the synthetic fixture', () => {
  const file = parseCountryFile(readFileSync(SYNTHETIC, 'utf8'), { source: 'basic.dat' });

  it('has one call per alias prefix and per exact call, each with the file’s own expectation', () => {
    const corpus = buildCorpus(file);
    const aliases = corpus.calls.filter((c) => c.kind === 'alias');
    const exact = corpus.calls.filter((c) => c.kind === 'exact');
    expect(aliases.length + corpus.skipped.coveredByLonger.length + corpus.skipped.notCallsigns.filter((s) => s.startsWith('alias:')).length).toBe(
      file.aliases.size,
    );
    expect(exact.length + corpus.skipped.notCallsigns.filter((s) => s.startsWith('exact:')).length).toBe(file.exactCalls.size);
    for (const c of aliases) expect(c.call.startsWith(c.source)).toBe(true);
    // Expectations come from the file, overrides included.
    const de = aliases.find((c) => c.source === 'DL')!;
    expect(de.expected).toMatchObject({ primaryPrefix: 'DL', continent: 'EU' });
  });

  it('resolves 100%, special cases included', () => {
    const corpus = buildCorpus(file, { specialCases: SPECIAL_CASES });
    const report = runCorpus(file, corpus);
    expect(report.disagreements, JSON.stringify(report.disagreements.slice(0, 5))).toEqual([]);
    expect(report.agreed).toBe(corpus.calls.length);
    expect(corpus.calls.filter((c) => c.kind === 'special').length).toBeGreaterThan(5);
  });

  it('names a call whose answer is wrong (self-check)', () => {
    const corpus = buildCorpus(file);
    const target = corpus.calls.find((c) => c.kind === 'alias' && c.source === 'PA')!;
    // Point PA's alias at another entity after the expectations were built.
    const broken = { ...file, aliases: new Map(file.aliases) };
    broken.aliases.set('PA', { entity: file.aliases.get('DL')!.entity, overrides: {} });
    const report = runCorpus(broken, corpus);
    expect(report.disagreements).toEqual([expect.objectContaining({ call: target.call, kind: 'alias' })]);
    expect(report.disagreements[0]!.actual).toMatch(/DL/);
  });

  it('extra calls are reported, never counted as disagreements', () => {
    const corpus = buildCorpus(file, { extraCalls: ['DL9XYZ', 'not a call'] });
    const report = runCorpus(file, corpus);
    expect(report.extra.map((e) => e.call)).toEqual(['DL9XYZ', 'not a call']);
    expect(report.disagreements).toEqual([]);
  });
});

describe('the reference corpus on the real file', () => {
  const present = existsSync(REAL);
  it.skipIf(!present)('every entry of the real file resolves to itself: 100%, at least 2,000 calls', () => {
    const file = parseCountryFile(readFileSync(REAL, 'utf8'), { source: 'cty.dat' });
    const corpus = buildCorpus(file, { specialCases: SPECIAL_CASES });
    const report = runCorpus(file, corpus);
    console.log(
      `[corpus] ${file.version?.id ?? 'no version'}: ${report.counts.alias} alias, ${report.counts.exact} exact, ${report.counts.special} special calls; ` +
        `skipped ${corpus.skipped.coveredByLonger.length} covered by longer aliases, ${corpus.skipped.notCallsigns.length} not callsigns, ${corpus.skipped.notApplicable.length} special cases not applicable; ` +
        `agreement ${report.agreed}/${corpus.calls.length}`,
    );
    expect(report.disagreements, JSON.stringify(report.disagreements.slice(0, 10), null, 1)).toEqual([]);
    expect(corpus.calls.length).toBeGreaterThanOrEqual(2000);
  });
  if (!present) it('skips the real file (no .cache/cty.dat on this computer)', () => console.log('[corpus] .cache/cty.dat absent: real-file run skipped'));
});
