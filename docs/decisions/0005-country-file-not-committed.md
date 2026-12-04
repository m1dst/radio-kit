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
    under the MIT licence, stated at https://www.country-files.com/copyright/ (its text is quoted
    below, as the owner copied it from a browser; the site refuses automated reads). The decision stands:
    the file is still downloaded, not committed, because a committed copy goes stale. If a copy is
    ever redistributed (bundled, or committed as a fixture), its licence and copyright notice go
    with it, as MIT-style licences require. The ADIF specification's terms are still to be
    confirmed (001 T056).
- Lookups always use the version an installation downloaded, recorded with its results.

## The licence (as copied by the owner on 2026-12-04)

From https://www.country-files.com/copyright/. The copyright line arrived cut off after "1994-"
(the end year and the holder are missing); check the page before quoting it in a notice.

> Copyright © 1994-
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
> associated documentation files (the “Software”), to deal in the Software without restriction,
> including without limitation the rights to use, copy, modify, merge, publish, distribute,
> sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
> NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT
> OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## The ADIF specification (001 T056, 2026-12-04)

001 T056 also asked for the ADIF specification's usage terms, recorded here. Neither
https://adif.org/ nor the current specification (https://adif.org/318/ADIF_318.htm, version 3.1.8,
updated 2026-10-12) states a copyright, licence or terms of use. The home page calls ADIF "an open
standard for exchange of data between ham radio software packages available from different
vendors", and the specification is produced by the ADIF Developers Group, open to developers, by
majority vote. The kit implements the format (reading and writing ADIF) and doesn't copy the
specification's text. Not checked: the ADIF resources pages, the PROGRAMID register and the
developers' group. The owner accepted this on 2026-12-04, closing 001 T056.

## Alternatives
- Committing `cty.dat`: stale between commits (the licence would allow it with its notice: owner report, 2026-12-04).
