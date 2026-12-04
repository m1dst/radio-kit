# ADR-0002: TypeScript source, no build step

**Status:** Accepted · **Date:** 2026-12-01 (recorded 2026-12-04) · **Source:** Worked All 001
research R2

## Context
Both products are TypeScript and already compile their own workspace packages from source with
Vite, Wrangler (esbuild), Vitest and `tsx`.

## Decision
The package exports `.ts` source directly. There is no build step and nothing generated is
committed.

## Consequences
- Consumers compile the kit with their own tools; verified for `tsx`, `tsc` (bundler resolution),
  Vitest, Vite and Wrangler. Plain `node` refuses TypeScript under `node_modules`, so the kit's
  runnable checks (`check-kit-pin`, `check-no-duplicates`) run through `tsx`.
- Consumers typecheck kit source with their own flags, so the kit compiles under the strictest
  settings either uses (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`,
  `isolatedModules`, `exactOptionalPropertyTypes`).

## Alternatives
- Compiled JavaScript and declarations on a release branch: extra release machinery and worse
  debugging across repositories.
- A `prepare` build on install: slow installs and dev dependencies on every consumer's CI.
