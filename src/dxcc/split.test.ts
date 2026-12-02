/** Splitting and merging a country file gives the same compiled table as the whole file. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileCountryTable, loadCompiledTable, lookup, mergeCompiledTables, parseCountryFile, splitCountryFile } from './index.js';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/cty/${name}`, import.meta.url), 'utf8');
const compileText = (t: string) => compileCountryTable(parseCountryFile(t, { source: 's' }));

describe('splitCountryFile and mergeCompiledTables', () => {
  // toEqual ignores the key order of the records, which is the only thing a merge may change.
  for (const name of ['basic.dat', 'basic-newer.dat']) {
    for (const parts of [1, 2, 3, 5]) {
      it(`${name} in ${parts} parts merges to the whole-file table`, () => {
        const text = fixture(name);
        const pieces = splitCountryFile(text, parts);
        expect(pieces.join('')).toBe(text);
        const merged = mergeCompiledTables(pieces.map(compileText));
        expect(merged).toEqual(compileText(text));
        // Same lookups as the whole file.
        const whole = loadCompiledTable(compileText(text));
        const m = loadCompiledTable(merged);
        for (const call of ['DL1ABC', 'G4XYZ', 'R9XAC', 'IT9ABC', 'Z61AB', 'W6ABC', 'UA0AB', 'GM3ZET', 'VE3ABC'])
          expect(lookup(m, call), call).toEqual(lookup(whole, call));
      });
    }
  }

  it('cuts only at entity headers, so every part parses on its own', () => {
    const pieces = splitCountryFile(fixture('basic.dat'), 4);
    expect(pieces.length).toBeGreaterThan(1);
    for (const p of pieces) expect(() => parseCountryFile(p, { source: 'p' })).not.toThrow();
  });

  it('keeps the first occurrence of a prefix or exact call, as a whole-file parse does', () => {
    const text = 'A: 1: 1: EU: 0: 0: 0: AA:\n    AA,=AA1X;\nB: 2: 2: AS: 0: 0: 0: BB:\n    BB,AA,=AA1X;\n';
    const pieces = splitCountryFile(text, 2);
    expect(pieces).toHaveLength(2);
    expect(mergeCompiledTables(pieces.map(compileText))).toEqual(compileText(text));
  });
});
