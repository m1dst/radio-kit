/**
 * The import batch protocol (001 T064, ported from War Machines `apps/worker/test/imports.test.ts`;
 * Worked All 005 T005), against a minimal test store: records `{ id, scope }` kept in `test_records`.
 */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../http/errors.js';
import { handleImportBatch, importStatus, parseImportBatch, recentImports, type ImportBatchRequest, type ImportStore } from './index.js';

const db = () => (env as unknown as { DB: D1Database }).DB;
const T0 = 1_800_000_000;
const LIMITS = { maxRecords: 250, maxBatches: 400, maxScopes: 20, recordShape: (r: unknown) => typeof r === 'object' && r !== null };

interface Rec {
  id: string;
  scope: string;
}
const store: ImportStore<Rec> = {
  async prepare(records) {
    const accepted: Rec[] = [];
    const rejections: { index: number; code: string }[] = [];
    records.forEach((r, index) => {
      const x = r as Partial<Rec>;
      if (typeof x.id === 'string' && typeof x.scope === 'string') accepted.push({ id: x.id, scope: x.scope });
      else rejections.push({ index, code: 'MALFORMED_RECORD' });
    });
    return { accepted, rejections, fingerprints: accepted.map((a) => a.id), affectedScopes: [...new Set(accepted.map((a) => a.scope))] };
  },
  async countExisting(d, playerId, fps) {
    const r = await d
      .prepare('SELECT COUNT(*) AS n FROM test_records WHERE player_id = ?1 AND fp IN (SELECT value FROM json_each(?2))')
      .bind(playerId, JSON.stringify(fps))
      .first<{ n: number }>();
    return r?.n ?? 0;
  },
  async applyStatements(accepted, ctx) {
    return [
      db()
        .prepare(
          `INSERT INTO test_records (player_id, fp, scope, last_import_id)
           SELECT ?1, json_extract(value, '$.id'), json_extract(value, '$.scope'), ?2 FROM json_each(?3) WHERE true
           ON CONFLICT (player_id, fp) DO UPDATE SET last_import_id = excluded.last_import_id`,
        )
        .bind(ctx.playerId, ctx.importId, JSON.stringify(accepted)),
    ];
  },
  finaliseReplaceStatements(ctx) {
    return [
      db()
        .prepare(`DELETE FROM test_records WHERE player_id = ?1 AND last_import_id <> ?2 AND scope IN (SELECT value FROM json_each(?3)) AND ${ctx.guard.sql}`)
        .bind(ctx.playerId, ctx.importId, JSON.stringify(ctx.scopes), ...ctx.guard.params),
    ];
  },
};

let ids = 0;
const randomId = () => (++ids).toString(16).padStart(32, '0');
const req = (over: Partial<ImportBatchRequest> = {}): ImportBatchRequest => ({
  importToken: 'token-0001',
  batchIndex: 0,
  batchCount: 1,
  mode: 'merge',
  scopes: [],
  source: null,
  records: [{ id: 'a', scope: 'jan' }],
  ...over,
});
const send = (r: ImportBatchRequest, playerId = 1, now = T0) => handleImportBatch(db(), r, { playerId, now, randomId }, store);

beforeEach(async () => {
  await db().batch(
    [1, 2].map((id) =>
      db().prepare("INSERT INTO players (id, callsign, status, created_at, updated_at) VALUES (?1, ?2, 'active', 0, 0)").bind(id, `G${id}AAA`),
    ),
  );
});

describe('parseImportBatch', () => {
  it('accepts a well-formed batch and refuses limits', () => {
    const ok = parseImportBatch({ importToken: 'abcdefgh', batchIndex: 0, batchCount: 1, records: [{}] }, LIMITS);
    expect(ok).toMatchObject({ mode: 'merge', scopes: [], source: null });
    const bad = (body: unknown) => () => parseImportBatch(body, LIMITS);
    expect(bad({ importToken: 'short', batchIndex: 0, batchCount: 1, records: [] })).toThrow(HttpError);
    expect(bad({ importToken: 'abcdefgh', batchIndex: 5, batchCount: 5, records: [] })).toThrow(/batchIndex/);
    expect(bad({ importToken: 'abcdefgh', batchIndex: 0, batchCount: 1, records: Array.from({ length: 251 }, () => ({})) })).toThrow(/at most 250/);
    expect(
      bad({ importToken: 'abcdefgh', batchIndex: 0, batchCount: 1, mode: 'replace', scopes: Array.from({ length: 21 }, (_, i) => `s${i}`), records: [] }),
    ).toThrow(/scopes/);
    expect(bad({ importToken: 'abcdefgh', batchIndex: 0, batchCount: 1, mode: 'replace', records: [] })).toThrow(/scopes/);
    expect(bad({ importToken: 'abcdefgh', batchIndex: 0, batchCount: 401, records: [] })).toThrow(/batchCount/);
  });
});

