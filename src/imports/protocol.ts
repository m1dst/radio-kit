/**
 * Idempotent, resumable import batches (moved from War Machines `apps/worker/src/routes/imports.ts`,
 * ADR-0011; 001 T069; Worked All 005 T007). Generic: the product's `ImportStore` validates, stores
 * and finalises records; the kit owns the `imports` / `import_batches` tables (001
 * contracts/schema.md) and the protocol around them:
 *
 * - a token + batch envelope; a reused token with a different shape is `IMPORT_CONFLICT`;
 * - a repeated batch is `alreadyReceived` and changes nothing;
 * - batches may arrive in any order; the one that completes the set finishes the import exactly
 *   once (a fresh nonce guards the completion and, for replace, the store's finalisation).
 *
 * Scope ids (`scopes`, stored in War Machines' `replace_games_json` / `affected_games_json`) are
 * opaque: War Machines months, Worked All contest ids.
 */
import { fail } from '../http/errors.js';
import { isoUtc } from '../ham/time.js';
import type { BatchResult, ImportStatus } from './types.js';

export type { BatchResult, ImportStatus } from './types.js';

export interface ImportLimits {
  maxRecords: number;
  maxBatches: number;
  maxScopes: number;
  /** Shape check for one raw record (e.g. radio-kit `isQsoInputShape`). Records failing it are rejected by the store. */
  recordShape?(r: unknown): boolean;
}

export interface ImportBatchRequest {
  importToken: string;
  batchIndex: number;
  batchCount: number;
  mode: 'merge' | 'replace';
  scopes: string[];
  source: string | null;
  records: unknown[];
}

const TOKEN = /^[A-Za-z0-9-]{8,64}$/;
const SCOPE = /^[A-Za-z0-9-]{1,64}$/;

/** Validates the envelope (not the records). Throws VALIDATION_FAILED with `details.field`. */
export function parseImportBatch(body: unknown, limits: ImportLimits): ImportBatchRequest {
  const bad = (field: string, message: string) => fail('VALIDATION_FAILED', message, { field });
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw bad('body', 'The request must be a JSON object.');
  const b = body as Record<string, unknown>;
  if (typeof b.importToken !== 'string' || !TOKEN.test(b.importToken)) throw bad('importToken', 'importToken must be 8–64 letters, digits or hyphens.');
  if (!Number.isInteger(b.batchCount) || (b.batchCount as number) < 1 || (b.batchCount as number) > limits.maxBatches)
    throw bad('batchCount', `batchCount must be 1–${limits.maxBatches}.`);
  if (!Number.isInteger(b.batchIndex) || (b.batchIndex as number) < 0 || (b.batchIndex as number) >= (b.batchCount as number))
    throw bad('batchIndex', 'batchIndex must be between 0 and batchCount − 1.');
  const mode = b.mode === undefined ? 'merge' : b.mode;
  if (mode !== 'merge' && mode !== 'replace') throw bad('mode', 'mode must be merge or replace.');
  const rawScopes = b.scopes ?? [];
  if (!Array.isArray(rawScopes) || rawScopes.length > limits.maxScopes || !rawScopes.every((s) => typeof s === 'string' && SCOPE.test(s)))
    throw bad('scopes', `scopes must be at most ${limits.maxScopes} ids.`);
  const scopes = [...new Set(rawScopes as string[])].sort();
  if (mode === 'replace' && scopes.length === 0) throw bad('scopes', 'A replace import names the scopes it replaces.');
  if (mode === 'merge' && scopes.length > 0) throw bad('scopes', 'Only a replace import names scopes.');
  if (!Array.isArray(b.records) || b.records.length > limits.maxRecords) throw bad('records', `records must be a list of at most ${limits.maxRecords}.`);
  const source = typeof b.source === 'string' ? b.source.replace(/[^\w .()+-]/g, '').slice(0, 120) || null : null;
  return { importToken: b.importToken, batchIndex: b.batchIndex as number, batchCount: b.batchCount as number, mode, scopes, source, records: b.records };
}

export interface PreparedBatch<R> {
  accepted: R[];
  rejections: { index: number; code: string }[];
  /** Fingerprints of `accepted`, for counting records already held. */
  fingerprints: string[];
  /** Scopes the accepted records touch (recorded on the import). */
  affectedScopes?: string[];
  /** Records left out because the same record appears earlier in this batch; counted as duplicates. */
  inBatchDuplicates?: number;
}

export interface StoreContext {
  playerId: number;
  importId: string;
  now: number;
  request: ImportBatchRequest;
}

