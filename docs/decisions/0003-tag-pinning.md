# ADR-0003: Products pin a release tag

**Status:** Accepted · **Date:** 2026-12-01 (recorded 2026-12-04) · **Source:** Worked All 001
research R3; Worked All ADR-0020; Worked All 018 research R4

## Context
Shared code is released with a version and adopted deliberately (both products' constitutions).
A product that follows a branch, or a folder on a developer's machine, gets unreviewed kit
changes.

## Decision
- A product depends on `github:<owner>/radio-kit#vX.Y.Z`. Its lock file records the tag's full
  commit, so a moved tag can't silently change a build.
- The kit ships the kit-pin check (`src/ops/check-kit-pin.ts`, `kitPinProblems`). It passes only
  for an exact release tag whose lock entry has the tag's version and a full commit, and only one
  copy of the kit in the lock. It refuses `link:`, paths, ranges, branches, bare commits and
  `#semver:`.
- A folder link (`file:../radio-kit`) is **pending** until the first release: allowed in local
  mode, refused in strict mode. Products run local mode until the owner tags the kit, then
  strict mode.
- The check is offline and names no owner, so a fork works unchanged.

## Consequences
- Every kit change reaches a product only through a tag, a lock-file change and the product's own
  review.
- Before the first release, products and their hosted CI use the folder link, with the kit
  checked out beside them.

## Alternatives
- Resolving the tag over the network in the check: needs a token, and the product's switch
  command already does it.
- npm `overrides` for local development: easy to commit by accident.
