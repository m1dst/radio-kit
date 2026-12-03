/**
 * The Wrangler runner's options (Worked All 009 T002): `stdin` reaches the child (secret values
 * are never put in the arguments) and `env` is passed through. A tiny Node script stands in for
 * Wrangler.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { wranglerRunnerFor } from './index.js';

const dir = mkdtempSync(join(tmpdir(), 'radio-kit-runner-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const bin = join(dir, 'fake-wrangler.mjs');
writeFileSync(
  bin,
  `let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  process.stdout.write(JSON.stringify({ args: process.argv.slice(2), input, kit: process.env.KIT_TEST ?? null, metrics: process.env.WRANGLER_SEND_METRICS }));
  process.exit(process.argv.includes('--fail') ? 3 : 0);
});
`,
);
const run = wranglerRunnerFor(bin);

describe('wranglerRunnerFor', () => {
  it('passes the arguments and no stdin by default', async () => {
    const r = await run(['d1', 'list']);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ args: ['d1', 'list'], input: '', kit: null, metrics: 'false' });
  });

  it('writes stdin to the child and passes env', async () => {
    const r = await run(['secret', 'put', 'X'], { stdin: 'the-value', env: { KIT_TEST: 'yes' } });
    const out = JSON.parse(r.stdout) as { args: string[]; input: string; kit: string };
    expect(out.input).toBe('the-value');
    expect(out.args).not.toContain('the-value');
    expect(out.kit).toBe('yes');
  });

  it('reports a non-zero exit code without throwing', async () => {
    expect((await run(['--fail'])).code).toBe(3);
  });
});
