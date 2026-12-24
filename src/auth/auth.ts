/**
 * Access-key sign-in (moved from War Machines `apps/worker/src/routes/auth.ts`, `auth/session.ts`,
 * `auth/guards.ts`), parameterised by a `ProductIdentity` and an `AuthPolicy`. The policy carries
 * what products legitimately differ on: rate limits, who may register, where the human check
 * applies, callsign validation and how audit rows are written (Worked All 004 research R2).
 *
 * Tables: 001 contracts/schema.md (`players`, `player_aliases`, `credentials`, `sessions`,
 * `rate_limits`). The kit writes no audit table itself.
 */
import { isoUtc } from '../ham/time.js';
import { optionalString, readJson, requireObject, requireString } from '../http/body.js';
import { fail, HttpError } from '../http/errors.js';
import { assertSameOrigin } from '../http/origin.js';
import { jsonResponse } from '../http/response.js';
import type { BaseEnv, RequestContext } from '../http/router.js';
import { credentialCrypto, type CredentialCrypto } from './crypto.js';
import type { ProductIdentity } from './identity.js';
import { classifyAccessKey } from './keys.js';
import { consumeLimit, refundStatement, type LimitSpec } from './limits.js';
import { clearSessionCookie, readCookie, sessionCookie, SESSION_TOUCH_INTERVAL, SESSION_TTL_SECONDS } from './session.js';
import { verifyTurnstile } from './turnstile.js';

export interface AuthEnv extends BaseEnv {
  DB: D1Database;
  IP_HASH_SALT?: string;
  INSTALLATION_ID?: string;
  TURNSTILE_SECRET_KEY?: string;
}

export interface Principal {
  playerId: number;
  callsign: string;
  aliases: string[];
  status: 'active' | 'suspended';
  sessionExpiresAt: string;
}
export interface SessionPrincipal extends Principal {
  sessionId: number;
}

/** Facts the kit reports for auditing; the product formats its own row (or returns null to skip). */
export interface AuditFact {
  at: number;
  /** Null when the player row is created in the same batch (registration): look it up by callsign. */
  playerId: number | null;
  callsign: string;
  action: 'register' | 'rotate-key' | 'recover' | 'logout-all';
}

export interface AuthPolicy<E extends AuthEnv = AuthEnv> {
  limits: {
    /** Per client address, consumed by every registration attempt. */
    register: LimitSpec;
    loginFailPerCallsign: LimitSpec;
    loginFailPerClient: LimitSpec;
    /** Per client address, consumed by every recovery attempt. */
    recover: LimitSpec;
    /** Optional: failed recovery attempts per callsign. */
    recoverFailPerCallsign?: LimitSpec;
  };
  /** Validates and normalises a typed callsign to the stored base callsign. */
  validateCallsign(input: string): { ok: true; callsign: string } | { ok: false; message: string; details?: Record<string, unknown> };
  /** Throws an HttpError to refuse registration (registration mode, allowlist, lists…). */
  mayRegister(c: RequestContext<E>, callsign: string): Promise<void>;
  /** Actions that need Turnstile when `TURNSTILE_SECRET_KEY` is set. */
  turnstileOn: ReadonlyArray<'register' | 'recover'>;
  audit(db: D1Database, fact: AuditFact): D1PreparedStatement | null;
  /** What the API returns as the principal (default: everything except the session id). */
  publicPrincipal?(p: Principal): unknown;
  messages?: { callsignTaken?(callsign: string): string };
  /**
   * Also accept an approved alias (`player_aliases.status = 'approved'`) as the callsign at sign-in
   * and recovery, for the same player and key. Default false: only the primary signs in. A revoked
   * or unknown callsign fails exactly like a wrong key either way.
   */
  signInWithAliases?: boolean;
  /** For tests: the fetch used for Turnstile verification. */
  fetch?: typeof fetch;
}

/** Who a typed callsign names: the primary only, or (opt-in) also an approved alias's player. */
const PRIMARY_ONLY = 'p.callsign = ?1';
const PRIMARY_OR_ALIAS = "(p.callsign = ?1 OR p.id = (SELECT a.player_id FROM player_aliases a WHERE a.callsign = ?1 AND a.status = 'approved'))";

const selectLiveKey = (who: string) => `SELECT p.id, p.callsign, p.status FROM players p JOIN credentials k ON k.player_id = p.id
  WHERE ${who} AND p.status <> 'deleted' AND k.kind = 'access_key' AND k.revoked_at IS NULL AND k.verifier = ?2`;

