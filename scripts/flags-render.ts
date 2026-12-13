/**
 * `npm run flags:render` (Worked All 028 T006): rasterises flag-icons' 4:3 designs to 32 × 24 PNGs
 * in `src/flags/png/` for every flag the table uses, plus the placeholder, and removes pictures no
 * longer used. resvg renders the same bytes on every machine, so a second run changes nothing. The
 * placeholder is drawn from our own `placeholder.svg` (flag-icons' `xx` is too faint at this size).
 * Also copies flag-icons' licence beside the pictures.
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { ENTITY_FLAGS, PLACEHOLDER_FLAG } from '../src/flags/index.js';
import { isProgram } from '../src/ops/program.js';

const require = createRequire(import.meta.url);
const ICONS = dirname(require.resolve('flag-icons/package.json'));
const OUT = fileURLToPath(new URL('../src/flags/png/', import.meta.url));
const PLACEHOLDER_SVG = fileURLToPath(new URL('../src/flags/placeholder.svg', import.meta.url));
const WIDTH = 32;

export function main(log = console.log): number {
  const codes = [...new Set([...Object.values(ENTITY_FLAGS).map((r) => r.flag), PLACEHOLDER_FLAG])].sort();
  mkdirSync(OUT, { recursive: true });
  for (const code of codes) {
    const svg = readFileSync(code === PLACEHOLDER_FLAG ? PLACEHOLDER_SVG : join(ICONS, 'flags', '4x3', `${code}.svg`));
    const png = new Resvg(svg, { fitTo: { mode: 'width', value: WIDTH }, font: { loadSystemFonts: false } }).render().asPng();
    writeFileSync(join(OUT, `${code}.png`), png);
  }
  const keep = new Set(codes.map((c) => `${c}.png`));
  const removed = readdirSync(OUT).filter((f) => f.endsWith('.png') && !keep.has(f));
  for (const f of removed) rmSync(join(OUT, f));
  copyFileSync(join(ICONS, 'LICENSE'), fileURLToPath(new URL('../src/flags/LICENSE-flag-icons.txt', import.meta.url)));
  log(`✓ ${codes.length} flags rendered at ${WIDTH} × 24${removed.length ? `; removed ${removed.join(', ')}` : ''}`);
  return 0;
}

if (isProgram(process.argv[1], import.meta.url)) process.exitCode = main();
