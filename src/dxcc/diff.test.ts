/** 001 T035 (pulled forward by Worked All 003 T007): `diffCountryFiles`. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileCountryTable, diffCountryFiles, loadCompiledTable, lookup, mergeDiffs, parseCountryFile } from './index.js';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/cty/${name}`, import.meta.url), 'utf8');
const older = parseCountryFile(fixture('basic.dat'), { source: 'basic.dat' });
const newer = parseCountryFile(fixture('basic-newer.dat'), { source: 'basic-newer.dat' });

describe('diffCountryFiles', () => {
  const d = diffCountryFiles(older, newer);

  it('names the versions compared', () => {
    expect(d.from).toBe('2026-11-30');
    expect(d.to).toBe('2027-01-15');
  });

  it('lists entities added, removed and changed, keyed by primary prefix (not by index)', () => {
    expect(d.entitiesAdded).toEqual([{ primaryPrefix: 'Z6', name: 'Kosovo' }]);
    expect(d.entitiesRemoved).toEqual([{ primaryPrefix: 'IT9', name: 'Sicily' }]);
    // Removing Sicily shifts every later entity's index; none of them must show as changed.
    expect(d.entitiesChanged).toEqual([{ primaryPrefix: 'PA', name: 'Netherlands', changes: { ituZone: { from: 27, to: 28 } } }]);
  });

  it('lists prefixes and exact calls added, removed and changed', () => {
    expect(d.prefixesAdded).toEqual(['R9X', 'Z6']);
    expect(d.prefixesRemoved).toEqual(['IT9', 'IW9']);
    expect(d.prefixesChanged).toEqual([]);
    expect(d.exactAdded).toEqual(['G4XYZ']);
    expect(d.exactRemoved).toEqual(['MM0ZET']);
    expect(d.exactChanged).toEqual([]);
  });

  it('lists continent moves: a new longer prefix that captures calls from another continent, and calls that matched nothing before', () => {
    expect(d.continentMoves).toEqual([
      { match: 'R9X', kind: 'prefix', fromContinent: 'AS', toContinent: 'EU', fromEntity: 'UA9', toEntity: 'UA' },
      { match: 'Z6', kind: 'prefix', fromContinent: null, toContinent: 'EU', fromEntity: null, toEntity: 'Z6' },
    ]);
  });

  it('lists every prefix and exact call whose resolution (entity, continent or zones) changed', () => {
    expect(d.affectedPrefixes).toEqual(['IT9', 'IW9', 'PA', 'PB', 'R9X', 'Z6']);
    expect(d.affectedExact).toEqual(['G4XYZ', 'MM0ZET']);
  });

  it('can be computed in sections and merged to the same result', () => {
    const parts = [diffCountryFiles(older, newer, { sections: ['entities', 'prefixes'] }), diffCountryFiles(older, newer, { sections: ['exact'] })];
    expect(parts[0]!.exactAdded).toEqual([]);
    expect(parts[1]!.prefixesAdded).toEqual([]);
    expect(mergeDiffs(parts)).toEqual(d);
    expect(mergeDiffs([parts[1]!, parts[0]!])).toEqual(d);
  });

  it('detects an exact call moved between entities on different continents', () => {
    const a = parseCountryFile('England: 14: 27: EU: 52.77: 1.47: 0.0: G:\n    G,M,=M0ABC;\nCanary Islands: 33: 36: AF: 28.32: 15.85: 0.0: EA8:\n    EA8;\n', {
      source: 'a',
    });
    const b = parseCountryFile('England: 14: 27: EU: 52.77: 1.47: 0.0: G:\n    G,M;\nCanary Islands: 33: 36: AF: 28.32: 15.85: 0.0: EA8:\n    EA8,=M0ABC;\n', {
      source: 'b',
    });
    const x = diffCountryFiles(a, b);
    expect(x.exactChanged).toEqual(['M0ABC']);
    expect(x.continentMoves).toEqual([{ match: 'M0ABC', kind: 'exact', fromContinent: 'EU', toContinent: 'AF', fromEntity: 'G', toEntity: 'EA8' }]);
  });

  it('detects a prefix whose continent override changes', () => {
    const a = parseCountryFile('Asiatic Russia: 17: 30: AS: 55.88: -84.08: -7.0: UA9:\n    UA9,UA0;\n', { source: 'a' });
    const b = parseCountryFile('Asiatic Russia: 17: 30: AS: 55.88: -84.08: -7.0: UA9:\n    UA9,UA0{EU};\n', { source: 'b' });
    const x = diffCountryFiles(a, b);
    expect(x.prefixesChanged).toEqual(['UA0']);
    expect(x.continentMoves).toEqual([{ match: 'UA0', kind: 'prefix', fromContinent: 'AS', toContinent: 'EU', fromEntity: 'UA9', toEntity: 'UA9' }]);
  });

  it('reports a name change and is empty for identical files', () => {
    const renamed = parseCountryFile(fixture('basic.dat').replace('Germany:                 ', 'Fed. Rep. of Germany:    '), { source: 'r' });
    expect(diffCountryFiles(older, renamed).entitiesChanged).toEqual([
      { primaryPrefix: 'DL', name: 'Fed. Rep. of Germany', changes: { name: { from: 'Germany', to: 'Fed. Rep. of Germany' } } },
    ]);
    const same = diffCountryFiles(older, older);
    expect(
      [
        same.entitiesAdded,
        same.entitiesRemoved,
        same.entitiesChanged,
        same.prefixesAdded,
        same.prefixesRemoved,
        same.prefixesChanged,
        same.exactAdded,
        same.exactRemoved,
        same.exactChanged,
        same.continentMoves,
        same.affectedPrefixes,
        same.affectedExact,
      ].every((l) => l.length === 0),
    ).toBe(true);
  });

  it('works on loaded and on raw compiled tables, in any combination, with the same result', () => {
    expect(diffCountryFiles(loadCompiledTable(compileCountryTable(older)), loadCompiledTable(compileCountryTable(newer)))).toEqual(d);
    const ca = JSON.parse(JSON.stringify(compileCountryTable(older)));
    const cb = JSON.parse(JSON.stringify(compileCountryTable(newer)));
    expect(diffCountryFiles(ca, cb)).toEqual(d);
    expect(diffCountryFiles(older, cb)).toEqual(d);
  });

  it('agrees with lookup: every call whose result changes starts with an affected prefix or is an affected exact call', () => {
    const calls = ['R9XAC', 'R9AB', 'IT9ABC', 'IW9XYZ', 'I2ABC', 'PA3ABC', 'PB1X', 'Z61AB', 'G4XYZ', 'MM0ZET', 'GM3ZET', 'DL1ABC', 'UA0AB'];
    for (const c of calls) {
      const a = lookup(older, c);
      const b = lookup(newer, c);
      const changed = JSON.stringify(a) !== JSON.stringify(b);
      const flagged = d.affectedExact.includes(c) || d.affectedPrefixes.some((p) => c.startsWith(p));
      if (changed) expect(flagged, c).toBe(true);
    }
  });
});
