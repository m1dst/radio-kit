/**
 * `npm run corpus -- --cty <file> [--extra <calls.txt>] [--json]` (Worked All 020; 001 T046): runs
 * the reference corpus against a country file and prints its version, the calls by kind and the
 * agreement. Writes nothing. Exit 0 at 100%, 1 on any disagreement, 2 for a missing or unreadable
 * file. `--extra` adds a private list of calls (one per line), reported but never required to agree.
 */
import { readFileSync } from 'node:fs';
import { buildCorpus, CountryFileError, parseCountryFile, runCorpus, SPECIAL_CASES } from '../src/dxcc/index.js';
import { isProgram } from '../src/ops/program.js';

export function main(argv: string[], log = console.log, err = console.error): number {
  const arg = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const cty = arg('cty');
  if (!cty) {
    err('Usage: npm run corpus -- --cty <file> [--extra <calls.txt>] [--json]');
    return 2;
  }
  let text: string;
  try {
    text = readFileSync(cty, 'utf8');
  } catch {
    err(`✗ can't read ${cty}`);
    return 2;
  }
  let file;
  try {
    file = parseCountryFile(text, { source: cty });
  } catch (e) {
    err(`✗ ${cty} isn't a valid country file${e instanceof CountryFileError ? ` (line ${e.line}: ${e.message})` : ''}`);
    return 2;
  }
  const extraPath = arg('extra');
  const extraCalls = extraPath
    ? readFileSync(extraPath, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [];
  const corpus = buildCorpus(file, { specialCases: SPECIAL_CASES, extraCalls });
  const report = runCorpus(file, corpus);
  const checked = corpus.calls.length - report.counts.extra;
  if (argv.includes('--json')) log(JSON.stringify({ ...report, skipped: corpus.skipped }, null, 2));
  else {
    log(`version ${file.version ? `${file.version.id} (${file.version.date})` : 'unknown'}; ${file.entities.length} entities`);
    log(
      `calls: ${report.counts.alias} alias, ${report.counts.exact} exact, ${report.counts.special} special${report.counts.extra ? `, ${report.counts.extra} extra` : ''}`,
    );
    log(
      `skipped: ${corpus.skipped.coveredByLonger.length} covered by longer aliases, ${corpus.skipped.notCallsigns.length} not callsigns, ${corpus.skipped.notApplicable.length} special cases not applicable`,
    );
    log(`agreement: ${report.agreed}/${checked} (${checked ? ((100 * report.agreed) / checked).toFixed(1) : '100.0'}%)`);
    for (const d of report.disagreements) log(`✗ ${d.call} (${d.kind} ${d.source}): expected ${d.expected}, got ${d.actual}`);
    for (const x of report.extra) log(`  extra ${x.call}: ${x.actual}`);
  }
  return report.disagreements.length ? 1 : 0;
}

if (isProgram(process.argv[1], import.meta.url)) process.exitCode = main(process.argv.slice(2));