export interface ImportStore<R> {
  prepare(records: unknown[], ctx: { playerId: number; now: number; request: ImportBatchRequest }): Promise<PreparedBatch<R>>;
  countExisting(db: D1Database, playerId: number, fingerprints: string[]): Promise<number>;
  /** Statements storing `accepted`, run in the batch's transaction. */
  applyStatements(accepted: R[], ctx: StoreContext): Promise<D1PreparedStatement[]>;
  /**
   * Statements run when a replace import completes. Each must AND `guard.sql` into its WHERE and
   * bind `guard.params` after its own, so it only acts in the request that completed the import.
   * The first statement's `changes` is reported as `recordsRemoved`.
   */
  /** Called with the batch's D1 results (e.g. to record `meta.rows_written`). Not called for a repeated batch. */
  afterApply?(results: D1Result[], ctx: StoreContext): Promise<void>;
  finaliseReplaceStatements(ctx: {
    playerId: number;
    importId: string;
    scopes: string[];
    now: number;
    guard: { sql: string; params: unknown[] };
  }): D1PreparedStatement[];
}

interface ImportRow {
  id: string;
  client_token: string;
  mode: 'merge' | 'replace';
  status: 'receiving' | 'completed';
  source: string | null;
  batch_count: number;
  records_received: number;
  records_accepted: number;
  records_duplicate: number;
  records_rejected: number;
  records_removed: number;
  replace_games_json: string;
  affected_games_json: string;
  created_at: number;
  completed_at: number | null;
}

function toStatus(r: ImportRow, received: number[]): ImportStatus {
  return {
    id: r.id,
    importToken: r.client_token,
    mode: r.mode,
    status: r.status,
    source: r.source,
    batchCount: r.batch_count,
    batchesReceived: received,
    recordsReceived: r.records_received,
    recordsAccepted: r.records_accepted,
    recordsDuplicate: r.records_duplicate,
    recordsRejected: r.records_rejected,
    recordsRemoved: r.records_removed,
    scopes: JSON.parse(r.replace_games_json) as string[],
    affectedScopes: JSON.parse(r.affected_games_json) as string[],
    createdAt: isoUtc(r.created_at),
    completedAt: r.completed_at === null ? null : isoUtc(r.completed_at),
  };
}

const SELECT_IMPORT = `SELECT id, client_token, mode, status, source, batch_count, records_received, records_accepted, records_duplicate, records_rejected,
  records_removed, replace_games_json, affected_games_json, created_at, completed_at FROM imports`;

export async function importStatus(db: D1Database, importId: string, playerId: number): Promise<ImportStatus | null> {
  if (!/^[0-9a-f]{32}$/.test(importId)) return null;
  const row = await db.prepare(`${SELECT_IMPORT} WHERE id = ?1 AND player_id = ?2`).bind(importId, playerId).first<ImportRow>();
  if (!row) return null;
  const batches = await db
    .prepare('SELECT batch_index FROM import_batches WHERE import_id = ?1 ORDER BY batch_index')
    .bind(importId)
    .all<{ batch_index: number }>();
  return toStatus(
    row,
    batches.results.map((b) => b.batch_index),
  );
}

export async function recentImports(db: D1Database, playerId: number, limit = 25): Promise<ImportStatus[]> {
  const rows = await db.prepare(`${SELECT_IMPORT} WHERE player_id = ?1 ORDER BY created_at DESC, id DESC LIMIT ?2`).bind(playerId, limit).all<ImportRow>();
  const out: ImportStatus[] = [];
  for (const r of rows.results) {
    const b = await db.prepare('SELECT batch_index FROM import_batches WHERE import_id = ?1 ORDER BY batch_index').bind(r.id).all<{ batch_index: number }>();
    out.push(
      toStatus(
        r,
        b.results.map((x) => x.batch_index),
      ),
    );
  }
  return out;
}

