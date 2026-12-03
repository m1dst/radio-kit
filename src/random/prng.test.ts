/**
 * The seeded PRNG (Worked All 011 T002; re-derived from War Machines' game-engine `prng.ts`,
 * whose pinned reference sequence is the cross-platform guard here too).
 */
import { describe, expect, it } from 'vitest';
import { cyrb128, Prng } from './index.js';

describe('Prng', () => {
  it("matches War Machines' pinned reference sequence for 'war-machines'", () => {
    const p = new Prng('war-machines');
    expect(Array.from({ length: 4 }, () => p.nextUint32())).toEqual([3889679457, 1963856781, 1857022067, 2331524593]);
  });

  it('is deterministic per seed and differs across seeds', () => {
    const a = new Prng('seed-a');
    const b = new Prng('seed-a');
    const c = new Prng('seed-b');
    const sa = Array.from({ length: 8 }, () => a.nextUint32());
    expect(Array.from({ length: 8 }, () => b.nextUint32())).toEqual(sa);
    expect(Array.from({ length: 8 }, () => c.nextUint32())).not.toEqual(sa);
  });

  it('gives unbiased integers in range and refuses a bad bound', () => {
    const p = new Prng('dist');
    const counts = new Array<number>(7).fill(0);
    for (let i = 0; i < 70_000; i++) counts[p.nextInt(7)]!++;
    for (const n of counts) expect(Math.abs(n - 10_000)).toBeLessThan(500);
    expect(() => p.nextInt(0)).toThrow(RangeError);
    expect(() => p.nextInt(1.5)).toThrow(RangeError);
  });

  it('shuffles in place, the same way every time, keeping every item', () => {
    const items = Array.from({ length: 34 }, (_, i) => String(i));
    const a = new Prng('card').shuffle([...items]);
    const b = new Prng('card').shuffle([...items]);
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual([...items].sort());
    expect(a).not.toEqual(items);
  });

  it('cyrb128 gives four unsigned 32-bit words', () => {
    const h = cyrb128('worked-all');
    expect(h).toHaveLength(4);
    for (const w of h) expect(Number.isInteger(w) && w >= 0 && w < 2 ** 32).toBe(true);
    expect(cyrb128('worked-all')).toEqual(h);
  });
});
