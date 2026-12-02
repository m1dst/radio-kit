/**
 * Sends records through the kit's import protocol (`@sdarc/radio-kit/imports`) in ordered,
 * idempotent batches (Worked All 005 T007; War Machines ADR-0011).
 *
 * - Resume: with `knownImportId`, batches the server already lists in `batchesReceived` are skipped.
 * - Retries: transient failures only (network, 429, ≥ 500), up to 3 times, waiting `Retry-After`
 *   (capped at 60 s) or `2^attempt` seconds. Anything else fails at once.
 */
import type { ImportBatchResponse, ImportStatus } from '../imports/types.js';
import type { ApiClient } from './api.js';

export interface SendImportOptions {
  api: ApiClient;
  records: unknown[];
  batchSize: number;
  mode: 'merge' | 'replace';
  scopes?: string[];
  importToken: string;
  source?: string;
  knownImportId?: string;
  onProgress(p: { sent: number; total: number }): void;
  signal?: AbortSignal;
  /** Path of the batch endpoint; status is read from `${path}/:id`. */
  path?: string;
  /** For tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface SendImportResult {
  status: ImportStatus;
  /** Rejections with `index` relative to `records`. */
  rejections: { index: number; code: string }[];
  responses: ImportBatchResponse[];
}

const MAX_RETRIES = 3;
const MAX_WAIT_MS = 60_000;

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });

export function newImportToken(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return 'imp-' + [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function sendImport(o: SendImportOptions): Promise<SendImportResult> {
  const path = o.path ?? '/imports';
  const sleep = o.sleep ?? ((ms: number) => defaultSleep(ms, o.signal));
  const batchCount = Math.max(1, Math.ceil(o.records.length / o.batchSize));
  let done = new Set<number>();
  let status: ImportStatus | null = null;
  if (o.knownImportId) {
    try {
      status = await o.api.get<ImportStatus>(`${path}/${o.knownImportId}`, o.signal);
      if (status.importToken === o.importToken) done = new Set(status.batchesReceived);
    } catch (e) {
      if (!o.api.isTransient(e) && (e as { status?: number }).status !== 404) throw e;
    }
  }
  const responses: ImportBatchResponse[] = [];
  const rejections: { index: number; code: string }[] = [];
  o.onProgress({ sent: done.size, total: batchCount });

  for (let i = 0; i < batchCount; i++) {
    if (done.has(i)) continue;
    const offset = i * o.batchSize;
    const body = {
      importToken: o.importToken,
      batchIndex: i,
      batchCount,
      mode: o.mode,
      scopes: o.scopes ?? [],
      ...(o.source ? { source: o.source } : {}),
      records: o.records.slice(offset, offset + o.batchSize),
    };
    const r = await withRetries(o, sleep, () => o.api.request<ImportBatchResponse>('POST', path, body, o.signal ? { signal: o.signal } : {}));
    responses.push(r);
    for (const x of r.rejections) rejections.push({ index: offset + x.index, code: x.code });
    status = r.import;
    done.add(i);
    o.onProgress({ sent: done.size, total: batchCount });
  }
  if (!status) status = await o.api.get<ImportStatus>(`${path}/${o.knownImportId}`, o.signal);
  return { status, rejections, responses };
}

async function withRetries<T>(o: SendImportOptions, sleep: (ms: number) => Promise<void>, call: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      if (attempt > MAX_RETRIES || !o.api.isTransient(e)) throw e;
      const ra = (e as { retryAfter?: number }).retryAfter;
      await sleep(ra ? Math.min(ra * 1000, MAX_WAIT_MS) : 2 ** attempt * 1000);
    }
  }
}
