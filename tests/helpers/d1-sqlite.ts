// Test-only: a tiny D1-shaped wrapper over node:sqlite so code runs against the REAL migrations.
// batch() is a transaction: if any statement throws, everything is rolled back (like D1).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Param = string | number | null;

export function makeD1(migrationsDir: string) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  for (const f of readdirSync(migrationsDir)
    .filter((x) => x.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(join(migrationsDir, f), "utf8"));
  }

  function exec(sql: string, params: Param[]) {
    const stmt = db.prepare(sql);
    if (/^\s*select/i.test(sql)) {
      const rows = stmt.all(...params) as unknown[];
      return { results: rows, meta: { changes: 0 }, success: true };
    }
    const r = stmt.run(...params);
    return { results: [], meta: { changes: Number(r.changes) }, success: true };
  }

  function prepare(sql: string) {
    let params: Param[] = [];
    const stmt = {
      __exec: () => exec(sql, params),
      bind(...p: Param[]) {
        params = p;
        return stmt;
      },
      async first<T>() {
        const r = exec(sql, params);
        return ((r.results as T[])[0] as T) ?? null;
      },
      async all<T>() {
        return exec(sql, params) as unknown as { results: T[] };
      },
      async run() {
        return exec(sql, params);
      },
    };
    return stmt;
  }

  const d1 = {
    prepare,
    async batch(stmts: ReturnType<typeof prepare>[]) {
      db.exec("BEGIN");
      try {
        const out = stmts.map((s) => s.__exec());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { d1: d1 as unknown as D1Database, raw: db };
}
