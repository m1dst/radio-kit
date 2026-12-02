# Changelog

## Unreleased

Local, unpublished work pulled forward by Worked All features 003 and 004 (001 tasks noted).

### Added
- `dxcc`: `diffCountryFiles`, `mergeDiffs`, update checks (`checkForUpdate`, `fetchCountryFile`,
  `checkSanity`, `isNewer`, `peekVersionMarker`), staged parsing (`splitCountryFile`,
  `mergeCompiledTables`) (001 T035, T036, T042, T043; Worked All 003).
- `ops`: `openD1` over wrangler's `getPlatformProxy`, local or remote (Worked All 003).
- `http`: router, JSON body limits, error envelope, security headers, origin check, request log
  (001 T063, T068; Worked All 004).
- `auth`: `defineProductIdentity`, `createAuth(identity, policy)`, access keys, recovery codes,
  sessions, rate limits, Turnstile (001 T061, T062, T065–T067; Worked All 004).
- `web`: router, API client, remembered key, `KeyDialog` (with an optional password-manager form),
  `RememberKeyCheckbox` (001 T078, T081; Worked All 004).
- Test projects `pure`, `ops`, `workers`, `web` (001 T006).

### Changed (contract)
- `audit_log` is no longer a kit-required table: `auth` writes audit rows only through
  `AuthPolicy.audit`, which receives facts (player id, callsign, action) so each product formats
  its own row. War Machines keeps its table and needs no migration.
