/** Worked All 020 T006: `npm run corpus` on the synthetic fixture, a broken file and extra calls. */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { main } from '../scripts/corpus.js';

const FIXTURE = fileURLToPath(new URL('../fixtures/cty/basic.dat', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'kit-corpus-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(argv: string[]) {
  const lines: string[] = [];
  const code = main(
    argv,
    (l) => lines.push(l),
    (l) => lines.push(l),
  );
  return { code, out: lines.join('\n') };
}

describe('npm run corpus', () => {
  it('reports the version, the calls by kind and 100% agreement; writes nothing', () => {
    const before = readdirSync(dir);
    const r = run(['--cty', FIXTURE]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^version .*; 16 entities$/m);
    expect(r.out).toMatch(/^calls: \d+ alias, \d+ exact, \d+ special$/m);
    expect(r.out).toMatch(/^agreement: (\d+)\/\1 \(100\.0%\)$/m);
    expect(readdirSync(dir)).toEqual(before);
  });

  it('exits 2 for a missing or broken file', () => {
    expect(run(['--cty', join(dir, 'missing.dat')]).code).toBe(2);
    const bad = join(dir, 'bad.dat');
    writeFileSync(bad, 'Nowhere: 99: 99: XX: 0: 0: 0: NW:\n  NW;\n');
    const r = run(['--cty', bad]);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/isn't a valid country file/);
    expect(run([]).code).toBe(2);
  });

  it('reports extra calls without counting them as disagreements', () => {
    const extra = join(dir, 'extra.txt');
    writeFileSync(extra, 'DL9XYZ\nG4ABC\n');
    const r = run(['--cty', FIXTURE, '--extra', extra]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/, 2 extra$/m);
    expect(r.out).toMatch(/extra DL9XYZ: DL /);
  });
});
