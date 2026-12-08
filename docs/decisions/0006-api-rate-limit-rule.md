# ADR-0006: Deploys add the zone's /api/ rate-limiting rule

**Status:** Accepted · **Date:** 2026-12-08 · **Source:** security review of Worked All and War
Machines (2026-12-08); approved by the owner on 2026-12-08

## Context
The sites rate-limit sign-in and recovery in D1, but nothing stops one address flooding the API.
On the Free plan that can use up the Worker's 100,000 requests a day and D1's daily reads and
writes, taking the site down for everyone until the next day. A Cloudflare WAF rate-limiting
rule blocks a flood before it reaches the Worker. Making it by hand is a step every
installation would have to remember.

The Free plan allows one rate-limiting rule per zone, counted per IP (and Cloudflare location),
with a 10-second window and a 10-second block, and expressions on the path only (no host;
`matches` needs Business). Several sites can share one zone (SDARC's two are both on
`sdarc.net`).

## Decision
- `ensureApiRateLimit` (`./ops`) makes sure the site's zone has one rule, described
  `radio-kit: /api/ flood guard`: `starts_with(http.request.uri.path, "/api/")`, per IP,
  100 requests per 10 seconds, block for 10 seconds. 100 is generous on purpose: a club meeting
  can share one address. Every `/api/` path in the zone is covered, so sites sharing a zone share
  the rule.
- Products call it on deploy when a custom domain is set and `CLOUDFLARE_API_TOKEN` is present.
  The token needs **Zone WAF: Edit** on the zone, one more line in the custom-domain token setup.
- It never replaces or edits a rule. A rule with that description, or the same expression,
  counts as present, so the owner can tune it in the dashboard. With no rate-limiting rules in
  the zone it creates the phase's entry point. With other rules it adds this one at the end (on
  Free Cloudflare refuses, because the one rule is taken).
- It never fails a deploy. Anything refused (permission, quota, network) becomes a warning in the
  deploy log, with Cloudflare's message and the dashboard steps.

## Consequences
- New installations with a custom domain get flood protection with no separate step, once their
  token has the permission. Installations without a custom domain (workers.dev only) have no
  zone, so they get none; their docs say so.
- A zone whose one Free rule is used for something else keeps it; the warning says to widen that
  rule to cover `/api/` paths or remove it.
- Sign-in and recovery limits in D1 stay: the WAF rule counts per location and per 10 seconds,
  so it is a flood guard, not a guessing guard.
