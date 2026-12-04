/**
 * Worked All 020 (owner decision 2026-12-04): a compiled table loads as a read-only view over the
 * parsed JSON instead of copying every prefix into a Map. It must behave exactly like the maps the
 * parser builds, and every lookup must give the same answer (the corpus, through the view).
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildCorpus, compileCountryTable, loadCompiledTable, parseCountryFile, runCorpus, SPECIAL_CASES } from './index.js';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const files = [here('../../fixtures/cty/basic.dat'), here('../../.cache/cty.dat')].filter((f) => existsSync(f));

describe.each(files.map((f) => [f.endsWith('basic.dat') ? 'synthetic' : 'real', f]))('the compiled table as a view (%s file)', (_kind, path) => {
  const file = parseCountryFile(readFileSync(path, 'utf8'), { source: 'view' });
  const table = loadCompiledTable(JSON.parse(JSON.stringify(compileCountryTable(file))));

  it('has the same keys, sizes and entries as the parsed maps', () => {
    for (const [view, map] of [
      [table.aliases, file.aliases],
      [table.exactCalls, file.exactCalls],
    ] as const) {
      expect(view.size).toBe(map.size);
      expect([...view.keys()].sort()).toEqual([...map.keys()].sort());
      for (const [k, a] of map) {
        expect(view.has(k)).toBe(true);
        expect(view.get(k)).toEqual(a);
      }
      expect(Object.fromEntries(view)).toEqual(Object.fromEntries(map));
      let n = 0;
      view.forEach(() => n++);
      expect(n).toBe(map.size);
      expect([...view.values()]).toHaveLength(map.size);
    }
    expect(table.aliases.has('NOSUCHPREFIX')).toBe(false);
    expect(table.aliases.get('__proto__')).toBeUndefined();
    expect(table.aliases.has('toString')).toBe(false);
  });

  it('gives every corpus call the same answer as the parsed file', () => {
    const corpus = buildCorpus(file, { specialCases: SPECIAL_CASES });
    const viaView = runCorpus(table, corpus);
    expect(viaView.disagreements).toEqual([]);
    expect(viaView.agreed).toBe(runCorpus(file, corpus).agreed);
  });

  it('shares no mutable state between lookups', () => {
    const k = [...table.aliases.keys()][0]!;
    const a = table.aliases.get(k)!;
    expect(table.aliases.get(k)).not.toBe(a);
    expect(
      Object.isFrozen(table.aliases.get([...table.aliases.keys()].find((x) => !Object.keys(table.aliases.get(x)!.overrides).length) ?? k)!.overrides),
    ).toBe(true);
  });
});
