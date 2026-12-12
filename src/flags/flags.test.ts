import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCountryFile } from '../dxcc/index.js';
import { inspectRaster } from '../image/index.js';
import { ENTITY_FLAGS, flagForCallsign, flagForEntity, unmappedEntities } from './index.js';
import snapshot from './entities.snapshot.json' with { type: 'json' };

const png = (code: string) => fileURLToPath(new URL(`./png/${code}.png`, import.meta.url));
const pngDir = fileURLToPath(new URL('./png/', import.meta.url));

describe('the flag table (Worked All 028)', () => {
  it('has a row for every entity in the country file snapshot', () => {
    const missing = snapshot.entities.filter((e) => !ENTITY_FLAGS[e.prefix]).map((e) => `${e.prefix} ${e.name}`);
    expect(missing).toEqual([]);
  });

  it('has no row for a prefix the snapshot lacks', () => {
    const known = new Set(snapshot.entities.map((e) => e.prefix));
    expect(Object.keys(ENTITY_FLAGS).filter((p) => !known.has(p))).toEqual([]);
  });

  it('has a picture for every flag it names, and no unused picture', () => {
    const used = new Set(Object.values(ENTITY_FLAGS).map((r) => r.flag));
    used.add('xx');
    expect([...used].filter((c) => !existsSync(png(c)))).toEqual([]);
    const files = readdirSync(pngDir)
      .filter((f) => f.endsWith('.png'))
      .map((f) => f.slice(0, -4));
    expect(files.filter((c) => !used.has(c))).toEqual([]);
  });

  it('every picture is a single 32 × 24 PNG with nothing else in it', () => {
    for (const f of readdirSync(pngDir).filter((n) => n.endsWith('.png'))) {
      const r = inspectRaster(new Uint8Array(readFileSync(pngDir + f)));
      expect(r, f).toMatchObject({ ok: true, type: 'image/png', width: 32, height: 24 });
    }
  });

  it('gives a reason for the placeholder, and for every shared flag but its own entity', () => {
    for (const [prefix, r] of Object.entries(ENTITY_FLAGS)) {
      if (r.why !== undefined) expect(r.why.trim(), prefix).not.toBe('');
      if (r.flag === 'xx') expect(r.why, prefix).toBeTruthy();
    }
    const byFlag = new Map<string, string[]>();
    for (const [prefix, r] of Object.entries(ENTITY_FLAGS)) if (!r.why) byFlag.set(r.flag, [...(byFlag.get(r.flag) ?? []), prefix]);
    expect([...byFlag].filter(([, ps]) => ps.length > 1)).toEqual([]);
  });

  it('uses only lower-case flag codes', () => {
    for (const r of Object.values(ENTITY_FLAGS)) expect(r.flag).toMatch(/^[a-z]{2}(-[a-z]{2,3})?$/);
  });
});

describe('flagForEntity', () => {
  it.each([
    ['G', 'gb-eng'],
    ['GM', 'gb-sct'],
    ['GW', 'gb-wls'],
    ['GI', 'gb'],
    ['EI', 'ie'],
    ['CU', 'pt'],
    ['IT9', 'it'],
    ['GM/s', 'gb-sct'],
    ['4U1V', 'un'],
    ['CE9', 'xx'],
    ['ZZZ', 'xx'],
  ])('%s → %s', (prefix, flag) => {
    expect(flagForEntity(prefix)).toBe(flag);
  });

  it('records the owner’s choice for Northern Ireland', () => {
    expect(ENTITY_FLAGS.GI?.why).toMatch(/owner/i);
  });
});

const fixture = parseCountryFile(readFileSync(fileURLToPath(new URL('../../fixtures/cty/basic.dat', import.meta.url)), 'utf8'), { source: 'basic.dat' });

describe('flagForCallsign', () => {
  it('gives the flag of the callsign’s entity', () => {
    const g = fixture.entities.find((e) => e.primaryPrefix === 'G');
    if (!g) throw new Error('fixture lacks England');
    expect(flagForCallsign(fixture, 'G4TST')).toBe('gb-eng');
  });

  it('gives null for a maritime mobile or an invalid callsign', () => {
    expect(flagForCallsign(fixture, 'G4TST/MM')).toBeNull();
    expect(flagForCallsign(fixture, '!!!')).toBeNull();
  });
});

describe('unmappedEntities', () => {
  it('lists entities with no row, sorted', () => {
    const table = { ...fixture, entities: [...fixture.entities, { ...fixture.entities[0]!, primaryPrefix: 'QQ9', name: 'New Place' }] };
    expect(unmappedEntities(table)).toEqual(['QQ9']);
  });
});
