# radio-kit

The shared foundations of two amateur radio club websites:

- [**War Machines**](https://github.com/m1dst/warmachines): a monthly battleship-style competition
  played with your radio contacts.
- [**Worked All**](https://github.com/m1dst/worked-all): a website for running "Worked All …"
  award schemes.

radio-kit holds the code both need: reading ADIF logs, the amateur radio rules (callsigns, bands,
modes, Maidenhead locators, countries), passwordless sign-in with access keys, the web and API
plumbing, and the organiser's tooling for running a site on Cloudflare's Free plan.

It is built for those two projects rather than as a general-purpose library, but every module
stands on its own and is free to reuse under the MIT licence.

## What's inside

One package, `@sdarc/radio-kit`, with a subpath for each area:

| Import | What it does |
|---|---|
| `@sdarc/radio-kit/adif` | Reads ADIF logs and turns records into contacts |
| `@sdarc/radio-kit/ham` | Callsigns, bands, modes, UTC times, Maidenhead locators (centres, distances), contact normalisation and fingerprints |
| `@sdarc/radio-kit/dxcc` | Country lookup from AD1C's `cty.dat`, and CQ WPX prefixes |
| `@sdarc/radio-kit/auth` | Access keys, sessions, key recovery and rate limits |
| `@sdarc/radio-kit/http` | Router, error responses, body limits, security headers and same-origin checks |
| `@sdarc/radio-kit/imports` | The log upload protocol and its handler |
| `@sdarc/radio-kit/web` | Unstyled browser helpers: API client, remembered key, key dialog, upload sender |
| `@sdarc/radio-kit/ops` | Organiser tooling: D1 database access, backup and restore, Wrangler and Cloudflare helpers, version and smoke checks, the `/api/` rate-limiting rule, and CI checks |
| `@sdarc/radio-kit/random` | Seeded random numbers, so results can be reproduced and checked |
| `@sdarc/radio-kit/branding` | Checks for a club's logo, website and contact email |
| `@sdarc/radio-kit/qr` | QR codes for links on printed certificates, with no dependencies |
| `@sdarc/radio-kit/image` | Checks a PNG, JPEG or WebP is a single still picture with no hidden details, and strips them |
| `@sdarc/radio-kit/flags` | Which flag each DXCC entity shows, and the 32 × 24 pictures (flag-icons designs, MIT) |
| `@sdarc/radio-kit/testing` | Test helpers for building ADIF logs and faking `fetch` |

Some modules have browser-safe entry points (`/auth/keys`, `/http/errors`, `/imports/types`) for
use in a web app without pulling in server code.

## Using it

radio-kit isn't published to npm. Install a tagged release from GitHub:

```bash
npm install github:m1dst/radio-kit#v0.3.0
```

```ts
import { parseAdif } from '@sdarc/radio-kit/adif';
```

Releases are listed in the [changelog](CHANGELOG.md). Projects pin an exact tag, so an update is
always a deliberate change.

The package ships **TypeScript source**, not compiled JavaScript. Bundlers (Vite, Wrangler) and
[`tsx`](https://tsx.is/) handle that for you. Plain `node` refuses to run TypeScript from
`node_modules`, so run scripts that use the kit with `tsx`.

The real `cty.dat` country file is never included: download it from
[country-files.com](https://www.country-files.com/) when you need it. Tests use small synthetic
files in `fixtures/cty/`.

## Development

You need **Node.js 22.12 or newer**.

```bash
npm ci
npm test               # all test suites
npm run typecheck
npm run lint
npm run format:check
npm run release:check  # everything a release needs, before tagging
```

Design decisions are recorded in [docs/decisions/](docs/decisions/): one package with subpath
exports, TypeScript source with no build step, pinning by tag, product identity, keeping the
country file out of the repository, and the `/api/` rate-limiting rule.

## Credits

Written by **M1DST** for the [Swindon & District Amateur Radio Club](https://www.sdarc.net).

## Licence

[MIT](LICENSE).
