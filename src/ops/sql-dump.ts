/**
 * The SQL dump format of `wrangler d1 export` (checked against Wrangler 4.170): a
 * `PRAGMA defer_foreign_keys=TRUE;` line, each table's CREATE then its rows as
 * `INSERT INTO "t" ("a","b") VALUES(…);`, then indexes and triggers. Strings are single-quoted
 * ('' for a quote); Wrangler writes newlines as `replace('…\n…','\n',char(10))`. Values are read
 * back here as bound parameters, so a restore isn't limited by D1's 100 KB statement size (a
 * compiled country file is several megabytes).
 *
 * `dumpDatabase` writes the same format from a D1 binding, for local databases: Wrangler's
 * `d1 export` has no `--persist-to`.
 */

export type SqlValue = string | number | null | Uint8Array;

/** Statements of a dump, split on semicolons outside quotes and trigger bodies (BEGIN … END). */
export function* splitStatements(sql: string): Generator<string> {
  let start = 0;
  let i = 0;
  let depth = 0; // inside CREATE TRIGGER … BEGIN … END
  const n = sql.length;
  const word = (at: number, w: string) =>
    sql.slice(at, at + w.length).toUpperCase() === w && !/\w/.test(sql[at - 1] ?? ' ') && !/\w/.test(sql[at + w.length] ?? ' ');
  while (i < n) {
    const ch = sql[i]!;
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      i++;
      while (i < n) {
        if (sql[i] === q) {
          if (sql[i + 1] === q) i += 2;
          else break;
        } else i++;
      }
      i++;
      continue;
    }
    if (ch === '-' && sql[i + 1] === '-') {
      while (i < n && sql[i] !== '\n') i++;
      continue;
    }
    if ((ch === 'B' || ch === 'b') && word(i, 'BEGIN') && /^\s*CREATE\s+(TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(sql.slice(start, i))) depth++;
    else if ((ch === 'E' || ch === 'e') && depth > 0 && word(i, 'END')) depth--;
    else if (ch === ';' && depth === 0) {
      const s = sql.slice(start, i).trim();
      if (s && !/^--/.test(s)) yield s;
      start = i + 1;
    }
    i++;
  }
  const last = sql.slice(start).trim();
  if (last) yield last;
}

