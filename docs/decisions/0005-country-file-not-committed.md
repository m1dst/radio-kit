# ADR-0005: The country file is never committed

**Status:** Accepted · **Date:** 2026-12-01 (recorded 2026-12-04) · **Source:** Worked All 001
research R6

## Context
DXCC lookups use AD1C's `cty.dat`. Its redistribution terms couldn't be confirmed automatically,
and a committed copy goes stale between commits.

## Decision
- The real `cty.dat` is never committed, to the kit or to a product. The kit's updater
  (`checkForUpdate`, `fetchCountryFile`) downloads it from the default address
  (`https://www.country-files.com/cty/cty.dat`), and products store it as installation data.
- The updater identifies as a generic client with no personal details, uses conditional requests
  and checks at most once a day.
- Kit tests use small synthetic files in the same format.

## Consequences
- The project is safe whatever the file's terms turn out to be. Confirming AD1C's terms in a
  browser stays an owner step before release.
- Lookups always use the version an installation downloaded, recorded with its results.

## Alternatives
- Committing `cty.dat`: licence unclear, and stale.