describe('handleImportBatch', () => {
  it('applies a batch once; a retry is reported as already received with no changes', async () => {
    const first = await send(req({ records: [{ id: 'a', scope: 'jan' }, { id: 'b', scope: 'jan' }, { nope: 1 }] }));
    expect(first.batch).toEqual({ index: 0, accepted: 2, duplicate: 0, rejected: 1, alreadyReceived: false });
    expect(first.rejections).toEqual([{ index: 2, code: 'MALFORMED_RECORD' }]);
    expect(first.completedNow).toBe(true);
    expect(first.status).toMatchObject({ status: 'completed', batchesReceived: [0], recordsAccepted: 2, recordsRejected: 1, affectedScopes: ['jan'] });
    const again = await send(req({ records: [{ id: 'a', scope: 'jan' }, { id: 'b', scope: 'jan' }, { nope: 1 }] }));
    expect(again.batch).toMatchObject({ alreadyReceived: true, accepted: 0 });
    expect(again.status.recordsAccepted).toBe(2);
  });

  it('counts in-batch repeats reported by the store as duplicates and passes D1 results to afterApply', async () => {
    const seen: number[] = [];
    const r = await handleImportBatch(
      db(),
      req({ importToken: 'token-dupe' }),
      { playerId: 1, now: T0, randomId },
      {
        ...store,
        prepare: async (recs, c) => ({ ...(await store.prepare(recs, c)), inBatchDuplicates: 2 }),
        afterApply: async (results) => void seen.push(results.length),
      },
    );
    expect(r.batch).toMatchObject({ accepted: 1, duplicate: 2 });
    expect(seen).toEqual([3]);
  });

  it('counts records already held as duplicates', async () => {
    await send(req());
    const r = await send(
      req({
        importToken: 'token-0002',
        records: [
          { id: 'a', scope: 'jan' },
          { id: 'c', scope: 'jan' },
        ],
      }),
    );
    expect(r.batch).toMatchObject({ accepted: 1, duplicate: 1 });
  });

  it('refuses a reused token with a different shape', async () => {
    await send(req({ batchCount: 2 }));
    await expect(send(req({ batchCount: 3, batchIndex: 1 }))).rejects.toMatchObject({ code: 'IMPORT_CONFLICT' });
    await expect(send(req({ batchCount: 2, batchIndex: 1, mode: 'replace', scopes: ['jan'] }))).rejects.toMatchObject({ code: 'IMPORT_CONFLICT' });
  });

  it('completes when the last missing batch arrives, in any order', async () => {
    const b1 = await send(req({ batchCount: 2, batchIndex: 1, records: [{ id: 'b', scope: 'jan' }] }));
    expect(b1.status).toMatchObject({ status: 'receiving', batchesReceived: [1] });
    const b0 = await send(req({ batchCount: 2, batchIndex: 0 }));
    expect(b0.completedNow).toBe(true);
    expect(b0.status).toMatchObject({ status: 'completed', batchesReceived: [0, 1] });
  });

  it('concurrent first batches of a new upload share one import', async () => {
    const [x, y] = await Promise.all([
      send(req({ importToken: 'race-0001', batchCount: 2, batchIndex: 0 })),
      send(req({ importToken: 'race-0001', batchCount: 2, batchIndex: 1, records: [{ id: 'b', scope: 'jan' }] })),
    ]);
    expect(x.status.id).toBe(y.status.id);
    expect([x.completedNow, y.completedNow].filter(Boolean)).toHaveLength(1);
    expect((await db().prepare("SELECT COUNT(*) AS n FROM imports WHERE client_token = 'race-0001'").first<{ n: number }>())!.n).toBe(1);
  });

  it('completes exactly once when two last batches race', async () => {
    await send(req({ batchCount: 3, batchIndex: 0 }));
    const [x, y] = await Promise.all([
      send(req({ batchCount: 3, batchIndex: 1, records: [{ id: 'b', scope: 'jan' }] })),
      send(req({ batchCount: 3, batchIndex: 2, records: [{ id: 'c', scope: 'jan' }] })),
    ]);
    expect([x.completedNow, y.completedNow].filter(Boolean)).toHaveLength(1);
  });

  it('replace removes the scope’s records missing from the new import, once, at completion only', async () => {
    await send(
      req({
        importToken: 'merge-001',
        records: [
          { id: 'a', scope: 'jan' },
          { id: 'b', scope: 'jan' },
          { id: 'f', scope: 'feb' },
        ],
      }),
    );
    const part = await send(
      req({ importToken: 'replace-01', mode: 'replace', scopes: ['jan'], batchCount: 2, batchIndex: 0, records: [{ id: 'a', scope: 'jan' }] }),
    );
    expect(part.completedNow).toBe(false);
    expect((await db().prepare('SELECT COUNT(*) AS n FROM test_records').first<{ n: number }>())!.n).toBe(3);
    const done = await send(req({ importToken: 'replace-01', mode: 'replace', scopes: ['jan'], batchCount: 2, batchIndex: 1, records: [] }));
    expect(done.completedNow).toBe(true);
    expect(done.removed).toBe(1);
    expect(done.status.recordsRemoved).toBe(1);
    expect((await db().prepare('SELECT fp FROM test_records ORDER BY fp').all()).results).toEqual([{ fp: 'a' }, { fp: 'f' }]);
    const retry = await send(req({ importToken: 'replace-01', mode: 'replace', scopes: ['jan'], batchCount: 2, batchIndex: 1, records: [] }));
    expect(retry.batch.alreadyReceived).toBe(true);
  });

  it('status and recent imports; another player’s import is not found', async () => {
    const r = await send(req());
    expect(await importStatus(db(), r.status.id, 1)).toMatchObject({ id: r.status.id, importToken: 'token-0001' });
    expect(await importStatus(db(), r.status.id, 2)).toBeNull();
    await send(req({ importToken: 'token-0003' }), 1, T0 + 10);
    expect((await recentImports(db(), 1)).map((i) => i.importToken)).toEqual(['token-0003', 'token-0001']);
    expect(await recentImports(db(), 2)).toEqual([]);
  });
});
