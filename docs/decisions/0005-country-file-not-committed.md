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
  - *Update 2026-12-04 (Worked All 020):* the owner reports that the country files are distributed
    under a permissive MIT-style licence, stated at https://www.country-files.com/copyright/. The
    site refuses automated reads (HTTP 403, that page included), so the owner had it read with
    ChatGPT; the licence text itself isn't copied here. The decision stands:
    the file is still downloaded, not committed, because a committed copy goes stale. If a copy is
    ever redistributed (bundled, or committed as a fixture), its licence and copyright notice go
    with it, as MIT-style licences require. The ADIF specification's terms are still to be
    confirmed (001 T056).
- Lookups always use the version an installation downloaded, recorded with its results.

## Alternatives
- Committing `cty.dat`: stale between commits (the licence would allow it with its notice: owner report, 2026-12-04).
