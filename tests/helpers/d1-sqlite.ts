// Test-only: a tiny D1-shaped wrapper over node:sqlite so handlers run against the REAL migrations.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function makeD1(migrationsDir: string) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  for (const f of readdirSync(migrationsDir)
    .filter((x) => x.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(join(migrationsDir, f), "utf8"));
  }
  const d1 = {
    prepare(sql: string) {
      let params: unknown[] = [];
      const stmt = {
        bind(...p: unknown[]) {
          params = p;
          return stmt;
        },
        async first<T>() {
          return (db.prepare(sql).get(...(params as never[])) as T) ?? null;
        },
        async all<T>() {
          return { results: db.prepare(sql).all(...(params as never[])) as T[] };
        },
        async run() {
          db.prepare(sql).run(...(params as never[]));
          return { success: true };
        },
      };
      return stmt;
    },
  };
  return { d1: d1 as unknown as D1Database, raw: db };
}
