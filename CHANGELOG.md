# Changelog

## 0.12.0 — 2026-12-24

For Worked All's primary callsign switch (spec 040).

### Added
- `./auth`: `AuthPolicy.signInWithAliases` (default `false`). When on, `login` and `recover` also
  accept an approved alias (`player_aliases.status = 'approved'`) as the callsign, for the same
  player and key. The session and the returned principal are the player's, with `callsign` the
  primary; audit facts carry the primary. A revoked or unknown callsign fails exactly like a wrong
  key (`INVALID_CREDENTIALS`, `RECOVERY_INVALID`). Rate limits are unchanged: the per-callsign
  failure bucket is keyed by the callsign typed. With the flag off, sign-in is as in 0.11.1.

### Changed
- `./auth`: sign-in and recovery create the session and load the principal by player id rather than
  by callsign. No change to tables, error codes or responses.

## 0.11.1 — 2026-12-16

### Fixed
- `./ham`: `modeGroupMembers` builds its lists on first call instead of at import. Work done at import
  can't be tree-shaken, so every product importing `./ham` carried it in its bundle (Worked All's main
  chunk grew by about 0.5 KB gzipped without calling it).

## 0.11.0 — 2026-12-16

For Worked All's ADIF log download (spec 035).

### Added
- `./adif`: writing ADIF 3.1.4, the parser's inverse. `adifField(name, value)` writes one
  `<NAME:LEN>value ` field with LEN in UTF-8 bytes, leaves out empty values and throws `RangeError`
  for a name other than letters, digits and `_` (what `parseAdif` reads). `adifHeader({ programId, programVersion?, createdAt?, text? })`
  writes the header. `qsoToAdif(qso)` writes one record from an `AdifQso` (the `QsoInput` keys, with
  one Unix-seconds `qsoAt` for QSO_DATE and TIME_ON, plus `extra` fields such as `APP_…`), with
  fields in a fixed order. Round-trip tested against `parseAdif` and `recordToQsoInput` over the
  ADIF fixtures. 100,000 contacts take about 250 ms in workerd (`bench/adif-write.bench-test.ts`).

## 0.10.0 — 2026-12-14

For War Machines' mode groups (spec 019).

### Added
- `./ham`: `modeGroupMembers(group)` lists every mode name that `modeGroup` puts in `cw`, `phone`
  or `digital` on its own, as normalised modes, sorted and frozen (`cw` is just `CW`; `other` has no
  list, since it also takes every unrecognised mode). A product can store a group's list to fix its
  members at one moment, so a later kit version that moves a mode doesn't change what it saved.
  New type `ListedModeGroup`.

## 0.9.0 — 2026-12-13

For Worked All's QRZ logbook sync (spec 032).

### Added
- `./qrz`: reading a QRZ.com logbook through the Logbook API's `FETCH`. `buildFetchOptions` builds
  only `MAX` (1–250), `AFTERLOGID`, `MODSINCE`, `BETWEEN` and `TYPE:LOGIDS`, so a relay can't be
  used to write. `qrzFetch` makes one form POST (15 s timeout, injected `fetch`, optional stand-in
  address); `decodeReply` reads raw, entity- or URL-encoded ADIF, log id lists and empty replies, and
  throws `QrzRefused`, `QrzLimited`, `QrzUnavailable` or `QrzUnreadable`, whose messages never carry
  the key or the reply; `qrzRecords` pairs records with their `app_qrzlog_logid`; `qrzUserAgent`.
- `./auth`: `sealSecret` / `openSecret`, AES-256-GCM under an HKDF-SHA256 key from a deployment
  secret (≥ 32 bytes), a fresh IV per seal and caller-chosen AAD.

## 0.8.0 — 2026-12-13

For Worked All's weekly club newsletter (spec 031).

### Added
- `./email`: HTML email building blocks that mail clients agree on (Gmail, Outlook web and Windows,
  Yahoo, Apple Mail): `shell` (a 600 px centred column with the colour-scheme meta and a hidden
  preheader), `headerBand`, `statTiles`, `card`, `progressBar` (table cells), `button` (with VML for
  Outlook), `escapeHtml`, and `assertEmailSafe`, which refuses SVG, scripts, linked style sheets,
  `@import`, pictures without an absolute address, size and alt, and anything over Gmail's 100 KB.
