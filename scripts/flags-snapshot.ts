/**
 * `npm run flags:snapshot -- <cty.dat>` (Worked All 028 T003): writes the entity list of an AD1C
 * country file to `src/flags/entities.snapshot.json`, which the flags tests check the table
 * against. The file itself isn't committed; only each entity's primary prefix, name and DXCC number.
 * Exit 0 on success, 2 for a missing or unreadable file.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseCountryFile } from '../src/dxcc/index.js';
import { isProgram } from '../src/ops/program.js';

const OUT = fileURLToPath(new URL('../src/flags/entities.snapshot.json', import.meta.url));

export interface EntitySnapshot {
  source: string;
  date: string;
  entities: { prefix: string; name: string; dxcc: number | null }[];
}

export function snapshotOf(text: string, source: string): EntitySnapshot {
  const file = parseCountryFile(text, { source });
  return {
    source: 'AD1C country file (www.country-files.com), entity list only',
    date: file.version?.date ?? 'unknown',
    entities: file.entities
      .map((e) => ({ prefix: e.primaryPrefix, name: e.name, dxcc: e.dxcc }))
      .sort((a, b) => (a.prefix < b.prefix ? -1 : a.prefix > b.prefix ? 1 : 0)),
  };
}

export function main(argv: string[], log = console.log, err = console.error): number {
  const path = argv[0];
  if (!path) {
    err('Usage: npm run flags:snapshot -- <cty.dat>');
    return 2;
  }
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    err(`✗ can't read ${path}`);
    return 2;
  }
  const snap = snapshotOf(text, path);
  writeFileSync(OUT, `${JSON.stringify(snap, null, 2)}\n`);
  log(`✓ ${snap.entities.length} entities from the ${snap.date} file → src/flags/entities.snapshot.json`);
  return 0;
}

if (isProgram(process.argv[1], import.meta.url)) process.exitCode = main(process.argv.slice(2));
