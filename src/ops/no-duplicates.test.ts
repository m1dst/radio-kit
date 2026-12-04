/**
 * Worked All 018 T014 (FR-009; 001 T085): a product carries no second copy of a kit file or of a
 * function the kit exports. A synthetic kit and product, in a temporary folder.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { duplicateProblems, normaliseCode } from './no-duplicates.js';

const root = mkdtempSync(join(tmpdir(), 'kit-dupes-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function tree(base: string, files: Record<string, string>): string[] {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(base, p)), { recursive: true });
    writeFileSync(join(base, p), text);
  }
  return Object.keys(files);
}

const kitRoot = join(root, 'kit');
tree(kitRoot, {
  'src/ham/band.ts': `/** Bands. */\nexport function bandOf(mhz: number): string {\n  return mhz < 10 ? 'low' : 'high';\n}\n\nfunction helper() {\n  return 1;\n}\n`,
  'src/ham/call.ts': `export const normaliseCall = (raw: string): string => raw.trim().toUpperCase();\n`,
  'src/ham/call.test.ts': `export function testOnly() { return 'x'; }\n`,
});

const productRoot = join(root, 'product');
const files = tree(productRoot, {
  // A copied file: comments and spacing differ, the code doesn't.
  'lib/band.ts': `// my copy\nexport function bandOf(mhz: number): string { return mhz < 10 ? 'low' : 'high' }\n\nfunction helper() { return 1 }\n`,
  // A copied exported function inside another file.
  'lib/util.ts': `import x from 'y';\n\nexport const normaliseCall = (raw: string): string =>\n  raw.trim().toUpperCase();\n\nexport function own() { return 2; }\n`,
  // Same name, different body: not a copy.
  'lib/other.ts': `export function bandOf(mhz: number): string {\n  return mhz > 100 ? 'uhf' : 'hf';\n}\n`,
  // An unexported kit helper with the same body: not an export, not a copy.
  'lib/h.ts': `function helper() { return 1; }\nexport const h = helper;\n`,
  // Tests and node_modules are skipped.
  'lib/band.test.ts': `export function bandOf(mhz: number): string { return mhz < 10 ? 'low' : 'high'; }\n`,
  'node_modules/z/band.ts': `export function bandOf(mhz: number): string { return mhz < 10 ? 'low' : 'high'; }\n`,
});

describe('no duplicates', () => {
  it('normalises away comments and layout, not code', () => {
    expect(normaliseCode('a  =\n 1; // c\n/* d */ b')).toBe(normaliseCode('a = 1; b'));
    expect(normaliseCode('a = 1')).not.toBe(normaliseCode('a = 2'));
  });

  it('finds a copied file and a copied exported function, and nothing else', () => {
    const found = duplicateProblems({ kitRoot, productRoot, productFiles: files });
    expect(found).toEqual([
      { kind: 'file', productPath: 'lib/band.ts', kitPath: 'src/ham/band.ts' },
      { kind: 'function', productPath: 'lib/util.ts', kitPath: 'src/ham/call.ts', name: 'normaliseCall' },
    ]);
  });

  it('skips allowed paths and allowed functions, each with a reason', () => {
    const found = duplicateProblems({
      kitRoot,
      productRoot,
      productFiles: files,
      allowed: [
        { path: 'lib/band.ts', reason: 'a synthetic adapter' },
        { path: 'lib/util.ts', name: 'normaliseCall', reason: 'a synthetic wrapper' },
      ],
    });
    expect(found).toEqual([]);
  });

  it('refuses an allowed entry without a reason', () => {
    expect(() => duplicateProblems({ kitRoot, productRoot, productFiles: files, allowed: [{ path: 'lib/band.ts', reason: '' }] })).toThrow(/reason/);
  });
});

describe('check-no-duplicates command', () => {
  it('prints each copy and exits 1; exits 0 when the copies are allowed', async () => {
    const { main } = await import('./check-no-duplicates.js');
    const lines: string[] = [];
    const say = (l: string) => lines.push(l);
    expect(main([], productRoot, say, say, kitRoot, files)).toBe(1);
    expect(lines.join('\n')).toMatch(
      /✗ lib\/band\.ts duplicates radio-kit src\/ham\/band\.ts[\s\S]*✗ lib\/util\.ts#normaliseCall duplicates radio-kit src\/ham\/call\.ts#normaliseCall/,
    );
    writeFileSync(
      join(productRoot, 'allowed.json'),
      JSON.stringify([
        { path: 'lib/band.ts', reason: 'synthetic' },
        { path: 'lib/util.ts', name: 'normaliseCall', reason: 'synthetic' },
      ]),
    );
    lines.length = 0;
    expect(main(['--allowed', 'allowed.json'], productRoot, say, say, kitRoot, files)).toBe(0);
    expect(lines.join('\n')).toMatch(/✓ no copies of radio-kit code .*2 allowed adapter/);
  });
});