- `./email`: `imageSize(bytes)` reads a PNG's or JPEG's width and height (null for anything else, as
  WebP doesn't show in Outlook on Windows), and `fitSize` scales a size into a box, for a logo's `<img>`.

## 0.7.0 — 2026-12-13

For Worked All's Year on the Air (spec 029).

### Added
- `./ham`: `modeGroup(mode, submode?)` groups a mode as `cw`, `phone` (including digital voice),
  `digital` (ADIF data modes and their submodes, such as FT8, FT4, RTTY, PSK31, JS8) or `other`
  (picture modes such as SSTV, and anything unrecognised).

## 0.6.0 — 2026-12-12

For Worked All's country flags (spec 028).

### Added
- `./flags`: `ENTITY_FLAGS`, a table giving every entity in the AD1C country file (keyed by primary
  prefix, so the CQ/WAE-only entities too) a flag, with the reason where it borrows one or shows the
  placeholder. Also `flagForEntity`, `flagForCallsign` (null when the callsign has no entity) and
  `unmappedEntities` (for spotting entities a newer country file adds).
- `./flags/png/<code>.png`: 258 pictures at 32 × 24 (about 126 KB in all; median about 500
  bytes), rendered from flag-icons 7.8.0 (MIT, licence in `src/flags/LICENSE-flag-icons.txt`). The
  placeholder is drawn from `src/flags/placeholder.svg`.
- `npm run flags:snapshot -- <cty.dat>` and `npm run flags:render`, which regenerate the entity snapshot
  and the pictures (the same bytes on every run). Dev dependencies `flag-icons` and
  `@resvg/resvg-js` are used only by these scripts.

## 0.5.0 — 2026-12-12

For Worked All's entrant avatars (spec 027).

### Added
- `./image`: `inspectRaster(bytes)` walks the whole container of a PNG, JPEG or WebP file without
  decoding pixels and accepts it only as a single still picture: no EXIF, XMP, text chunks,
  comments or colour profiles (which can carry the camera, date or place), no animation, no unknown
  chunks or segments, no bytes after the end, valid PNG CRCs and a matching RIFF size. It returns
  the type, width and height, or a plain reason. `stripMetadata(bytes)` removes those hidden details
  (and trailing bytes) so a browser can clean its own encoder's output (Chromium's canvas JPEG and
  WebP embed an sRGB profile) before upload. Tested with hand-built files and real Chromium output.

## 0.4.0 — 2026-12-12

For Worked All's certificate redesign; approved for release by the owner on 2026-12-12.

### Added
- `./qr`: `qrMatrix(text)` draws a QR code (byte mode, error correction level M, versions 1 to
  10, up to `MAX_BYTES` = 213 bytes) as rows of modules, `true` for dark, without the quiet zone.
  Moved from War Machines' `apps/web/src/lib/certificate/qr.ts` (spec 016) with its tests, which
  check it against ISO/IEC 18004's published values and read every code back with an independent
  reader. Worked All's certificates use it for the verify link; War Machines can switch to it.

## 0.3.0 — 2026-12-08

From the security review of Worked All and War Machines (2026-12-08); approved by the owner on
2026-12-08.

### Added
- `./ops`: `ensureApiRateLimit` makes sure a site's Cloudflare zone has the `/api/` flood-guard
  rate-limiting rule (per IP, 100 requests per 10 seconds, block for 10 seconds; the Free plan's
  one rule, shared by sites on one zone). It never replaces or edits a rule and never throws:
  anything refused becomes a warning with the dashboard steps (`manualRateLimitSteps`,
  `describeRateLimit`). Needs a token with Zone WAF: Edit (ADR-0006).

## 0.2.1 — 2026-12-08

From a security review of Worked All (2026-12-08); approved for release by the owner on 2026-12-08.