export function createAuth<E extends AuthEnv>(identity: Readonly<ProductIdentity>, policy: AuthPolicy<E>) {
  const cc: CredentialCrypto = credentialCrypto(identity);
  const view = (p: Principal) => (policy.publicPrincipal ? policy.publicPrincipal(p) : p);
  const takenMessage = (call: string) =>
    policy.messages?.callsignTaken?.(call) ?? 'This callsign is already registered. Sign in with your access key, or ask your organiser for a recovery code.';

  const who = policy.signInWithAliases ? PRIMARY_OR_ALIAS : PRIMARY_ONLY;
  const SELECT_LIVE_KEY = selectLiveKey(who);

  const clientIp = (c: RequestContext<E>) => c.request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const clientKey = (c: RequestContext<E>) =>
    cc.hashClientAddress(clientIp(c), c.env.IP_HASH_SALT ?? `unsalted:${c.env.INSTALLATION_ID ?? identity.ipHashFallbackSaltRoot}`);

  function parseCallsign(o: Record<string, unknown>): string {
    const v = policy.validateCallsign(requireString(o, 'callsign', 20));
    if (!v.ok) throw fail('VALIDATION_FAILED', v.message, { field: 'callsign', ...v.details });
    return v.callsign;
  }

  /**
   * A new session for a player, by id; or by callsign at registration, where the player row is
   * inserted in the same batch and has no id yet.
   */
  async function newSessionStatement(db: D1Database, player: { id: number } | { callsign: string }, now: number) {
    const token = cc.generateSessionToken();
    const hash = await cc.sessionTokenHash(token);
    const expiresAt = now + SESSION_TTL_SECONDS;
    const stmt =
      'id' in player
        ? db
            .prepare('INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?3)')
            .bind(player.id, hash, now, expiresAt)
        : db
            .prepare(
              'INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at) SELECT id, ?2, ?3, ?4, ?3 FROM players WHERE callsign = ?1',
            )
            .bind(player.callsign, hash, now, expiresAt);
    return { token, stmt, expiresAt };
  }

  async function principalFor(db: D1Database, player: { id: number } | { callsign: string }, expiresAt: number): Promise<Principal> {
    const p = await (
      'id' in player
        ? db.prepare('SELECT id, callsign, status FROM players WHERE id = ?1').bind(player.id)
        : db.prepare('SELECT id, callsign, status FROM players WHERE callsign = ?1').bind(player.callsign)
    ).first<{ id: number; callsign: string; status: string }>();
    if (!p) throw fail('INTERNAL_ERROR', 'Player not found after write');
    const aliases = await db
      .prepare("SELECT callsign FROM player_aliases WHERE player_id = ?1 AND status = 'approved' ORDER BY callsign")
      .bind(p.id)
      .all<{ callsign: string }>();
    return {
      playerId: p.id,
      callsign: p.callsign,
      aliases: aliases.results.map((a) => a.callsign),
      status: p.status === 'suspended' ? 'suspended' : 'active',
      sessionExpiresAt: isoUtc(expiresAt),
    };
  }

  const audit = (db: D1Database, fact: AuditFact) => {
    const s = policy.audit(db, fact);
    return s ? [s] : [];
  };
  const turnstile = (c: RequestContext<E>, action: 'register' | 'recover', token: string | undefined) =>
    policy.turnstileOn.includes(action)
      ? verifyTurnstile({ secret: c.env.TURNSTILE_SECRET_KEY, token, remoteIp: clientIp(c), ...(policy.fetch ? { fetch: policy.fetch } : {}) })
      : Promise.resolve();

  /** The principal for the request, or null; expired or revoked sessions and deleted players give null. */
  async function getPrincipal(c: RequestContext<E>): Promise<SessionPrincipal | null> {
    const token = readCookie(c.request, identity.sessionCookie);
    if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
    const hash = await cc.sessionTokenHash(token);
    const row = await c.env.DB.prepare(
      `SELECT s.id AS session_id, s.player_id, p.callsign, p.status, s.expires_at, s.last_seen_at, s.revoked_at
         FROM sessions s JOIN players p ON p.id = s.player_id WHERE s.token_hash = ?1`,
    )
      .bind(hash)
      .first<{
        session_id: number;
        player_id: number;
        callsign: string;
        status: string;
        expires_at: number;
        last_seen_at: number;
        revoked_at: number | null;
      }>();
    if (!row || row.revoked_at !== null || row.expires_at <= c.now || row.status === 'deleted') return null;
    if (c.now - row.last_seen_at > SESSION_TOUCH_INTERVAL) {
      c.ctx.waitUntil(
        c.env.DB.prepare('UPDATE sessions SET last_seen_at = ?2 WHERE id = ?1')
          .bind(row.session_id, c.now)
          .run()
          .then(() => undefined),
      );
    }
    const aliases = await c.env.DB.prepare("SELECT callsign FROM player_aliases WHERE player_id = ?1 AND status = 'approved' ORDER BY callsign")
      .bind(row.player_id)
      .all<{ callsign: string }>();
    return {
      sessionId: row.session_id,
      playerId: row.player_id,
      callsign: row.callsign,
      aliases: aliases.results.map((a) => a.callsign),
      status: row.status === 'suspended' ? 'suspended' : 'active',
      sessionExpiresAt: isoUtc(row.expires_at),
    };
  }

  /** Requires a session; distinguishes "never signed in" from "expired"; refuses suspended accounts unless allowed. */
  async function requireSession(c: RequestContext<E>, opts: { allowSuspended?: boolean } = {}): Promise<SessionPrincipal> {
    const p = await getPrincipal(c);
    if (!p) {
      const hadCookie = readCookie(c.request, identity.sessionCookie) !== null;
      if (hadCookie) c.responseHeaders.append('Set-Cookie', clearSessionCookie(identity));
      throw fail(
        hadCookie ? 'SESSION_EXPIRED' : 'UNAUTHENTICATED',
        hadCookie ? 'Your session has expired or was revoked. Please sign in again.' : 'Please sign in.',
      );
    }
    if (p.status === 'suspended' && !opts.allowSuspended) throw fail('ACCOUNT_SUSPENDED', 'This account is suspended. Please contact your club organiser.');
    return p;
  }

  async function register(c: RequestContext<E>): Promise<Response> {
    assertSameOrigin(c);
    const body = requireObject(await readJson(c.request, 16 * 1024));
    const callsign = parseCallsign(body);
    await consumeLimit(c.env.DB, policy.limits.register, await clientKey(c), c.now);
    await policy.mayRegister(c, callsign);
    await turnstile(c, 'register', optionalString(body, 'turnstileToken', 4096));
    const clash = await c.env.DB.prepare(
      "SELECT 1 AS taken FROM players WHERE callsign = ?1 UNION ALL SELECT 1 FROM player_aliases WHERE callsign = ?1 AND status = 'approved' LIMIT 1",
    )
      .bind(callsign)
      .first();
    if (clash) throw fail('CALLSIGN_TAKEN', takenMessage(callsign));

    const key = cc.generateAccessKey();
    const verifier = (await cc.accessKeyVerifier(key.raw))!;
    const session = await newSessionStatement(c.env.DB, { callsign }, c.now);
    const db = c.env.DB;
    try {
      // One transaction: UNIQUE(callsign) makes concurrent claims atomic.
      await db.batch([
        db.prepare('INSERT INTO players (callsign, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)').bind(callsign, 'active', c.now),
        db
          .prepare("INSERT INTO credentials (player_id, kind, verifier, created_at) SELECT id, 'access_key', ?2, ?3 FROM players WHERE callsign = ?1")
          .bind(callsign, verifier, c.now),
        session.stmt,
        ...audit(db, { at: c.now, playerId: null, callsign, action: 'register' }),
      ]);
    } catch (e) {
      if (/UNIQUE constraint failed: players\.callsign/i.test(String(e))) throw fail('CALLSIGN_TAKEN', takenMessage(callsign));
      throw e;
    }
    c.log('info', 'player_registered', {});
    c.responseHeaders.append('Set-Cookie', sessionCookie(identity, session.token, SESSION_TTL_SECONDS));
    return jsonResponse({ principal: view(await principalFor(db, { callsign }, session.expiresAt)), accessKey: key.display }, { status: 201 });
  }

  async function login(c: RequestContext<E>): Promise<Response> {
    assertSameOrigin(c);
    const body = requireObject(await readJson(c.request, 16 * 1024));
    const callsign = parseCallsign(body);
    const accessKey = requireString(body, 'accessKey', 64);
    const ip = await clientKey(c);
    const db = c.env.DB;
    // Per client: every attempt is counted before the key is checked (one atomic statement, so a
    // parallel burst can't slip past), and given back when the key is right.
    await consumeLimit(db, policy.limits.loginFailPerClient, ip, c.now);
    const kind = classifyAccessKey(identity, accessKey);
    const verifier = kind && 'raw' in kind ? await cc.accessKeyVerifier(kind.raw) : null;
    const row = verifier ? await db.prepare(SELECT_LIVE_KEY).bind(callsign, verifier).first<{ id: number; callsign: string; status: string }>() : null;
    if (!row) {
      c.log('warn', 'login_failed', {});
      // Per callsign: failures only, counted after the check, so the owner's correct key always
      // works however many wrong ones others send (keys have 130 random bits).
      await consumeLimit(db, policy.limits.loginFailPerCallsign, callsign, c.now);
      throw fail('INVALID_CREDENTIALS', 'Callsign or access key is incorrect.', kind && 'wrongProduct' in kind ? { wrongProduct: true } : undefined);
    }
    await refundStatement(db, policy.limits.loginFailPerClient, ip, c.now).run();
    if (row.status === 'suspended') throw fail('ACCOUNT_SUSPENDED', 'This account is suspended. Please contact your club organiser.');
    const session = await newSessionStatement(db, { id: row.id }, c.now);
    await session.stmt.run();
    c.responseHeaders.append('Set-Cookie', sessionCookie(identity, session.token, SESSION_TTL_SECONDS));
    return jsonResponse({ authenticated: true, principal: view(await principalFor(db, { id: row.id }, session.expiresAt)) });
  }

  async function recover(c: RequestContext<E>): Promise<Response> {
    assertSameOrigin(c);
    const body = requireObject(await readJson(c.request, 16 * 1024));
    const callsign = parseCallsign(body);
    const code = requireString(body, 'recoveryCode', 64);
    const db = c.env.DB;
    await consumeLimit(db, policy.limits.recover, await clientKey(c), c.now);
    await turnstile(c, 'recover', optionalString(body, 'turnstileToken', 4096));
    const verifier = await cc.recoveryCodeVerifier(code);
    const row = verifier
      ? await db
          .prepare(
            `SELECT k.id AS credential_id, p.id AS player_id, p.callsign, p.status FROM players p JOIN credentials k ON k.player_id = p.id
              WHERE ${who} AND p.status <> 'deleted' AND k.kind = 'recovery_code' AND k.verifier = ?2
                AND k.used_at IS NULL AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > ?3)`,
          )
          .bind(callsign, verifier, c.now)
          .first<{ credential_id: number; player_id: number; callsign: string; status: string }>()
      : null;
    const invalid = () => fail('RECOVERY_INVALID', 'The recovery code is invalid, expired or already used. Ask your organiser for a new one.');
    if (!row) {
      // Failures only, counted after the check: a valid code always works (as for sign-in).
      if (policy.limits.recoverFailPerCallsign) await consumeLimit(db, policy.limits.recoverFailPerCallsign, callsign, c.now);
      throw invalid();
    }
    if (row.status === 'suspended') throw fail('ACCOUNT_SUSPENDED', 'This account is suspended. Please contact your club organiser.');
    const key = cc.generateAccessKey();
    const newVerifier = (await cc.accessKeyVerifier(key.raw))!;
    const session = await newSessionStatement(db, { id: row.player_id }, c.now);
    const results = await db.batch([
      db.prepare('UPDATE credentials SET used_at = ?2 WHERE id = ?1 AND used_at IS NULL').bind(row.credential_id, c.now),
      db.prepare("UPDATE credentials SET revoked_at = ?2 WHERE player_id = ?1 AND kind = 'access_key' AND revoked_at IS NULL").bind(row.player_id, c.now),
      db.prepare('UPDATE sessions SET revoked_at = ?2 WHERE player_id = ?1 AND revoked_at IS NULL').bind(row.player_id, c.now),
      db
        .prepare("INSERT INTO credentials (player_id, kind, verifier, created_at, created_by) VALUES (?1, 'access_key', ?2, ?3, 'recovery')")
        .bind(row.player_id, newVerifier, c.now),
      session.stmt,
      ...audit(db, { at: c.now, playerId: row.player_id, callsign: row.callsign, action: 'recover' }),
    ]);
    if ((results[0]?.meta.changes ?? 0) !== 1) throw invalid();
    c.responseHeaders.append('Set-Cookie', sessionCookie(identity, session.token, SESSION_TTL_SECONDS));
    return jsonResponse({ principal: view(await principalFor(db, { id: row.player_id }, session.expiresAt)), accessKey: key.display });
  }

  async function rotateKey(c: RequestContext<E>): Promise<Response> {
    assertSameOrigin(c);
    const p = await requireSession(c);
    const key = cc.generateAccessKey();
    const verifier = (await cc.accessKeyVerifier(key.raw))!;
    const db = c.env.DB;
    await db.batch([
      db.prepare("UPDATE credentials SET revoked_at = ?2 WHERE player_id = ?1 AND kind = 'access_key' AND revoked_at IS NULL").bind(p.playerId, c.now),
      db.prepare("INSERT INTO credentials (player_id, kind, verifier, created_at) VALUES (?1, 'access_key', ?2, ?3)").bind(p.playerId, verifier, c.now),
      db.prepare('UPDATE sessions SET revoked_at = ?3 WHERE player_id = ?1 AND id <> ?2 AND revoked_at IS NULL').bind(p.playerId, p.sessionId, c.now),
      ...audit(db, { at: c.now, playerId: p.playerId, callsign: p.callsign, action: 'rotate-key' }),
    ]);
    const { sessionId: _s, ...principal } = p;
    return jsonResponse({ principal: view(principal), accessKey: key.display });
  }

  async function logout(c: RequestContext<E>): Promise<Response> {
    assertSameOrigin(c);
    let all = false;
    if ((c.request.headers.get('Content-Length') ?? '0') !== '0' || c.request.body) {
      const body = await readJson(c.request, 16 * 1024).catch(() => ({}));
      all = typeof body === 'object' && body !== null && (body as { all?: unknown }).all === true;
    }
    const p = await getPrincipal(c);
    if (p) {
      const db = c.env.DB;
      if (all)
        await db.batch([
          db.prepare('UPDATE sessions SET revoked_at = ?2 WHERE player_id = ?1 AND revoked_at IS NULL').bind(p.playerId, c.now),
          ...audit(db, { at: c.now, playerId: p.playerId, callsign: p.callsign, action: 'logout-all' }),
        ]);
      else await db.prepare('UPDATE sessions SET revoked_at = ?2 WHERE id = ?1').bind(p.sessionId, c.now).run();
    }
    c.responseHeaders.append('Set-Cookie', clearSessionCookie(identity));
    return jsonResponse({ ok: true, revoked: p ? (all ? 'all' : 'current') : 'none' });
  }

  async function me(c: RequestContext<E>): Promise<Response> {
    const p = await getPrincipal(c);
    if (!p) return jsonResponse({ authenticated: false, principal: null });
    const { sessionId: _s, ...rest } = p;
    return jsonResponse({ authenticated: true, principal: view(rest) });
  }

  /**
   * Statements that issue a one-time recovery code for a player (organiser tooling): revoke earlier
   * unused codes, store the new code's verifier with an expiry, and end every session. The caller
   * adds its own audit row and prints `display` once.
   */
  async function recoveryCodeStatements(db: D1Database, playerId: number, now: number, ttlSeconds = 72 * 3600) {
    const raw = cc.generateSecretRaw();
    const verifier = (await cc.recoveryCodeVerifier(raw))!;
    const display = `${identity.keyPrefix}-${raw.match(/.{1,4}/g)!.join('-')}`;
    const statements = [
      db
        .prepare("UPDATE credentials SET revoked_at = ?2 WHERE player_id = ?1 AND kind = 'recovery_code' AND used_at IS NULL AND revoked_at IS NULL")
        .bind(playerId, now),
      db
        .prepare(
          "INSERT INTO credentials (player_id, kind, verifier, created_at, created_by, expires_at) VALUES (?1, 'recovery_code', ?2, ?3, 'organiser', ?4)",
        )
        .bind(playerId, verifier, now, now + ttlSeconds),
      revokeAllSessionsStatement(db, playerId, now),
    ];
    return { display, expiresAt: now + ttlSeconds, statements };
  }

  function revokeAllSessionsStatement(db: D1Database, playerId: number, now: number): D1PreparedStatement {
    return db.prepare('UPDATE sessions SET revoked_at = ?2 WHERE player_id = ?1 AND revoked_at IS NULL').bind(playerId, now);
  }

  return {
    identity,
    crypto: cc,
    clientKey,
    getPrincipal,
    requireSession,
    register,
    login,
    recover,
    rotateKey,
    logout,
    me,
    recoveryCodeStatements,
    revokeAllSessionsStatement,
  };
}

export type Auth<E extends AuthEnv = AuthEnv> = ReturnType<typeof createAuth<E>>;
export { HttpError };
