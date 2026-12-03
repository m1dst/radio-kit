/**
 * Renders a product's committed Wrangler template (`wrangler.jsonc.example`) into a generated,
 * git-ignored config. Placeholders are `__NAME__`; the kit fills `__ACCOUNT_LINE__`,
 * `__ROUTES_LINE__` and `__EXTRA_VARS__` itself. Every value is checked against a safe pattern so
 * nothing can break out of a JSON string, and no placeholder may be left (Worked All 009 research
 * R2; re-derived from War Machines' `scripts/lib/manifest.ts`).
 */

export interface RenderValues {
  /** Placeholder name without underscores (`WORKER_NAME` fills `__WORKER_NAME__`) → value. */
  values: Record<string, string>;
  /** The Cloudflare account id (32 hex), rendered as `"account_id": "…",`. */
  accountId?: string;
  /** A Workers Custom Domain, rendered as a `routes` entry with `custom_domain: true`. */
  customDomain?: string;
  /** Extra `vars` entries (local development only, for example a test salt). */
  extraVars?: Record<string, string>;
  /** The first-line comment (default: generated, do not commit). */
  header?: string;
}

const SAFE_VALUE = /^[\w.:/,@-]*$/;
const SAFE_KEY = /^[A-Z][A-Z0-9_]*$/;

/** A fully qualified, lower-case hostname with two or more labels (no scheme, port, path, wildcard or workers.dev). */
export function isValidCustomDomain(host: string): boolean {
  return /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) && !host.endsWith('.workers.dev');
}

export function renderWranglerConfig(template: string, v: RenderValues): string {
  for (const [k, value] of Object.entries(v.values)) {
    if (!SAFE_KEY.test(k)) throw new Error(`Unsafe placeholder name ${k}`);
    if (!SAFE_VALUE.test(value)) throw new Error(`Unsafe value for __${k}__`);
  }
  for (const [k, value] of Object.entries(v.extraVars ?? {})) {
    if (!SAFE_KEY.test(k)) throw new Error(`Unsafe var name ${k}`);
    if (!SAFE_VALUE.test(value)) throw new Error(`Unsafe value for ${k}`);
  }
  if (v.accountId !== undefined && !/^[0-9a-f]{32}$/.test(v.accountId)) throw new Error('Invalid Cloudflare account id (expected 32 hexadecimal characters)');
  if (v.customDomain !== undefined && !isValidCustomDomain(v.customDomain)) throw new Error(`Invalid custom domain "${v.customDomain}"`);

  let out = template.replace(/^[ \t]*\/\/.*(?:\r?\n|$)/gm, '');
  out = out.replace('__ACCOUNT_LINE__', v.accountId ? `"account_id": "${v.accountId}",` : '');
  out = out.replace('__ROUTES_LINE__', v.customDomain ? `"routes": [{ "pattern": "${v.customDomain}", "custom_domain": true }],` : '');
  out = out.replace(
    '__EXTRA_VARS__',
    Object.entries(v.extraVars ?? {})
      .map(([k, value]) => `"${k}": "${value}", `)
      .join(''),
  );
  for (const [k, value] of Object.entries(v.values)) out = out.split(`__${k}__`).join(value);
  const left = /__[A-Z][A-Z0-9_]*__/.exec(out);
  if (left) throw new Error(`Unrendered placeholder ${left[0]} in the Wrangler config`);
  return `// ${v.header ?? 'GENERATED from wrangler.jsonc.example: do not edit, do not commit.'}\n` + out;
}