function randomHex32(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function handleImportBatch<R>(
  db: D1Database,
  req: ImportBatchRequest,
  ctx: { playerId: number; now: number; randomId?: () => string },
  store: ImportStore<R>,
): Promise<BatchResult> {
  const randomId = ctx.randomId ?? randomHex32;
  const find = () => db.prepare(`${SELECT_IMPORT} WHERE player_id = ?1 AND client_token = ?2`).bind(ctx.playerId, req.importToken).first<ImportRow>();
  let existing = await find();
  if (!existing) {
    // Claim the import before storing anything, so concurrent first batches share one id.
    await db
      .prepare(
        `INSERT INTO imports (id, player_id, client_token, mode, replace_games_json, source, status, batch_count, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'receiving', ?7, ?8, ?8) ON CONFLICT (player_id, client_token) DO NOTHING`,
      )
      .bind(randomId(), ctx.playerId, req.importToken, req.mode, JSON.stringify(req.scopes), req.source, req.batchCount, ctx.now)
      .run();
    existing = (await find())!;
  }
  if (existing.batch_count !== req.batchCount || existing.mode !== req.mode || existing.replace_games_json !== JSON.stringify(req.scopes))
    throw fail('IMPORT_CONFLICT', 'This upload token was used for a different upload. Start the upload again.');
  const seen = await db.prepare('SELECT 1 AS seen FROM import_batches WHERE import_id = ?1 AND batch_index = ?2').bind(existing.id, req.batchIndex).first();
  if (seen)
    return {
      status: (await importStatus(db, existing.id, ctx.playerId))!,
      batch: { index: req.batchIndex, accepted: 0, duplicate: 0, rejected: 0, alreadyReceived: true },
      rejections: [],
      completedNow: false,
    };

  const prepared = await store.prepare(req.records, { playerId: ctx.playerId, now: ctx.now, request: req });
  const held = prepared.fingerprints.length ? await store.countExisting(db, ctx.playerId, prepared.fingerprints) : 0;
  const duplicate = held + (prepared.inBatchDuplicates ?? 0);
  const accepted = prepared.accepted.length - held;
  const importId = existing.id;
  const affected = JSON.stringify(prepared.affectedScopes ?? []);

  const stmts: D1PreparedStatement[] = [
    ...(await store.applyStatements(prepared.accepted, { playerId: ctx.playerId, importId, now: ctx.now, request: req })),
    db
      .prepare(
        'INSERT OR IGNORE INTO import_batches (import_id, batch_index, record_count, accepted, duplicate, rejected, received_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
      )
      .bind(importId, req.batchIndex, req.records.length, accepted, duplicate, prepared.rejections.length, ctx.now),
    // changes() is the INSERT OR IGNORE just above: a batch that lost a race isn't counted twice.
    db
      .prepare(
        `UPDATE imports SET records_received = records_received + ?2, records_accepted = records_accepted + ?3, records_duplicate = records_duplicate + ?4,
           records_rejected = records_rejected + ?5, updated_at = ?6,
           affected_games_json = (SELECT COALESCE(json_group_array(value), '[]') FROM (SELECT DISTINCT value FROM (
             SELECT value FROM json_each(affected_games_json) UNION SELECT value FROM json_each(?7)) ORDER BY value))
         WHERE id = ?1 AND changes() = 1`,
      )
      .bind(importId, req.records.length, accepted, duplicate, prepared.rejections.length, ctx.now, affected),
  ];
  const results = await db.batch(stmts);
  await store.afterApply?.(results, { playerId: ctx.playerId, importId, now: ctx.now, request: req });

  // Completion: whichever request brings the received count to batch_count, exactly once.
  const nonce = randomId();
  const guard = { sql: "EXISTS (SELECT 1 FROM imports WHERE id = ? AND completion_nonce = ? AND mode = 'replace')", params: [importId, nonce] };
  const finalise = req.mode === 'replace' ? store.finaliseReplaceStatements({ playerId: ctx.playerId, importId, scopes: req.scopes, now: ctx.now, guard }) : [];
  const done = await db.batch([
    db
      .prepare(
        `UPDATE imports SET status = 'completed', completed_at = ?2, completion_nonce = ?3, updated_at = ?2
          WHERE id = ?1 AND status = 'receiving' AND (SELECT COUNT(*) FROM import_batches WHERE import_id = ?1) = batch_count`,
      )
      .bind(importId, ctx.now, nonce),
    ...finalise,
  ]);
  const completedNow = (done[0]?.meta.changes ?? 0) === 1;
  let removed: number | undefined;
  if (completedNow && req.mode === 'replace') {
    removed = done[1]?.meta.changes ?? 0;
    await db.prepare('UPDATE imports SET records_removed = ?2 WHERE id = ?1').bind(importId, removed).run();
  }
  return {
    status: (await importStatus(db, importId, ctx.playerId))!,
    batch: { index: req.batchIndex, accepted, duplicate, rejected: prepared.rejections.length, alreadyReceived: false },
    rejections: prepared.rejections.slice(0, 200),
    completedNow,
    ...(removed !== undefined ? { removed } : {}),
  };
}
