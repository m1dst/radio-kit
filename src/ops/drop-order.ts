/**
 * Every user table of a database in an order that can be dropped with foreign keys on: children
 * before parents (from `PRAGMA foreign_key_list`), `d1_migrations` included. Product-neutral: it
 * replaces War Machines' hard-coded DROP_ORDER.
 */
import { userTables } from './sql-dump.js';

export async function dropOrder(db: D1Database): Promise<string[]> {
  const tables = (await userTables(db)).map((t) => t.name);
  const parents = new Map<string, Set<string>>();
  for (const t of tables) {
    const fks = (await db.prepare(`PRAGMA foreign_key_list("${t.replace(/"/g, '""')}")`).all<{ table: string }>()).results;
    parents.set(t, new Set(fks.map((f) => f.table).filter((p) => p !== t && tables.includes(p))));
  }
  // Repeatedly take tables no remaining table refers to (leaves first).
  const out: string[] = [];
  const left = new Set(tables);
  while (left.size) {
    const referenced = new Set([...left].flatMap((t) => [...parents.get(t)!].filter((p) => left.has(p))));
    const leaves = [...left].filter((t) => !referenced.has(t));
    const take = leaves.length ? leaves : [...left]; // a cycle: drop the rest in any order (foreign keys are deferred)
    for (const t of take) {
      out.push(t);
      left.delete(t);
    }
  }
  return out;
}
