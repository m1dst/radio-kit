/**
 * Worked All 018 T017 (FR-008; 001 T049, contracts/releases.md "Forks"; constitution II): another
 * club can take the kit.
 * - Everywhere in src/ and scripts/, tests included: no owner account name, and no club name
 *   outside the package's own scope (`@sdarc/radio-kit`).
 * - In shipped code (tests excluded, because the detectors' own tests hold synthetic samples): no
 *   installation's ids, addresses, keys or tokens (the kit's portability rules).
 * Allowed by name: the two products' frozen identities. README and LICENSE aren't scanned (they
 * may name the owner).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatFinding, redact, scanFiles, type Finding, type PortabilityConfig } from '../src/ops/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP = [/^test\/fixtures\//, /\/__golden__\//, /^src\/auth\/identities\.ts$/];

/** The owner's account and the club's name (`@sdarc/radio-kit`, also escaped in a regex, is the package itself). */
const NAMES: [string, RegExp, (v: string) => boolean][] = [
  ['owner account name', /m1dst/gi, () => false],
  ['club name', /@?sdarc(?:\\?\/radio-kit)?/gi, (v) => v.replace('\\', '').toLowerCase() === '@sdarc/radio-kit'],
];

export function nameFindings(path: string, text: string): Finding[] {
  const out: Finding[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const [rule, re, allowed] of NAMES)
      for (const m of line.matchAll(re))
        if (!allowed(m[0])) out.push({ path, line: i + 1, rule, excerpt: line.replace(m[0], redact(m[0])).trim().slice(0, 120) });
  });
  return out;
}

const CODE_RULES: PortabilityConfig = { forbiddenFiles: [], skipContent: [...SKIP, /\.test\.tsx?$/] };

function scan(files: string[], read: (p: string) => string): string[] {
  const names = files.filter((p) => !SKIP.some((r) => r.test(p))).flatMap((p) => nameFindings(p, read(p)));
  return [...names, ...scanFiles(files, read, CODE_RULES)].map(formatFinding);
}

const tracked = () => execFileSync('git', ['ls-files', '-z', '--', 'src', 'scripts'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);

describe('forkability', () => {
  it('the kit’s code names no owner, club or installation', () => {
    const files = tracked();
    expect(files.length).toBeGreaterThan(50);
    expect(scan(files, (p) => readFileSync(`${ROOT}/${p}`, 'utf8'))).toEqual([]);
  });

  it('a planted owner name, club name or account id fails, naming the place with the value redacted', () => {
    const account = '0123456789abcdef0123456789abcdef';
    const text = [
      "import { x } from '@sdarc/radio-kit/ham'; // /node_modules\\/@sdarc\\/radio-kit/",
      'const repo = "github:M1DST/radio-kit";',
      '// for SDARC only',
      `"account_id": "${account}"`,
    ].join('\n');
    const found = scan(['src/ham/planted.ts'], () => text);
    expect(found).toHaveLength(3);
    expect(found[0]).toMatch(/^src\/ham\/planted\.ts:2 owner account name/);
    expect(found[1]).toMatch(/^src\/ham\/planted\.ts:3 club name/);
    expect(found[2]).toMatch(/^src\/ham\/planted\.ts:4 account_id with a value/);
    expect(found.join('\n')).not.toContain(account);
    expect(found.join('\n')).not.toMatch(/M1DST|SDARC/);
    // In a test file, the name rules still apply; the installation rules don't.
    expect(scan(['src/ham/planted.test.ts'], () => text)).toHaveLength(2);
  });
});