class Reader {
  i = 0;
  constructor(readonly s: string) {}
  ws() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i]!)) this.i++;
  }
  eat(t: string): boolean {
    this.ws();
    if (this.s.slice(this.i, this.i + t.length).toUpperCase() === t.toUpperCase()) {
      this.i += t.length;
      return true;
    }
    return false;
  }
  expect(t: string) {
    if (!this.eat(t)) throw new Error(`expected "${t}" at ${this.i}: ${this.s.slice(this.i, this.i + 40)}`);
  }
  quoted(q: string): string {
    this.ws();
    if (this.s[this.i] !== q) throw new Error(`expected ${q} at ${this.i}`);
    let out = '';
    let j = this.i + 1;
    for (;;) {
      const k = this.s.indexOf(q, j);
      if (k < 0) throw new Error('unterminated quote');
      out += this.s.slice(j, k);
      if (this.s[k + 1] === q) {
        out += q;
        j = k + 2;
      } else {
        this.i = k + 1;
        return out;
      }
    }
  }
  name(): string {
    this.ws();
    const c = this.s[this.i];
    if (c === '"' || c === '`') return this.quoted(c);
    if (c === '[') {
      const k = this.s.indexOf(']', this.i);
      const v = this.s.slice(this.i + 1, k);
      this.i = k + 1;
      return v;
    }
    const m = /^[A-Za-z_][\w$]*/.exec(this.s.slice(this.i));
    if (!m) throw new Error(`expected a name at ${this.i}`);
    this.i += m[0].length;
    return m[0];
  }
  value(): SqlValue {
    this.ws();
    const rest = this.s.slice(this.i, this.i + 16);
    if (this.s[this.i] === "'") return this.quoted("'");
    if (/^NULL\b/i.test(rest)) {
      this.i += 4;
      return null;
    }
    if (/^X'/i.test(rest)) {
      this.i++;
      const hex = this.quoted("'");
      return new Uint8Array(hex.match(/../g)?.map((h) => parseInt(h, 16)) ?? []);
    }
    if (/^replace\s*\(/i.test(rest)) {
      this.expect('replace');
      this.expect('(');
      const x = this.value();
      this.expect(',');
      const from = this.value();
      this.expect(',');
      const to = this.value();
      this.expect(')');
      return String(x).split(String(from)).join(String(to));
    }
    if (/^char\s*\(/i.test(rest)) {
      this.expect('char');
      this.expect('(');
      const codes: number[] = [];
      do codes.push(Number(this.value()));
      while (this.eat(','));
      this.expect(')');
      return String.fromCharCode(...codes);
    }
    const m = /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?/.exec(this.s.slice(this.i));
    if (!m) throw new Error(`expected a value at ${this.i}: ${this.s.slice(this.i, this.i + 40)}`);
    this.i += m[0].length;
    return Number(m[0]);
  }
}

/** An INSERT statement's table, columns and values, or null for any other statement. */
export function parseInsert(stmt: string): { table: string; columns: string[]; values: SqlValue[] } | null {
  if (!/^INSERT\s+INTO\s/i.test(stmt)) return null;
  const r = new Reader(stmt);
  r.expect('INSERT');
  r.expect('INTO');
  const table = r.name();
  const columns: string[] = [];
  if (r.eat('(')) {
    do columns.push(r.name());
    while (r.eat(','));
    r.expect(')');
  }
  r.expect('VALUES');
  r.expect('(');
  const values: SqlValue[] = [];
  do values.push(r.value());
  while (r.eat(','));
  r.expect(')');
  return { table, columns, values };
}

const quoteName = (n: string) => `"${n.replace(/"/g, '""')}"`;

/** A value as a SQL literal (strings keep their newlines; they're inside quotes). */
export function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'bigint') return v.toString();
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) {
    const bytes = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    return `X'${Buffer.from(bytes).toString('hex')}'`;
  }
  if (Array.isArray(v) && v.every((x) => typeof x === 'number')) return sqlLiteral(new Uint8Array(v as number[]));
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** User tables of a database (not `_cf_*` or `sqlite_*`), in creation order. */
export async function userTables(db: D1Database): Promise<{ name: string; sql: string }[]> {
  return (
    await db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY rowid")
      .all<{ name: string; sql: string }>()
  ).results;
}

const PAGE = 500;

/** Writes the database as a dump in `wrangler d1 export`'s format, a page of rows at a time. */
export async function dumpDatabase(db: D1Database, write: (chunk: string) => void): Promise<void> {
  write('PRAGMA defer_foreign_keys=TRUE;\n');
  for (const t of await userTables(db)) {
    write(`${t.sql};\n`);
    const cols = (await db.prepare(`PRAGMA table_info(${quoteName(t.name)})`).all<{ name: string; pk: number }>()).results;
    const withoutRowid = /\)\s*WITHOUT\s+ROWID\s*$/i.test(t.sql);
    const order = withoutRowid
      ? cols
          .filter((c) => c.pk > 0)
          .sort((a, b) => a.pk - b.pk)
          .map((c) => quoteName(c.name))
          .join(', ')
      : 'rowid';
    const head = `INSERT INTO ${quoteName(t.name)} (${cols.map((c) => quoteName(c.name)).join(',')}) VALUES(`;
    for (let offset = 0; ; offset += PAGE) {
      const rows = (await db
        .prepare(`SELECT ${cols.map((c) => quoteName(c.name)).join(', ')} FROM ${quoteName(t.name)} ORDER BY ${order} LIMIT ${PAGE} OFFSET ${offset}`)
        .raw()) as unknown[][];
      for (const r of rows) write(`${head}${r.map(sqlLiteral).join(',')});\n`);
      if (rows.length < PAGE) break;
    }
  }
  const rest = (
    await db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type IN ('index', 'trigger', 'view') AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND tbl_name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY rowid",
      )
      .all<{ sql: string }>()
  ).results;
  for (const x of rest) write(`${x.sql};\n`);
}
