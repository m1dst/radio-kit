# radio-kit

Shared amateur-radio and platform foundations for SDARC club websites:
[War Machines](https://github.com/m1dst/warmachines) and Worked All.

> **Status:** local development only (`0.1.0-dev`). Not yet published. See Worked All
> `specs/001-radio-kit-foundations/` for the specification, plan and tasks.

| Module | Contents |
|---|---|
| `@sdarc/radio-kit/adif` | ADIF parser and record extraction (`recordToQsoInput(r, { extended })`) |
| `@sdarc/radio-kit/ham` | Callsigns, bands, modes, UTC time, Maidenhead, `locatorCentre`, `distanceKm`, QSO normalisation, station resolution, fingerprints |
| `@sdarc/radio-kit/dxcc` | AD1C `cty.dat` parsing, country lookup, CQ WPX prefixes, compiled tables |
| `@sdarc/radio-kit/testing` | Test helpers (`adif()`, `fakeFetch()`) |

The package ships **TypeScript source**. Run scripts with `tsx`; plain `node` refuses TypeScript
under `node_modules`.

The real `cty.dat` is never committed; tests use synthetic files in `fixtures/cty/`.

Licence: MIT.
