import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CountryFileError, compileCountryTable, loadCompiledTable, lookup, parseCountryFile, wpxPrefix } from './index.js';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/cty/${name}`, import.meta.url), 'utf8');
const basic = parseCountryFile(fixture('basic.dat'), { source: 'basic.dat' });

function entityOf(call: string, table = basic) {
  const r = lookup(table, call);
  return r.kind === 'entity' ? r.entity.primaryPrefix : r.kind;
}

describe('parseCountryFile', () => {
  it('reads headers, converting +W longitude to +E and inverting the UTC offset', () => {
    const de = basic.entities.find((e) => e.primaryPrefix === 'DL')!;
    expect(de).toMatchObject({ name: 'Germany', cqZone: 14, ituZone: 28, continent: 'EU', lat: 51, lon: 10, utcOffset: 1, waeOnly: false });
  });
  it('marks * entities as CQ/WAE-only and uses the primary prefix (without *) as a unique id', () => {
    const it9 = basic.entities.find((e) => e.primaryPrefix === 'IT9')!;
    expect(it9.waeOnly).toBe(true);
    const ids = basic.entities.map((e) => e.primaryPrefix);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('GM/s');
  });
  it('reads alias lists across continuation lines', () => {
    expect(entityOf('Y21ABC')).toBe('DL');
  });
  it('reads the version marker and never treats it as a callsign', () => {
    expect(basic.version).toEqual({ id: 'VER20261130', date: '2026-11-30' });
    expect(basic.exactCalls.has('VER20261130')).toBe(false);
    expect(lookup(basic, 'VER20261130').kind).not.toBe('entity');
  });
  it('rejects malformed files with the offending line number', () => {
    const expected = JSON.parse(fixture('malformed/expected.json')) as Record<string, number>;
    for (const [file, line] of Object.entries(expected)) {
      let err: unknown;
      try {
        parseCountryFile(fixture(`malformed/${file}`), { source: file });
      } catch (e) {
        err = e;
      }
      expect(err, file).toBeInstanceOf(CountryFileError);
      expect((err as CountryFileError).line, file).toBe(line);
    }
  });
  it('keeps the first occurrence of a duplicate prefix', () => {
    const dup = parseCountryFile(fixture('basic.dat') + 'Dupe:  14:  28:  EU:  1.0:  1.0:  0.0:  ZZ:\n    DL;\n', { source: 'dup' });
    expect(entityOf('DL1ABC', dup)).toBe('DL');
  });
});

describe('lookup', () => {
  it('resolves an ordinary call with zones and continent', () => {
    const r = lookup(basic, 'DL1ABC');
    expect(r).toMatchObject({ kind: 'entity', continent: 'EU', cqZone: 14, ituZone: 28, matchedBy: 'prefix', matched: 'DL' });
    expect(r.kind === 'entity' && r.entity).toMatchObject({ name: 'Germany', primaryPrefix: 'DL', waeOnly: false, dxcc: null });
  });
  it('reports WAE-only entities', () => {
    const r = lookup(basic, 'IT9ABC');
    expect(r.kind === 'entity' && r.entity.waeOnly).toBe(true);
    expect(entityOf('IW9XYZ')).toBe('IT9');
    expect(entityOf('I1ABC')).toBe('I');
  });
  it('prefers exact calls over prefixes', () => {
    expect(entityOf('GM3ZET')).toBe('GM/s');
    expect(entityOf('GM3ABC')).toBe('GM');
    expect(entityOf('R9XEU')).toBe('UA');
    expect(lookup(basic, 'GM3ZET')).toMatchObject({ matchedBy: 'exact' });
  });
  it('uses the longest matching prefix and applies alias overrides', () => {
    expect(entityOf('EA8ABC')).toBe('EA8');
    expect(entityOf('EA1ABC')).toBe('EA');
    expect(lookup(basic, 'UA0ABC')).toMatchObject({ continent: 'AS', cqZone: 19, ituZone: 34 });
    expect(lookup(basic, 'W6XYZ')).toMatchObject({ cqZone: 3, ituZone: 6, continent: 'NA' });
    const w4 = lookup(basic, 'W4ABC');
    expect(w4).toMatchObject({ cqZone: 5, ituZone: 8, lat: 35, lon: -80 });
  });
  it('lets a prefix designator decide the entity', () => {
    expect(entityOf('F/M1ABC/P')).toBe('F');
    expect(entityOf('EA8/DL1ABC')).toBe('EA8');
    expect(entityOf('DL1ABC/EA8')).toBe('EA8');
    expect(entityOf('G4ABC/P2')).toBe('P2');
    expect(entityOf('DL1ABC/VE3')).toBe('VE');
  });
  it('does not read free-text suffixes as a country (real logs: /SUB, /AWARD, /JAMBOREE, /5WQRP)', () => {
    expect(entityOf('DL5EN/R')).toBe('DL'); // rover, not Russia
    expect(entityOf('DL1ABC/PAX')).toBe('DL'); // starts with PA, but isn't a prefix
    expect(entityOf('PA6RCG/GALA')).toBe('PA');
    expect(entityOf('IT9ABC/FOO')).toBe('IT9');
    expect(entityOf('EA1SS/PAQRP')).toBe('EA');
  });
  it('lets the first of two designators decide', () => {
    expect(entityOf('IT9ABC/I/F')).toBe('I');
  });
  it('ignores suffix designators that do not change the entity', () => {
    for (const call of ['M1ABC/P', 'M1ABC/M', 'M1ABC/A', 'M1ABC/R', 'M1ABC/QRP', 'G4ABC/LH']) expect(entityOf(call), call).toBe('G');
    expect(entityOf('GM3ZET/P')).toBe('GM/s');
  });
  it('treats maritime and aeronautical mobile as no entity', () => {
    expect(lookup(basic, 'MM0XYZ/MM')).toEqual({ kind: 'none', reason: 'maritime-mobile' });
    expect(lookup(basic, 'G4ABC/AM')).toEqual({ kind: 'none', reason: 'aeronautical-mobile' });
  });
  it('applies a call-area digit to zone overrides only', () => {
    expect(lookup(basic, 'W1ABC/4')).toMatchObject({ kind: 'entity', cqZone: 5, ituZone: 8 });
    expect(lookup(basic, 'W1ABC')).toMatchObject({ cqZone: 5, ituZone: 8 });
    expect(lookup(basic, 'W1ABC/6')).toMatchObject({ cqZone: 3 });
  });
  it('reports unknown and invalid calls without throwing', () => {
    expect(lookup(basic, 'ZZ9ZZ')).toEqual({ kind: 'unknown', reason: 'no-match' });
    expect(lookup(basic, 'not a call')).toEqual({ kind: 'unknown', reason: 'invalid-callsign' });
  });
});

describe('wpxPrefix (CQ WPX rules V.C.1)', () => {
  const cases: Array<[string, string | null]> = [
    ['N8BJQ', 'N8'],
    ['WD8ABC', 'WD8'],
    ['OE25ABC', 'OE25'],
    ['LY1000X', 'LY1000'],
    ['2E0ABC', '2E0'],
    ['9A2AA', '9A2'],
    ['N8BJQ/W1', 'W1'],
    ['EA8/DL1ABC', 'EA8'],
    ['PA/N8BJQ', 'PA0'],
    ['F/M1ABC', 'F0'],
    ['XEFTJW', 'XE0'],
    ['RAEM', 'RA0'],
    ['N8BJQ/P', 'N8'],
    ['N8BJQ/M', 'N8'],
    ['N8BJQ/MM', 'N8'],
    ['N8BJQ/AM', 'N8'],
    ['N8BJQ/A', 'N8'],
    ['N8BJQ/E', 'N8'],
    ['N8BJQ/J', 'N8'],
    ['N8BJQ/QRP', 'N8'],
    ['N8BJQ/3', 'N3'],
    ['N8BJQ/R', 'N8'],
    ['KH6XX/W0', 'W0'],
    ['IT9MRM/SUB', 'IT9'],
    ['IQ8GT/AWARD', 'IQ8'],
    ['IQ8TJ/DX80', 'IQ8'],
    ['UT6HN/QRP4W', 'UT6'],
    ['IK8NKQ/I/RM', 'I0'],
    ['', null],
    ['@@', null],
  ];
  it.each(cases)('%s → %s', (call, expected) => {
    expect(wpxPrefix(call)).toBe(expected);
  });
});

describe('compiled tables', () => {
  it('compile is deterministic and tagged', () => {
    const a = JSON.stringify(compileCountryTable(basic));
    const b = JSON.stringify(compileCountryTable(parseCountryFile(fixture('basic.dat'), { source: 'again' })));
    expect(a).toBe(b);
    expect(compileCountryTable(basic).format).toBe('radio-kit/cty-compiled@1');
  });
  it('rejects other formats', () => {
    expect(() => loadCompiledTable({ format: 'other' } as never)).toThrow();
  });
  it('gives identical lookups to the parsed file (property)', () => {
    const compiled = loadCompiledTable(JSON.parse(JSON.stringify(compileCountryTable(basic))));
    const prefixes = ['DL', 'G', 'GM', 'MM', 'IT9', 'I', 'F', 'EA8', 'EA', 'PA', 'R', 'UA', 'UA0', 'R9', 'PY', 'P2', 'W', 'W4', 'W6', 'VE', 'VE3', 'ZZ', 'Q'];
    const call = fc
      .tuple(
        fc.constantFrom(...prefixes),
        fc.integer({ min: 0, max: 9 }),
        fc.stringMatching(/^[A-Z]{1,3}$/),
        fc.constantFrom('', '/P', '/MM', '/4', 'F/', 'EA8/'),
      )
      .map(([p, d, s, x]) => (x.endsWith('/') ? `${x}${p}${d}${s}` : `${p}${d}${s}${x}`));
    fc.assert(
      fc.property(call, (c) => {
        expect(lookup(compiled, c)).toEqual(lookup(basic, c));
      }),
      { numRuns: 500 },
    );
  });
});
