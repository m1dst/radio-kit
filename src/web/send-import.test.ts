/** Browser side of the import protocol (Worked All 005 T006). */
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, type ApiClient } from './api.js';
import { newImportToken, sendImport } from './send-import.js';

const status = (received: number[], over: Record<string, unknown> = {}) => ({
  id: 'f'.repeat(32),
  importToken: 'tok-00000001',
  mode: 'merge',
  status: 'receiving',
  source: null,
  batchCount: 3,
  batchesReceived: received,
  recordsReceived: 0,
  recordsAccepted: 0,
  recordsDuplicate: 0,
  recordsRejected: 0,
  recordsRemoved: 0,
  scopes: [],
  affectedScopes: [],
  createdAt: '',
  completedAt: null,
  ...over,
});

function fakeApi(handler: (method: string, path: string, body: unknown) => unknown): ApiClient & { calls: { method: string; path: string; body: unknown }[] } {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const request = async <T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> => {
    calls.push({ method, path, body });
    return (await handler(method, path, body)) as T;
  };
  return {
    calls,
    request,
    get: (p) => request('GET', p),
    post: (p, b) => request('POST', p, b),
    onSessionLost: () => () => {},
    isTransient: (e) => e instanceof ApiClientError && (e.code === 'NETWORK_ERROR' || e.status === 429 || e.status >= 500),
    errorText: (e) => (e as Error).message,
  };
}

const records = Array.from({ length: 7 }, (_, i) => ({ n: i }));
const okBatch = (body: { batchIndex: number; records: unknown[] }, received: number[]) => ({
  import: status(received),
  batch: { index: body.batchIndex, accepted: body.records.length, duplicate: 0, rejected: 0, alreadyReceived: false },
  rejections: body.batchIndex === 1 ? [{ index: 0, code: 'X' }] : [],
});

describe('sendImport', () => {
  it('sends batches in order, reports progress and aggregates rejections with record offsets', async () => {
    const received: number[] = [];
    const api = fakeApi((_m, _p, body) => {
      const b = body as { batchIndex: number; records: unknown[] };
      received.push(b.batchIndex);
      return okBatch(b, [...received]);
    });
    const progress = vi.fn();
    const r = await sendImport({ api, records, batchSize: 3, mode: 'merge', importToken: 'tok-00000001', onProgress: progress, sleep: async () => {} });
    expect(api.calls.map((c) => (c.body as { batchIndex: number }).batchIndex)).toEqual([0, 1, 2]);
    expect(api.calls.map((c) => (c.body as { records: unknown[] }).records.length)).toEqual([3, 3, 1]);
    expect(api.calls[0]!.body).toMatchObject({ importToken: 'tok-00000001', batchCount: 3, mode: 'merge', scopes: [] });
    expect(progress).toHaveBeenLastCalledWith({ sent: 3, total: 3 });
    expect(r.rejections).toEqual([{ index: 3, code: 'X' }]);
    expect(r.responses).toHaveLength(3);
    expect(r.status.batchesReceived).toEqual([0, 1, 2]);
  });

  it('resumes: skips the batches the server already has', async () => {
    const api = fakeApi((m, p, body) => {
      if (m === 'GET') return status([0, 2]);
      return okBatch(body as never, [0, 1, 2]);
    });
    const r = await sendImport({
      api,
      records,
      batchSize: 3,
      mode: 'merge',
      importToken: 'tok-00000001',
      knownImportId: 'f'.repeat(32),
      onProgress: () => {},
      sleep: async () => {},
    });
    expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual([`GET /imports/${'f'.repeat(32)}`, 'POST /imports']);
    expect((api.calls[1]!.body as { batchIndex: number }).batchIndex).toBe(1);
    expect(r.status.batchesReceived).toEqual([0, 1, 2]);
  });

  it('retries 429 after Retry-After (capped) and ≥ 500 with backoff, up to 3 times', async () => {
    let n = 0;
    const api = fakeApi((_m, _p, body) => {
      n++;
      if (n === 1) throw new ApiClientError('RATE_LIMITED', 'slow down', 429, undefined, 120);
      if (n === 2) throw new ApiClientError('INTERNAL_ERROR', 'oops', 503);
      return okBatch(body as never, [0]);
    });
    const sleep = vi.fn(async () => {});
    await sendImport({ api, records: [{}], batchSize: 3, mode: 'merge', importToken: 'tok-00000001', onProgress: () => {}, sleep });
    expect(sleep.mock.calls).toEqual([[60_000], [4_000]]);

    const always = fakeApi(() => {
      throw new ApiClientError('NETWORK_ERROR', 'offline', 0);
    });
    await expect(
      sendImport({ api: always, records: [{}], batchSize: 3, mode: 'merge', importToken: 'tok-00000001', onProgress: () => {}, sleep: async () => {} }),
    ).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    });
    expect(always.calls).toHaveLength(4);
  });

  it('fails fast on a 400', async () => {
    const api = fakeApi(() => {
      throw new ApiClientError('VALIDATION_FAILED', 'bad', 400);
    });
    await expect(
      sendImport({ api, records: [{}], batchSize: 3, mode: 'merge', importToken: 'tok-00000001', onProgress: () => {}, sleep: async () => {} }),
    ).rejects.toMatchObject({ status: 400 });
    expect(api.calls).toHaveLength(1);
  });

  it('sends replace scopes and an empty import as one empty batch', async () => {
    const api = fakeApi((_m, _p, body) => okBatch(body as never, [0]));
    await sendImport({
      api,
      records: [],
      batchSize: 3,
      mode: 'replace',
      scopes: ['wae-2027'],
      importToken: 'tok-00000001',
      onProgress: () => {},
      sleep: async () => {},
    });
    expect(api.calls[0]!.body).toMatchObject({ batchCount: 1, batchIndex: 0, mode: 'replace', scopes: ['wae-2027'], records: [] });
  });

  it('newImportToken is a valid, random token', () => {
    const a = newImportToken();
    expect(a).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(newImportToken()).not.toBe(a);
  });
});
