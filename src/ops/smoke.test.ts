/** Smoke checks after a deploy (Worked All 009 T020), with a fake fetch, sleep and clock. */
import { describe, expect, it } from 'vitest';
import { runSmoke, waitForHealthy, waitForVersion, type SmokeCheck } from './index.js';

function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('waitForHealthy', () => {
  it('waits until health answers ok', async () => {
    const c = clock();
    let n = 0;
    const fetchImpl = (async () => (++n < 3 ? json({ ok: false }, 503) : json({ ok: true }))) as typeof fetch;
    expect(await waitForHealthy('https://site.test', { fetchImpl, ...c })).toBe(true);
    expect(n).toBe(3);
  });
  it('gives up after the timeout', async () => {
    const c = clock();
    const fetchImpl = (async () => {
      throw new Error('unreachable');
    }) as typeof fetch;
    expect(await waitForHealthy('https://site.test', { fetchImpl, timeoutMs: 10_000, intervalMs: 1000, ...c })).toBe(false);
  });
});

describe('waitForVersion', () => {
  it('needs N reads in a row; any other answer resets the count', async () => {
    const c = clock();
    const answers = ['0.1.1', '0.1.2', '0.1.1', '0.1.2', '0.1.2', '0.1.2'];
    let i = 0;
    const fetchImpl = (async () => json({ version: answers[Math.min(i++, answers.length - 1)] })) as typeof fetch;
    expect(await waitForVersion('https://site.test', '0.1.2', { fetchImpl, stableReads: 3, ...c })).toBe('0.1.2');
    expect(i).toBe(6);
  });
  it('returns the last version seen on timeout', async () => {
    const c = clock();
    const fetchImpl = (async () => json({ version: '0.1.1' })) as typeof fetch;
    expect(await waitForVersion('https://site.test', '0.1.2', { fetchImpl, timeoutMs: 5000, intervalMs: 1000, ...c })).toBe('0.1.1');
  });
});

describe('runSmoke', () => {
  it("runs the product's checks and reports each", async () => {
    const checks: SmokeCheck[] = [
      { name: 'Health', run: async (base, f) => ((await f(`${base}/api/v1/health`)).ok ? 'ok' : Promise.reject(new Error('down'))) },
      {
        name: 'Fails',
        run: async () => {
          throw new Error('club name is "x"');
        },
      },
    ];
    const fetchImpl = (async () => json({ ok: true })) as typeof fetch;
    expect(await runSmoke('https://site.test', checks, { fetchImpl })).toEqual([
      { name: 'Health', ok: true, detail: 'ok' },
      { name: 'Fails', ok: false, detail: 'club name is "x"' },
    ]);
  });
});
