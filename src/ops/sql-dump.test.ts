/**
 * The SQL dump format (Worked All 008 T022): `wrangler d1 export`'s statements, split and their
 * INSERT values read back as bound parameters (no 100 KB statement limit on restore).
 */
import { describe, expect, it } from 'vitest';
import { parseInsert, splitStatements, sqlLiteral } from './index.js';

// Exactly what `wrangler d1 export` 4.170 writes (checked by hand on a local database).
const EXPORT = `PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE p (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
INSERT INTO "p" ("id","name") VALUES(1,'it''s a "test"; really');
INSERT INTO "p" ("id","name") VALUES(2,replace('line1\\nline2','\\n',char(10)));
INSERT INTO "p" ("id","name") VALUES(4,replace(replace('a\\r\\nb\tc','\\r',char(13)),'\\n',char(10)));
CREATE TABLE c (pid INTEGER NOT NULL REFERENCES p(id), k TEXT NOT NULL, v BLOB, r REAL, PRIMARY KEY (pid, k)) WITHOUT ROWID;
INSERT INTO "c" ("pid","k","v","r") VALUES(1,'a',X'00ff10',1.5);
INSERT INTO "c" ("pid","k","v","r") VALUES(2,'b',NULL,-2);
CREATE INDEX c_k ON c (k);
`;

describe('splitStatements', () => {
  it('splits on semicolons outside quotes', () => {
    const s = [...splitStatements(EXPORT)];
    expect(s).toHaveLength(9);
    expect(s[2]).toBe(`INSERT INTO "p" ("id","name") VALUES(1,'it''s a "test"; really')`);
    expect(s[8]).toBe('CREATE INDEX c_k ON c (k)');
  });

  it('keeps trigger bodies whole', () => {
    const t =
      'CREATE TABLE a (x);\nCREATE TRIGGER a_no_delete BEFORE DELETE ON a BEGIN SELECT RAISE(ABORT, \'a is append-only; sorry\'); END;\nINSERT INTO "a" ("x") VALUES(1);\n';
    const s = [...splitStatements(t)];
    expect(s).toHaveLength(3);
    expect(s[1]).toMatch(/^CREATE TRIGGER .* END$/);
  });
});

describe('parseInsert', () => {
  it('reads the table, columns and values, evaluating replace() and char()', () => {
    const s = [...splitStatements(EXPORT)];
    expect(parseInsert(s[2]!)).toEqual({ table: 'p', columns: ['id', 'name'], values: [1, 'it\'s a "test"; really'] });
    expect(parseInsert(s[3]!)!.values).toEqual([2, 'line1\nline2']);
    expect(parseInsert(s[4]!)!.values).toEqual([4, 'a\r\nb\tc']);
    expect(parseInsert(s[6]!)!.values).toEqual([1, 'a', new Uint8Array([0, 255, 16]), 1.5]);
    expect(parseInsert(s[7]!)!.values).toEqual([2, 'b', null, -2]);
    expect(parseInsert(s[1]!)).toBeNull();
  });

  it('round-trips every literal sqlLiteral writes', () => {
    const values = [0, -7, 3.25, 1e21, null, '', "o'clock", 'two\nlines\r\n', 'back\\slash', new Uint8Array([1, 2, 254]), 'x'.repeat(300_000)];
    const stmt = `INSERT INTO "t" (${values.map((_, i) => `"c${i}"`).join(',')}) VALUES(${values.map(sqlLiteral).join(',')})`;
    expect(parseInsert(stmt)!.values).toEqual(values);
  });
});
