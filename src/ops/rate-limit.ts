/**
 * The zone's `/api/` rate-limiting rule (ADR-0006): one Cloudflare WAF rate-limiting rule that
 * blocks an address sending a flood of API requests before they reach the Worker (and its Free
 * plan quota of 100,000 requests a day).
 *
 * Free plan limits: one rate-limiting rule per zone, counted per IP (and Cloudflare location),
 * a 10-second window and a 10-second block, expressions on the path only. So the rule matches
 * every `/api/` path in the zone: two sites on one zone share it.
 *
 * `ensureApiRateLimit` never throws and never replaces or edits a rule. It looks for its rule
 * (by description) and adds it only when the zone has none:
 * - no rate-limiting rules at all: creates the phase's entry point with this rule;
 * - other rules but not this one: adds it at the end (on the Free plan Cloudflare refuses: the
 *   zone's one rule is taken, and the result says so);
 * - anything refused (a token without the zone's WAF permission, say): a warning with
 *   Cloudflare's own message and the manual steps. Deploys carry on.
 */

export const API_RATE_LIMIT_DESCRIPTION = 'radio-kit: /api/ flood guard';
export const API_RATE_LIMIT_EXPRESSION = 'starts_with(http.request.uri.path, "/api/")';
/** Per address, per 10 seconds: generous, because a club meeting can share one address. */
export const API_RATE_LIMIT_REQUESTS = 100;

const API = 'https://api.cloudflare.com/client/v4';

export interface RateLimitRule {
  description: string;
  expression: string;
  action: 'block';
  ratelimit: { characteristics: string[]; period: number; requests_per_period: number; mitigation_timeout: number };
}

export function apiRateLimitRule(requestsPerPeriod = API_RATE_LIMIT_REQUESTS): RateLimitRule {
  return {
    description: API_RATE_LIMIT_DESCRIPTION,
    expression: API_RATE_LIMIT_EXPRESSION,
    action: 'block',
    ratelimit: { characteristics: ['cf.colo.id', 'ip.src'], period: 10, requests_per_period: requestsPerPeriod, mitigation_timeout: 10 },
  };
}

export type RateLimitResult =
  | { status: 'created'; zone: string }
  | { status: 'present'; zone: string }
  | { status: 'skipped'; reason: string }
  | { status: 'warning'; zone?: string; message: string };

export interface EnsureRateLimitOptions {
  /** The site's custom domain; the zone is the longest suffix of it the token can see. */
  hostname: string;
  /** A Cloudflare API token (CLOUDFLARE_API_TOKEN). Without one nothing is checked. */
  token: string | undefined;
  requestsPerPeriod?: number;
  fetchImpl?: typeof fetch;
}

/** The dashboard steps, for a warning or the docs. */
export function manualRateLimitSteps(zone = 'your zone', requestsPerPeriod = API_RATE_LIMIT_REQUESTS): string {
  return [
    `Cloudflare dashboard → ${zone} → Security → Security rules → Create rule → Rate limiting rule:`,
    `  name "${API_RATE_LIMIT_DESCRIPTION}"; expression ${API_RATE_LIMIT_EXPRESSION};`,
    `  by IP, ${requestsPerPeriod} requests per 10 seconds; action Block for 10 seconds; Deploy.`,
    `Or give the deploy token "Zone WAF: Edit" on the zone and deploy again: the deploy adds it.`,
  ].join('\n');
}

interface CfResponse<T> {
  success?: boolean;
  errors?: { code?: number; message?: string }[];
  result?: T;
}

interface Call<T> {
  status: number;
  body: CfResponse<T>;
}

function errorText(c: Call<unknown>): string {
  const msgs = (c.body.errors ?? []).map((e) => `${e.message ?? 'error'}${e.code ? ` (${e.code})` : ''}`);
  return `HTTP ${c.status}${msgs.length ? `: ${msgs.join('; ')}` : ''}`;
}

/** Zone candidates for a hostname, longest first: a.b.example.org → b.example.org, example.org. */
export function zoneCandidates(hostname: string): string[] {
  const labels = hostname.toLowerCase().replace(/\.$/, '').split('.');
  const out: string[] = [];
  for (let i = 0; i <= labels.length - 2; i++) out.push(labels.slice(i).join('.'));
  return out;
}

