/**
 * The migration check for CI (Worked All 009 research R10; re-derived from War Machines'
 * `scripts/check-migrations.ts`):
 *  1. names are `NNNN_snake_case.sql`, numbered from 0001 without gaps;
 *  2. a destructive statement (`DROP TABLE`, `DROP COLUMN`, `DELETE FROM`) needs a
 *     `-- allow-destructive: <reason>` line. The rule applies to migrations added since the base;
 *     without a base, to every file not in `reviewed` (existing migrations can't gain a marker
 *     without being edited, which rule 3 forbids);
 *  3. with a base, existing migrations are never modified, renamed or deleted;
 *  4. the whole set applies to a brand-new local database, and `PRAGMA foreign_key_check` is empty.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openD1 } from '../d1-binding.js';
import { changedFiles, resolveBase, type ChangedFile } from '../git.js';
import { wranglerRunner, type WranglerRunner } from '../wrangler-runner.js';

export function namingProblems(files: string[]): string[] {
  const problems: string[] = [];
  [...files].sort().forEach((f, i) => {
    const m = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(f);
    if (!m) problems.push(`${f}: name must be NNNN_snake_case.sql`);
    else if (Number(m[1]) !== i + 1) problems.push(`${f}: expected number ${String(i + 1).padStart(4, '0')} (migrations must be contiguous)`);
  });
  return problems;
}

export function destructiveProblem(file: string, sql: string): string | null {
  const code = sql.replace(/--.*$/gm, '');
  if (/\b(DROP\s+TABLE|DROP\s+COLUMN|DELETE\s+FROM)\b/i.test(code) && !/--\s*allow-destructive:/i.test(sql))
    return `${file}: destructive statement without "-- allow-destructive: <reason>" (needs review and a documented rollback)`;
  return null;
}

export function forwardOnlyProblems(changes: ChangedFile[]): string[] {
  return changes
    .filter((c) => c.status !== 'A')
    .map(
      (c) =>
        `${c.path}: existing migration ${c.status === 'D' ? 'deleted' : c.status === 'M' ? 'modified' : `changed (${c.status})`}. Migrations are forward-only; add a new migration instead`,
    );
}

export interface MigrationCheckOptions {
  /** The migrations folder, relative to `cwd`. */
  dir: string;
  /** The repository root. */
  cwd: string;
  /** A base revision (pull request base or the push's `before`). */
  base?: string;
  /** Existing files reviewed before the destructive rule existed (used when there is no base). */
  reviewed?: string[];
  /** Apply the set to a fresh local database (default true). */
  freshApply?: boolean;
  /** Wrangler for the fresh apply (default: the consumer's). */
  run?: WranglerRunner;
  /** Notes that aren't problems (for example an unavailable base). */
  note?: (message: string) => void;
}

export async function migrationProblems(o: MigrationCheckOptions): Promise<string[]> {
  const dir = resolve(o.cwd, o.dir);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const problems = namingProblems(files);

  const base = resolveBase(o.base, o.cwd);
  if (o.base && !base) o.note?.(`Base ${o.base} isn't available (new branch or shallow clone); forward-only check skipped.`);
  const prefix = o.dir.replace(/\\/g, '/').replace(/\/$/, '');
  let added: Set<string> | null = null;
  if (base) {
    const changes = changedFiles(base, o.cwd, [prefix]);
    problems.push(...forwardOnlyProblems(changes));
    added = new Set(changes.filter((c) => c.status === 'A').map((c) => c.path.slice(prefix.length + 1)));
  }
  const reviewed = new Set(o.reviewed ?? []);
  for (const f of files) {
    const checked = added ? added.has(f) : !reviewed.has(f);
    if (!checked) continue;
    const p = destructiveProblem(f, readFileSync(join(dir, f), 'utf8'));
    if (p) problems.push(p);
  }
  if (problems.length || o.freshApply === false) return problems;
  return freshApplyProblems(dir, files.length, o.run ?? wranglerRunner);
}

async function freshApplyProblems(dir: string, count: number, run: WranglerRunner): Promise<string[]> {
  const tmp = mkdtempSync(join(tmpdir(), 'rk-migrations-'));
  try {
    const config = join(tmp, 'wrangler.json');
    writeFileSync(
      config,
      JSON.stringify({
        name: 'migration-check',
        compatibility_date: '2026-11-20',
        d1_databases: [{ binding: 'DB', database_name: 'migration-check', database_id: '00000000-0000-0000-0000-000000000000', migrations_dir: dir }],
      }),
    );
    const state = join(tmp, 'state');
    const r = await run(['d1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state, '-c', config]);
    if (r.code !== 0) return [`fresh apply failed: ${(r.stderr || r.stdout).trim().split(/\r?\n/).slice(-6).join(' ').slice(0, 600)}`];
    const { db, dispose } = await openD1({ configPath: config, binding: 'DB', remote: false, persistTo: join(state, 'v3') });
    try {
      const applied = (await db.prepare('SELECT COUNT(*) AS n FROM d1_migrations').first<{ n: number }>())?.n ?? 0;
      if (applied !== count) return [`fresh apply applied ${applied} of ${count} migrations`];
      const fk = (await db.prepare('PRAGMA foreign_key_check').all()).results;
      if (fk.length) return [`PRAGMA foreign_key_check reported ${fk.length} violation(s): ${JSON.stringify(fk.slice(0, 3))}`];
      return [];
    } finally {
      await dispose();
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
