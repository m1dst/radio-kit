-- radio-kit: the D1 schema `auth` and `imports` require (001 contracts/schema.md).
-- The kit ships no migrations; each product's own migrations create these tables with at least
-- these columns, constraints and indexes. Names and definitions are War Machines'
-- (migrations/0001_initial.sql), adopted as-is so War Machines needs no migration. Products may add
-- columns and tables (War Machines adds players.display_name and players.deletion_requested_at;
-- Worked All adds none). `audit_log` is NOT kit-required: audit rows are written through
-- `AuthPolicy.audit` into each product's own table (Worked All 004 research R2).

CREATE TABLE players (
  id         INTEGER PRIMARY KEY,
  callsign   TEXT    NOT NULL UNIQUE,
  status     TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE player_aliases (
  id         INTEGER PRIMARY KEY,
  player_id  INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  callsign   TEXT    NOT NULL UNIQUE,
  status     TEXT    NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'revoked')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_aliases_player ON player_aliases (player_id);

CREATE TABLE credentials (
  id         INTEGER PRIMARY KEY,
  player_id  INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  kind       TEXT    NOT NULL CHECK (kind IN ('access_key', 'recovery_code')),
  verifier   TEXT    NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  created_by TEXT    NOT NULL DEFAULT 'player',
  expires_at INTEGER,
  used_at    INTEGER,
  revoked_at INTEGER
);
CREATE UNIQUE INDEX uq_live_access_key ON credentials (player_id) WHERE kind = 'access_key' AND revoked_at IS NULL;
CREATE INDEX idx_credentials_player ON credentials (player_id, kind);

CREATE TABLE sessions (
  id           INTEGER PRIMARY KEY,
  player_id    INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  token_hash   TEXT    NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at   INTEGER
);
CREATE INDEX idx_sessions_player ON sessions (player_id);
CREATE INDEX idx_sessions_expiry ON sessions (expires_at);

CREATE TABLE registration_allowlist (
  callsign   TEXT PRIMARY KEY,
  note       TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE imports (
  id                  TEXT    PRIMARY KEY,
  player_id           INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  client_token        TEXT    NOT NULL,
  mode                TEXT    NOT NULL CHECK (mode IN ('merge', 'replace')),
  replace_games_json  TEXT    NOT NULL DEFAULT '[]',
  source              TEXT,
  status              TEXT    NOT NULL DEFAULT 'receiving' CHECK (status IN ('receiving', 'completed')),
  batch_count         INTEGER NOT NULL,
  records_received    INTEGER NOT NULL DEFAULT 0,
  records_accepted    INTEGER NOT NULL DEFAULT 0,
  records_duplicate   INTEGER NOT NULL DEFAULT 0,
  records_rejected    INTEGER NOT NULL DEFAULT 0,
  records_removed     INTEGER NOT NULL DEFAULT 0,
  affected_games_json TEXT    NOT NULL DEFAULT '[]',
  completion_nonce    TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  completed_at        INTEGER,
  UNIQUE (player_id, client_token)
);
CREATE INDEX idx_imports_player ON imports (player_id, created_at);

CREATE TABLE import_batches (
  import_id    TEXT    NOT NULL REFERENCES imports (id) ON DELETE CASCADE,
  batch_index  INTEGER NOT NULL,
  record_count INTEGER NOT NULL,
  accepted     INTEGER NOT NULL,
  duplicate    INTEGER NOT NULL,
  rejected     INTEGER NOT NULL,
  received_at  INTEGER NOT NULL,
  PRIMARY KEY (import_id, batch_index)
);

CREATE TABLE rate_limits (
  bucket       TEXT    PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);
