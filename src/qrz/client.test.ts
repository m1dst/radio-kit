import { describe, expect, it } from 'vitest';
import { QRZ_LOGBOOK_URL, qrzFetch, qrzUserAgent } from './client.js';
import { QrzLimited, QrzUnavailable, QrzUnreadable } from './errors.js';

const KEY = 'ABCD-1234-EFGH-5678';

function recorder(reply: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return reply();
  };
  return { calls, fetchFn: fetchFn as typeof fetch };
}

describe('qrzFetch', () => {
  it('makes one form-encoded POST with the key, FETCH and the options', async () => {
    const r = recorder(() => new Response('RESULT=OK&COUNT=0'));
    const out = await qrzFetch(r.fetchFn, { key: KEY, options: { max: 125, afterLogid: 7 }, userAgent: 'WorkedAll/1.0 (G0TST)' });
    expect(out).toEqual({ kind: 'empty' });
    expect(r.calls).toHaveLength(1);
    const { url, init } = r.calls[0]!;
    expect(url).toBe(QRZ_LOGBOOK_URL);
    expect(init.method).toBe('POST');
    const headers = new Headers(init.headers);
    expect(headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(headers.get('user-agent')).toBe('WorkedAll/1.0 (G0TST)');
    const body = new URLSearchParams(String(init.body));
    expect([...body.keys()]).toEqual(['KEY', 'ACTION', 'OPTION']);
    expect(body.get('KEY')).toBe(KEY);
    expect(body.get('ACTION')).toBe('FETCH');
    expect(body.get('OPTION')).toBe('MAX:125,AFTERLOGID:7');
  });

  it('can call another address (a local stand-in)', async () => {
    const r = recorder(() => new Response('RESULT=OK&COUNT=0'));
    await qrzFetch(r.fetchFn, { key: KEY, options: {}, userAgent: 'x', url: 'http://127.0.0.1:9999/api' });
    expect(r.calls[0]!.url).toBe('http://127.0.0.1:9999/api');
  });

  it('maps HTTP and network failures', async () => {
    await expect(qrzFetch(recorder(() => new Response('', { status: 429 })).fetchFn, { key: KEY, options: {}, userAgent: 'x' })).rejects.toThrow(QrzLimited);
    await expect(qrzFetch(recorder(() => new Response('', { status: 503 })).fetchFn, { key: KEY, options: {}, userAgent: 'x' })).rejects.toThrow(
      QrzUnavailable,
    );
    await expect(qrzFetch(recorder(() => new Response('nope', { status: 404 })).fetchFn, { key: KEY, options: {}, userAgent: 'x' })).rejects.toThrow(
      QrzUnreadable,
    );
    const failing = recorder(() => Promise.reject(new TypeError(`network down ${KEY}`)));
    const e = await qrzFetch(failing.fetchFn, { key: KEY, options: {}, userAgent: 'x' }).catch((x: Error) => x);
    expect(e).toBeInstanceOf(QrzUnavailable);
    expect((e as Error).message).not.toContain(KEY);
  });

  it('gives up after the timeout', async () => {
    const slow = (async (_u: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')));
      })) as typeof fetch;
    await expect(qrzFetch(slow, { key: KEY, options: {}, userAgent: 'x', timeoutMs: 20 })).rejects.toThrow(QrzUnavailable);
  });
});

describe('qrzUserAgent', () => {
  it('names the application, its version and a contact, within 128 characters', () => {
    expect(qrzUserAgent('WorkedAll', '1.2.3', 'G0TST; +https://example.test')).toBe('WorkedAll/1.2.3 (G0TST; +https://example.test)');
    const long = qrzUserAgent('WorkedAll', '1.2.3', 'x'.repeat(300));
    expect(long.length).toBe(128);
    expect(long.endsWith(')')).toBe(true);
  });
});