### Fixed
- Sign-in: a stranger could lock an entrant out by sending wrong keys for their callsign (the
  per-callsign limit refused the owner's correct key too). The per-callsign limit now counts
  failures only, after the key is checked, so a correct key always signs in; past the limit a
  wrong key gets `RATE_LIMITED` as before. The same for recovery codes (`recoverFailPerCallsign`).
  Keys and codes have 130 random bits, so this costs nothing against guessing.
- Rate limits: `consumeLimit` counted after checking, so a burst of parallel requests could all
  pass. It now counts and checks in one statement (`INSERT … RETURNING count`); refused attempts
  count within their window. Sign-in counts every attempt per client address up front and gives
  it back (`refundStatement`, new) when the key is right.

## 0.2.0 — 2026-12-05

For Worked All 021 (club look and feel); approved for release by the owner on 2026-12-05.

### Added
- `./branding`: the club logo checks (`sniffImageType`, `checkLogoBytes`, `logoDataUri`,
  `parseLogoDataUri`; PNG, JPEG or WebP judged by the bytes, at most 60,000 bytes, SVG refused
  with its own reason) and address checks (`isValidClubUrl`, `isValidContactEmail`). Moved from
  War Machines' `packages/shared/src/logo.ts` with the same names and rules, so both sites keep
  one copy (constitution VI); War Machines adopts it in its own time.

## 0.1.0 — 2026-12-04

The first release (Worked All 013). Work pulled forward by Worked All features 003 to 012 (001 tasks
noted), until now used through a local folder link. Prepared on 2026-12-03; the work of Worked All
016–020, done before any tag, is part of it (owner decision, 2026-12-04).

### Added
- Browser-safe subpaths `./http/errors`, `./auth/keys` and `./imports/types`, for code compiled
  for both the browser and the Worker without Workers types (War Machines spec 011, Worked All 017).
- ADIF: `MY_POTA_REF`, `MY_SOTA_REF` and `MY_WWFF_REF` as `myPotaRef`, `mySotaRef` and
  `myWwffRef`, read with `{ extended: true }` and upper-cased like the other references
  (Worked All 016).
- War Machines characterisation: `src/ham/war-machines-characterisation.test.ts` compares the kit
  with War Machines' outputs captured at `048f1ea` (fixtures in
  `test/fixtures/characterisation/war-machines-048f1ea/`); the accepted differences D1 and D2 are
  listed in the test (Worked All 017).
- Lint rules (`eslint.config.js`): War Machines' rules, plus bans on dynamic code and `Math.random`
  in shipped code. The kit passes with no code change (Worked All 018).
- The release check runs `npm run lint` and `npm run format:check` after the tag check;
  `--skip-tests` doesn't skip them (Worked All 018).
- `ops` (feature): the kit-pin check, `kitPinProblems` and `src/ops/check-kit-pin.ts [--strict]`
  (Worked All 018; 001 T048, T050). A folder link is pending in local mode and refused in strict
  mode.
- `ops` (feature): the no-duplicates scan, `duplicateProblems` and
  `src/ops/check-no-duplicates.ts [--allowed <file.json>]` (Worked All 018; 001 T085).
- `ops` (feature): installation guards, `installationProblem`/`assertInstallation` (a record
  naming another product) and `databaseOwner`/`databaseOwnerProblem`/`assertDatabaseOwner` (a
  database whose first migration isn't the product's, or with tables but no migration history),
  with `InstallationRefused` (Worked All 018; 001 T076, T080).
- `auth` (feature): `identityClashes` and `assertNoIdentityClash` (Worked All 018).
- Forkability test (`test/forkability.test.ts`): no owner or club name, and no installation's ids,
  addresses or tokens, in the kit's code (Worked All 018; 001 T049).
- Decision records `docs/decisions/0001`–`0005`, and a pull-request template with Consumer impact
  and Rollback (Worked All 018; 001 T008, T051).
- `dxcc` (feature): the reference corpus, `buildCorpus`, `runCorpus` and `SPECIAL_CASES`, and
  `npm run corpus -- --cty <file>` (Worked All 020; 001 T046). The AD1C file VER20261130 agrees
  7,615/7,615 (`docs/corpus/cty-VER20261130.md`; the file itself is never committed).
