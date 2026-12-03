/** The portability check's kit rules and file scan (Worked All 009 T009; research R10). */
import { describe, expect, it } from 'vitest';
import { KIT_RULES, redact, scanFiles, scanText, type PortabilityConfig } from '../index.js';

const ACCOUNT = '0123456789abcdef0123456789abcdef';
const UUID = '1b2c3d4e-5f60-4718-9a0b-1c2d3e4f5a6b';
const product: PortabilityConfig = { forbiddenFiles: [/^wrangler\.jsonc$/, /^\.wa\//] };

const rulesOf = (text: string, cfg: PortabilityConfig = product) => scanText('f.ts', text, cfg).map((f) => f.rule);

describe('KIT_RULES', () => {
  it('finds tokens, ids, hosts and keys', () => {
    expect(rulesOf(`CLOUDFLARE_API_TOKEN=${'a'.repeat(40)}`)).toEqual(['Cloudflare API token assignment']);
    expect(rulesOf(`CLOUDFLARE_ACCOUNT_ID: "${ACCOUNT}"`)).toEqual(['Cloudflare account id assignment']);
    expect(rulesOf(`"account_id": "${ACCOUNT}"`)).toEqual(['account_id with a value']);
    expect(rulesOf(`"database_id": "${UUID}"`)).toEqual(['database_id with a real id']);
    expect(rulesOf('see https://club-site.someone.workers.dev/api')).toEqual(['workers.dev address of an installation']);
    expect(rulesOf('-----BEGIN PRIVATE KEY-----')).toEqual(['private key']);
    expect(rulesOf(`token ghp_${'A'.repeat(36)}`)).toEqual(['GitHub token']);
    expect(rulesOf(`token github_pat_${'A'.repeat(30)}`)).toEqual(['GitHub token']);
    expect(KIT_RULES.length).toBeGreaterThanOrEqual(7);
  });

  it('allows the all-zero id, placeholders and documentation hosts', () => {
    expect(rulesOf('"database_id": "00000000-0000-0000-0000-000000000000"')).toEqual([]);
    expect(rulesOf('"database_id": "{{DATABASE_ID}}"')).toEqual([]);
    expect(rulesOf('"database_id": "__DATABASE_ID__"')).toEqual([]);
    expect(rulesOf('https://<worker>.<subdomain>.workers.dev')).toEqual([]);
    expect(rulesOf('https://my-club.example.workers.dev')).toEqual([]);
    expect(rulesOf('CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}')).toEqual([]);
  });

  it('redacts excerpts to the first four characters and the length', () => {
    const [f] = scanText('f.ts', `"account_id": "${ACCOUNT}"`, product);
    expect(f!.excerpt).toBe('"account_id": "0123…(32 chars)"');
    expect(f!.excerpt).not.toContain(ACCOUNT);
    expect(f!.line).toBe(1);
    expect(redact('abc')).toBe('****');
  });
});

describe('scanFiles', () => {
  const files: Record<string, string> = {
    'wrangler.jsonc': '{}',
    '.wa/installation.json': '{}',
    'src/ok.ts': 'const x = 1;\n',
    'src/bad.ts': `const a = 1;\nconst id = "account_id": "${ACCOUNT}";\n`,
    'assets/logo.png': `"account_id": "${ACCOUNT}"`,
  };
  const read = (p: string) => files[p] ?? null;

  it('reports forbidden files (product-supplied) and content, skipping binaries', () => {
    const found = scanFiles(Object.keys(files), read, product);
    expect(found.map((f) => `${f.path}:${f.line} ${f.rule}`)).toEqual([
      'wrangler.jsonc:0 generated or private file must not be committed',
      '.wa/installation.json:0 generated or private file must not be committed',
      'src/bad.ts:2 account_id with a value',
    ]);
  });

  it('adds product rules to the kit rules, optionally limited by path', () => {
    const cfg: PortabilityConfig = {
      forbiddenFiles: [],
      rules: [{ name: 'club domain outside docs', pattern: /\bclub\.example\.net\b/g, exceptPaths: /\.md$/ }],
    };
    const found = scanFiles(['a.ts', 'README.md', 'b.ts'], (p) => (p === 'b.ts' ? `"account_id": "${ACCOUNT}"` : 'see club.example.net'), cfg);
    expect(found.map((f) => `${f.path} ${f.rule}`)).toEqual(['a.ts club domain outside docs', 'b.ts account_id with a value']);
  });
});
