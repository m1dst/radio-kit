/**
 * The migration check (Worked All 009 T008; research R10): naming, numbering, destructive
 * statements in new files, forward-only since a base, and a fresh apply with a foreign-key check.
 * The fresh apply uses the real Wrangler against a local database in a temporary folder.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { destructiveProblem, migrationProblems, namingProblems } from '../index.js';
import { tempRepo, type TempRepo } from '../test-git.js';

const repos: TempRepo[] = [];
afterAll(() => repos.forEach((r) => r.dispose()));

const M1 = 'CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT NOT NULL);\n';
const M2 = 'CREATE TABLE things (id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people (id));\n';

function repoWith(files: Record<string, string>): { repo: TempRepo; base: string } {
  const repo = tempRepo('radio-kit-migrations-');
  repos.push(repo);
  repo.write('package.json', '{ "name": "x", "private": true }\n');
  for (const [name, sql] of Object.entries(files)) repo.write(`migrations/${name}`, sql);
  return { repo, base: repo.commit('base') };
}

describe('namingProblems', () => {
  it('needs NNNN_snake_case.sql numbered from 0001 without gaps', () => {
    expect(namingProblems(['0001_a.sql', '0002_b_c.sql'])).toEqual([]);
    expect(namingProblems(['0001_a.sql', '0003_c.sql'])).toEqual(['0003_c.sql: expected number 0002 (migrations must be contiguous)']);
    expect(namingProblems(['0001_A.sql'])[0]).toMatch(/NNNN_snake_case/);
    expect(namingProblems(['1_a.sql'])[0]).toMatch(/NNNN_snake_case/);
  });
});

describe('destructiveProblem', () => {
  it('flags DROP TABLE, DROP COLUMN and DELETE FROM without a marker', () => {
    expect(destructiveProblem('x.sql', 'DROP TABLE a;')).toMatch(/allow-destructive/);
    expect(destructiveProblem('x.sql', 'ALTER TABLE a DROP COLUMN b;')).toMatch(/allow-destructive/);
    expect(destructiveProblem('x.sql', 'DELETE FROM a;')).toMatch(/allow-destructive/);
    expect(destructiveProblem('x.sql', '-- allow-destructive: rebuild with copy\nDROP TABLE a;')).toBeNull();
    expect(destructiveProblem('x.sql', '-- DROP TABLE a is only a comment\nCREATE TABLE b (x);')).toBeNull();
  });
});

describe('migrationProblems', () => {
  it('passes a valid set and applies it to a fresh database', async () => {
    const { repo, base } = repoWith({ '0001_people.sql': M1, '0002_things.sql': M2 });
    expect(await migrationProblems({ dir: 'migrations', cwd: repo.dir, base })).toEqual([]);
  }, 120_000);

  it('skips reviewed files for the destructive rule when there is no base, and checks the others', async () => {
    const { repo } = repoWith({ '0001_people.sql': M1 + 'DELETE FROM people;\n', '0002_things.sql': M2 + 'DROP TABLE things;\n' });
    const problems = await migrationProblems({ dir: 'migrations', cwd: repo.dir, reviewed: ['0001_people.sql'], freshApply: false });
    expect(problems).toEqual([expect.stringMatching(/^0002_things\.sql: destructive statement/)]);
  });

  it('with a base, applies the destructive rule only to migrations added since it', async () => {
    const { repo, base } = repoWith({ '0001_people.sql': M1 + 'DELETE FROM people;\n' });
    repo.write('migrations/0002_things.sql', M2 + 'DROP TABLE things;\n');
    repo.commit('add');
    const problems = await migrationProblems({ dir: 'migrations', cwd: repo.dir, base, freshApply: false });
    expect(problems).toEqual([expect.stringMatching(/^0002_things\.sql: destructive statement/)]);
  });

  it('refuses modified, deleted and renamed existing migrations', async () => {
    const { repo, base } = repoWith({ '0001_people.sql': M1, '0002_things.sql': M2, '0003_more.sql': 'CREATE TABLE more (x);\n' });
    repo.write('migrations/0001_people.sql', M1 + '-- edited\n');
    repo.remove('migrations/0002_things.sql');
    repo.write('migrations/0002_things_renamed.sql', M2);
    repo.commit('edit');
    const problems = await migrationProblems({ dir: 'migrations', cwd: repo.dir, base, freshApply: false });
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/migrations\/0001_people\.sql: existing migration modified/),
        expect.stringMatching(/migrations\/0002_things\.sql: existing migration deleted/),
      ]),
    );
  });

  it('reports a gap in numbering', async () => {
    const { repo } = repoWith({ '0001_people.sql': M1, '0003_things.sql': M2 });
    expect(await migrationProblems({ dir: 'migrations', cwd: repo.dir, freshApply: false })).toEqual([
      '0003_things.sql: expected number 0002 (migrations must be contiguous)',
    ]);
  });

  it('reports a set that fails to apply', async () => {
    const { repo } = repoWith({ '0001_people.sql': M1, '0002_broken.sql': 'CREATE TABLE oops (;\n' });
    const problems = await migrationProblems({ dir: 'migrations', cwd: repo.dir });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/fresh apply failed/);
  }, 120_000);

  it('never passes rows that break a foreign key (D1 refuses them, or the check reports them)', async () => {
    const { repo } = repoWith({
      '0001_people.sql': M1,
      '0002_things.sql': M2 + 'PRAGMA defer_foreign_keys = true;\nINSERT INTO things (id, person_id) VALUES (1, 99);\n',
    });
    const problems = await migrationProblems({ dir: 'migrations', cwd: repo.dir });
    expect(problems).toEqual([expect.stringMatching(/fresh apply failed|foreign_key_check reported 1/)]);
  }, 120_000);
});
