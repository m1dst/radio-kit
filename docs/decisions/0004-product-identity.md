# ADR-0004: Product identity

**Status:** Accepted · **Date:** 2026-12-01 (recorded 2026-12-04) · **Source:** Worked All 001
research R4, contracts/product-identity.md; Worked All 018 research R8–R9

## Context
Access keys, recovery codes and sessions are verified with hashes over a product-specific domain
string. War Machines' strings existed before the kit. Changing any of them would lock its players
out. Two products may share one Cloudflare account.

## Decision
- Every product-specific name is a field of a `ProductIdentity` that the product passes in:
  product id, key prefix, crypto domain, session cookie, IP-hash fallback salt root, manifest
  folder, backup extension, crypto domain and magic, and web storage prefix. The kit has **no
  defaults**.
- War Machines' values are frozen at its pre-kit literals; `src/auth/identities.ts` pins both
  products' identities for compatibility tests.
- `identityClashes` refuses two identities that share a product id, key prefix, crypto domain,
  session cookie, manifest folder, or backup extension, crypto domain or magic.
- One product's tools never act on another's installation: an installation record names its
  product and is refused by the other; a database whose first applied migration isn't the
  product's own (or that has tables but no migration history) is refused before any change
  (`assertInstallation`, `databaseOwner`, `assertDatabaseOwner`).

## Consequences
- A product can't inherit another's names by accident.
- The database guard needs no extra table, row or Worker setting: migrations are forward-only, so
  a product's first migration name never changes.

## Alternatives
- Deriving every name from one product id: can't reproduce War Machines' existing literals.
- A product row in each database, or a product variable on each Worker: a data change on every
  installation, or a change to both products' generated configs.