- `npm run bench`: the country lookup's speed in workerd (Worked All 020; 001 T045). Load ≤ 3 ms
  (001's 2 ms, settled by the owner), 500 lookups < 1 ms.
- `scripts/release-check.ts` (`npm run release:check`): version, changelog, a clean tree, no
  existing tag, typecheck and tests; prints the owner's push and tag steps (Worked All 013).
- `dxcc`: `diffCountryFiles`, `mergeDiffs`, update checks (`checkForUpdate`, `fetchCountryFile`,
  `checkSanity`, `isNewer`, `peekVersionMarker`), staged parsing (`splitCountryFile`,
  `mergeCompiledTables`) (001 T035, T036, T042, T043; Worked All 003).
- `ops`: `openD1` over wrangler's `getPlatformProxy`, local or remote (Worked All 003).
- `ops`: product-neutral backup and restore (Worked All 008; re-derived from War Machines'
  scripts, which are unchanged): `createBackup` (SQL export plus a manifest without personal
  data), `restoreBackup` (checksum, a "newer site" check by migrations, a guarded non-empty
  target with a pre-restore backup, drop in foreign-key order, load through a D1 binding with
  bound parameters, migrate, verify; recovery advice on a part-way failure), `encryptBackup` /
  `decryptBackup` (AES-256-GCM, scrypt, a product's 6-byte magic), `dropOrder`, the dump format
  (`splitStatements`, `parseInsert`, `dumpDatabase`), and a `WranglerRunner`. War Machines keeps
  its own copy until its owner adopts these.
- `random`: a seeded, platform-independent PRNG (cyrb128 → xoshiro128**: `Prng` with
  `nextUint32`, `nextInt`, `shuffle`), re-derived from War Machines' game engine (unchanged), for
  Worked All 011's Bingo cards. War Machines keeps its copy until its owner adopts this one.
- `ops`: setup, deploy, doctor and CI tooling (Worked All 009; re-derived from War Machines'
  scripts, which are unchanged): account and D1 operations (`whoami`, `listD1`/`findD1`/`ensureD1`,
  `d1Info`, `applyMigrations`, `pendingMigrations`, `secretNames`, `putSecret` with the value on
  stdin, `deployWorker` with new secrets in a temporary 0600 file, `timeTravelBookmark`,
  `CloudflareLimitError`), `renderWranglerConfig` and `isValidCustomDomain`, `productVersion` and
  `buildId`, smoke helpers (`waitForHealthy`, `waitForVersion`, `runSmoke`), git helpers
  (`resolveBase`, `changedFiles`, `trackedFiles`, `fileAtRevision`), and the CI checks
  (`migrationProblems`, the portability scan with `KIT_RULES`, `rollbackNoteProblems`). The
  `WranglerRunner` takes `stdin` and `env`; `wranglerRunnerFor(bin)` and `wranglerBinPath()` are new.
- `http`: router, JSON body limits, error envelope, security headers, origin check, request log
  (001 T063, T068; Worked All 004).
- `auth`: `defineProductIdentity`, `createAuth(identity, policy)`, access keys, recovery codes,
  sessions, rate limits, Turnstile (001 T061, T062, T065–T067; Worked All 004).
- `web`: router, API client, remembered key, `KeyDialog` (with an optional password-manager form),
  `RememberKeyCheckbox` (001 T078, T081; Worked All 004).
- Test projects `pure`, `ops`, `workers`, `web` (001 T006).
- `imports`: the idempotent, resumable batch protocol moved from War Machines (ADR-0011):
  `parseImportBatch`, `handleImportBatch` over a product `ImportStore`, `importStatus`,
  `recentImports`; scope ids are opaque (War Machines months, Worked All contests)
  (001 T064, T069; Worked All 005). Differences from War Machines' route: the import row is
  claimed before the batch is prepared, so concurrent first batches of one upload share one id
  (War Machines could fail a foreign key there); stores may report in-batch duplicates and read
  each batch's D1 results (`afterApply`, for rows-written accounting).
- `web`: `sendImport` (ordered batches, resume from `batchesReceived`, bounded retries; reads the
  HTTP shape `ImportBatchResponse`, with the import as `import`) and
  `newImportToken` (Worked All 005).

### Changed
- `dxcc` (feature, minor typing change): a compiled table loads as a read-only view over the parsed
  JSON instead of copying every prefix into a `Map`: load in workerd 4.4 ms → about 2 ms, results
  identical (Worked All 020). Consumer impact: `CountryTable.aliases` and `exactCalls` are
  `ReadonlyMap` (a `CountryFile` from the parser keeps `Map`); both products compile unchanged.
- `npm test` names its four projects, so the benchmark stays opt-in.
- Formatting: every file matches Prettier; byte-compared fixtures (`src/auth/__golden__`,
  `fixtures`) are excluded instead of reformatted (Worked All 018).
- `typescript` is an optional peer dependency (the no-duplicates scan parses code with it).
- The DXCC tests use a synthetic callsign (Worked All 018, forkability).

### Changed (contract)
- `audit_log` is no longer a kit-required table: `auth` writes audit rows only through
  `AuthPolicy.audit`, which receives facts (player id, callsign, action) so each product formats
  its own row. War Machines keeps its table and needs no migration.

### Notes for consumers
- Additive. Products should run `check:kit-pin` and `check:no-duplicates` in their checks, and call
  the installation guards in setup, deploy and doctor before any change; both products now do.
- War Machines (spec 011, Worked All 017) now uses the kit throughout. No kit setting changed for
  it: its backups pass the magic `WMBAK2` through `BackupProduct`, and its Wrangler commands use the
  default runner. The accepted differences D1–D19 are in Worked All's
  `specs/017-war-machines-on-kit/contracts/differences.md`.