export async function ensureApiRateLimit(o: EnsureRateLimitOptions): Promise<RateLimitResult> {
  if (!o.token) return { status: 'skipped', reason: 'no CLOUDFLARE_API_TOKEN (a Wrangler sign-in can’t manage zone rules)' };
  const f = o.fetchImpl ?? fetch;
  const rule = apiRateLimitRule(o.requestsPerPeriod);
  const call = async <T>(method: string, path: string, body?: unknown): Promise<Call<T>> => {
    const res = await f(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${o.token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let parsed: CfResponse<T> = {};
    try {
      parsed = (await res.json()) as CfResponse<T>;
    } catch {
      // not JSON: the status says enough
    }
    return { status: res.status, body: parsed };
  };
  const warn = (message: string, zone?: string): RateLimitResult => ({
    status: 'warning',
    ...(zone ? { zone } : {}),
    message: `${message}\n${manualRateLimitSteps(zone, o.requestsPerPeriod)}`,
  });

  try {
    let zone: { id: string; name: string } | null = null;
    for (const name of zoneCandidates(o.hostname)) {
      const z = await call<{ id: string; name: string }[]>('GET', `/zones?name=${encodeURIComponent(name)}`);
      if (z.status === 200 && z.body.result?.length) {
        zone = { id: z.body.result[0]!.id, name: z.body.result[0]!.name };
        break;
      }
      if (z.status !== 200) return warn(`The /api/ rate-limiting rule wasn’t checked: reading zone ${name} was refused (${errorText(z)}).`);
    }
    if (!zone) return warn(`The /api/ rate-limiting rule wasn’t checked: the token can’t see a zone for ${o.hostname}.`);

    const base = `/zones/${zone.id}/rulesets`;
    const entry = await call<{ id: string; rules?: { description?: string; expression?: string }[] }>('GET', `${base}/phases/http_ratelimit/entrypoint`);
    if (entry.status === 404) {
      // No rate-limiting rules in the zone at all, so creating the entry point replaces nothing.
      const put = await call('PUT', `${base}/phases/http_ratelimit/entrypoint`, { rules: [rule] });
      return put.status === 200
        ? { status: 'created', zone: zone.name }
        : warn(`Creating the /api/ rate-limiting rule was refused (${errorText(put)}).`, zone.name);
    }
    if (entry.status !== 200 || !entry.body.result) return warn(`Reading the zone’s rate-limiting rules was refused (${errorText(entry)}).`, zone.name);

    const rules = entry.body.result.rules ?? [];
    if (rules.some((r) => r.description === API_RATE_LIMIT_DESCRIPTION || r.expression === API_RATE_LIMIT_EXPRESSION))
      return { status: 'present', zone: zone.name };
    if (rules.length === 0) {
      const put = await call('PUT', `${base}/phases/http_ratelimit/entrypoint`, { rules: [rule] });
      return put.status === 200
        ? { status: 'created', zone: zone.name }
        : warn(`Creating the /api/ rate-limiting rule was refused (${errorText(put)}).`, zone.name);
    }
    const add = await call('POST', `${base}/${entry.body.result.id}/rules`, rule);
    if (add.status === 200) return { status: 'created', zone: zone.name };
    return warn(
      `The zone already has ${rules.length} other rate-limiting rule${rules.length === 1 ? '' : 's'} and adding the /api/ rule was refused (${errorText(add)}). ` +
        'The Free plan allows one: widen that rule to cover /api/ paths, or remove it and deploy again.',
      zone.name,
    );
  } catch (e) {
    return warn(`The /api/ rate-limiting rule wasn’t checked: ${e instanceof Error ? e.message : String(e)}.`);
  }
}

/** One line for a deploy log. */
export function describeRateLimit(r: RateLimitResult): string {
  switch (r.status) {
    case 'created':
      return `✓ /api/ rate-limiting rule added to ${r.zone}`;
    case 'present':
      return `✓ /api/ rate-limiting rule in place on ${r.zone}`;
    case 'skipped':
      return `• /api/ rate-limiting rule not checked: ${r.reason}`;
    case 'warning':
      return `! ${r.message}`;
  }
}
