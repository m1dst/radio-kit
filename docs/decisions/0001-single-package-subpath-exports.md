# ADR-0001: One package with subpath exports

**Status:** Accepted · **Date:** 2026-12-01 (recorded 2026-12-04) · **Source:** Worked All 001
research R1

## Context
The kit holds several foundations (ADIF, ham radio rules, DXCC, auth, HTTP, imports, ops, web,
random, testing). Products install it from a git tag. npm can't install a sub-directory of a git
repository, so a monorepo of packages would need a registry or one repository per module.

## Decision
radio-kit is one npm package, `@sdarc/radio-kit`. Each module is a subpath export
(`@sdarc/radio-kit/adif`, `/ham`, `/dxcc`, `/auth`, `/http`, `/imports`, `/ops`, `/web`, `/random`,
`/testing`), plus a few browser-safe leaf paths (`/auth/keys`, `/http/errors`, `/imports/types`).

## Consequences
- One repository, one tag and one changelog for every module.
- A product uses only what it imports. Bundlers include only imported modules, so a Worker never
  ships `ops` or `web` code.
- A module's public surface is its `index.ts`; anything not exported there is internal.

## Alternatives
- A workspaces monorepo with a package per module: npm can't consume it from git.
- Publishing to the npm registry: needs an organisation and a token; tags were chosen instead.
- Git submodules: awkward for forks, and they bypass the lock file.
