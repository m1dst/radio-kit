# radio-kit

Shared amateur-radio and platform foundations for SDARC club websites:
[War Machines](https://github.com/m1dst/warmachines) and Worked All.

> **Status:** 0.1.0 prepared (2026-12-04), not yet tagged; both products use it through a folder link until the
> owner releases it. See Worked All `specs/001-radio-kit-foundations/` for the specification,
> plan and tasks.

| Module | Contents |
|---|---|
| `@sdarc/radio-kit/adif` | ADIF parser and record extraction (`recordToQsoInput(r, { extended })`) |
| `@sdarc/radio-kit/ham` | Callsigns, bands, modes, UTC time, Maidenhead, `locatorCentre`, `distanceKm`, QSO normalisation, station resolution, fingerprints |
| `@sdarc/radio-kit/dxcc` | AD1C `cty.dat` parsing, country lookup, CQ WPX prefixes, compiled tables |
| `@sdarc/radio-kit/auth` | Product identity, access keys, sessions, recovery, rate limits (`/auth/keys` is browser-safe) |
| `@sdarc/radio-kit/http` | Router, error envelope, body limits, security headers, same-origin checks (`/http/errors` is browser-safe) |
| `@sdarc/radio-kit/imports` | The import batch protocol and its handler (`/imports/types` is browser-safe) |
| `@sdarc/radio-kit/web` | Unstyled web plumbing: API client, remembered key, key dialog, upload sender |
| `@sdarc/radio-kit/ops` | Organiser tooling: D1 access, backup and restore, Wrangler and Cloudflare helpers, config rendering, versions, smoke checks, the zone's `/api/` rate-limiting rule, and the CI checks (migrations, portability, rollback note, kit pin, no duplicates, installation guards) |
| `@sdarc/radio-kit/random` | Seeded PRNG |
| `@sdarc/radio-kit/branding` | Club logo checks (PNG, JPEG or WebP judged by content, ≤ 60,000 bytes, no SVG; data URIs) and club website / contact email checks |
| `@sdarc/radio-kit/testing` | Test helpers (`adif()`, `fakeFetch()`) |

The package ships **TypeScript source**. Run scripts with `tsx`; plain `node` refuses TypeScript
under `node_modules`. A product runs the kit's checks with
`tsx node_modules/@sdarc/radio-kit/src/ops/check-kit-pin.ts [--strict]` and
`tsx node_modules/@sdarc/radio-kit/src/ops/check-no-duplicates.ts [--allowed <file.json>]`.

The real `cty.dat` is never committed; tests use synthetic files in `fixtures/cty/`.

Decisions: [docs/decisions/](docs/decisions/) (one package with subpath exports; TypeScript source;
tag pinning; product identity; the country file never committed; deploys add the `/api/` rate-limiting rule). Before tagging, run
`npm run release:check`.

Licence: MIT.
