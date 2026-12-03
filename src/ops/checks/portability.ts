/**
 * The portability check (constitution II of both products; Worked All 009 research R10;
 * re-derived from War Machines' `scripts/check-portability.ts`): tracked files must not contain an
 * installation's identifiers or credentials, and generated or private files must not be tracked.
 * Products add their own rules and forbidden files. Findings name the file and line with the
 * value redacted.
 */

export interface Finding {
  path: string;
  /** 1-based line; 0 for a whole-file finding. */
  line: number;
  rule: string;
  /** The match with its sensitive value redacted. */
  excerpt: string;
}

export interface PortabilityRule {
  name: string;
  /** Global regular expression. */
  pattern: RegExp;
  /** Capture group holding the sensitive value (0 = the whole match). */
  group?: number;
  /** Only files matching this. */
  paths?: RegExp;
  /** Not files matching this. */
  exceptPaths?: RegExp;
  /** Matched values that are allowed (placeholders, synthetic test values). */
  allow?: (value: string) => boolean;
}

export interface PortabilityConfig {
  /** Paths that must never be tracked (generated configs, installation state, private data). */
  forbiddenFiles: RegExp[];
  /** Product rules, added to `KIT_RULES`. */
  rules?: PortabilityRule[];
  /** Paths whose content isn't scanned (beyond binaries and lock files). */
  skipContent?: RegExp[];
}

const PLACEHOLDER = /\{\{.*?\}\}|__[A-Z_]+__|\$\{\{.*?\}\}/;
const ZERO_UUIDS = new Set(['00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000000']);

export const KIT_RULES: PortabilityRule[] = [
  { name: 'Cloudflare API token assignment', pattern: /CLOUDFLARE_API_TOKEN\s*[=:]\s*["']?([A-Za-z0-9_-]{30,})/g, group: 1 },
  { name: 'Cloudflare account id assignment', pattern: /CLOUDFLARE_ACCOUNT_ID\s*[=:]\s*["']?([0-9a-f]{32})\b/g, group: 1 },
  { name: 'account_id with a value', pattern: /"account_id"\s*:\s*"([0-9a-f]{32})"/g, group: 1 },
  {
    name: 'database_id with a real id',
    pattern: /"database_id"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/g,
    group: 1,
    allow: (v) => ZERO_UUIDS.has(v),
  },
  {
    name: 'workers.dev address of an installation',
    pattern: /https?:\/\/((?:[a-z0-9-]+\.)+)workers\.dev/g,
    group: 1,
    allow: (v) => /(?:^|\.)(?:example|your-[a-z0-9-]*|my-[a-z0-9-]*)\./.test(v),
  },
  { name: 'private key', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { name: 'GitHub token', pattern: /\b(gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})\b/g, group: 1 },
];

const SKIP_CONTENT = [/\.(png|ttf|woff2?|ico|jpe?g|gif|webp|zip|gz|pdf|wasm)$/i, /(^|\/)package-lock\.json$/];

export function redact(value: string): string {
  return value.length <= 4 ? '****' : `${value.slice(0, 4)}…(${value.length} chars)`;
}

export function scanText(path: string, text: string, config: PortabilityConfig): Finding[] {
  const rules = [...KIT_RULES, ...(config.rules ?? [])].filter((r) => (!r.paths || r.paths.test(path)) && !r.exceptPaths?.test(path));
  const findings: Finding[] = [];
  text.split(/\r?\n/).forEach((lineText, i) => {
    for (const r of rules) {
      r.pattern.lastIndex = 0;
      for (const m of lineText.matchAll(r.pattern)) {
        const value = m[r.group ?? 0] ?? m[0];
        if (PLACEHOLDER.test(m[0]) || r.allow?.(value)) continue;
        findings.push({ path, line: i + 1, rule: r.name, excerpt: m[0].replace(value, redact(value)) });
      }
    }
  });
  return findings;
}

export function scanFiles(paths: string[], read: (path: string) => string | null, config: PortabilityConfig): Finding[] {
  const skip = [...SKIP_CONTENT, ...(config.skipContent ?? [])];
  const findings: Finding[] = [];
  for (const path of paths) {
    if (config.forbiddenFiles.some((r) => r.test(path))) {
      findings.push({ path, line: 0, rule: 'generated or private file must not be committed', excerpt: '' });
      continue;
    }
    if (skip.some((r) => r.test(path))) continue;
    const text = read(path);
    if (text !== null) findings.push(...scanText(path, text, config));
  }
  return findings;
}

export function formatFinding(f: Finding): string {
  return `${f.path}${f.line ? `:${f.line}` : ''} ${f.rule}${f.excerpt ? `: ${f.excerpt}` : ''}`;
}
