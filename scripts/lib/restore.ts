import { b2Config, b2Get, b2List } from "../../apps/admin/src/jobs/b2";
import { decryptBytes, gunzip } from "../../apps/admin/src/jobs/crypto";
import { ident, lit } from "./sql";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface RestoredDb {
  backupKey: string;
  takenAt: string;
  tables: Record<string, number>;
  rows: number;
  sql: string;
}

/**
 * Turns one decrypted backup (NDJSON: schema lines, row lines, a manifest line) into a .sql file
 * that `wrangler d1 execute <new-db> --remote --file` can load into a NEW, EMPTY database.
 * Order: tables, then rows, then indexes, triggers and views (so the append-only triggers never
 * get in the way of loading). Foreign keys are checked at the end, like D1's own export does.
 * It refuses a backup whose row counts do not match its manifest.
 */
export function ndjsonToSql(text: string): Omit<RestoredDb, "backupKey"> {
  const schema: Array<{ type: string; name: string; sql: string }> = [];
  const rowsByTable = new Map<string, string[]>();
  const counts: Record<string, number> = {};
  let manifest: { tables: Record<string, number>; at: string } | null = null;
  for (const line of text.split("\n")) {
    if (!line) continue;
    const j = JSON.parse(line) as {
      t: string;
      type?: string;
      name?: string;
      sql?: string;
      table?: string;
      row?: Record<string, unknown>;
      tables?: Record<string, number>;
      at?: string;
    };
    if (j.t === "schema" && j.type && j.name && j.sql)
      schema.push({ type: j.type, name: j.name, sql: j.sql });
    else if (j.t === "row" && j.table && j.row) {
      const cols = Object.keys(j.row).filter((c) => c !== "__rid");
      const stmt = `INSERT INTO ${ident(j.table)} (${cols.map(ident).join(", ")}) VALUES (${cols.map((c) => lit(j.row?.[c])).join(", ")});`;
      const list = rowsByTable.get(j.table) ?? [];
      list.push(stmt);
      rowsByTable.set(j.table, list);
      counts[j.table] = (counts[j.table] ?? 0) + 1;
    } else if (j.t === "manifest" && j.tables) manifest = { tables: j.tables, at: j.at ?? "" };
  }
  if (!manifest) throw new Error("backup has no manifest line (cut off or damaged)");
  for (const [t, c] of Object.entries(manifest.tables))
    if ((counts[t] ?? 0) !== c) throw new Error(`row count mismatch in table ${t}`);

  const out: string[] = ["PRAGMA defer_foreign_keys=TRUE;"];
  for (const s of schema.filter((x) => x.type === "table")) out.push(`${s.sql};`);
  for (const s of schema.filter((x) => x.type === "table"))
    out.push(...(rowsByTable.get(s.name) ?? []));
  for (const s of schema.filter((x) => x.type !== "table")) out.push(`${s.sql};`);
  const rows = Object.values(manifest.tables).reduce((a, b) => a + b, 0);
  return { takenAt: manifest.at, tables: manifest.tables, rows, sql: `${out.join("\n")}\n` };
}

export interface B2Env {
  B2_ENDPOINT?: string;
  B2_BUCKET?: string;
  B2_KEY_ID?: string;
  B2_APP_KEY?: string;
  BACKUP_KEY?: string;
}

/** Downloads the NEWEST backup of one database from B2, decrypts it and builds the restore SQL. */
export async function restoreLatest(
  env: B2Env,
  label: "core" | "intake",
  now: Date,
  fetchFn?: Fetch,
): Promise<RestoredDb> {
  const cfg = b2Config(env);
  if (!cfg || !env.BACKUP_KEY) throw new Error("B2_* settings and BACKUP_KEY are required");
  const f: Fetch = fetchFn ?? ((u, i) => fetch(u, i));
  const keys = (await b2List(cfg, `db/${label}/`, now, f)).map((k) => k.key).sort();
  const newest = keys[keys.length - 1];
  if (!newest) throw new Error(`no backup found for ${label}`);
  const text = new TextDecoder().decode(
    await gunzip(await decryptBytes(env.BACKUP_KEY, await b2Get(cfg, newest, now, f))),
  );
  return { backupKey: newest, ...ndjsonToSql(text) };
}

/** Downloads and decrypts every backed-up master photo (only needed if the private bucket itself was lost). */
export async function restorePhotos(
  env: B2Env,
  now: Date,
  write: (relativePath: string, bytes: Uint8Array) => void,
  fetchFn?: Fetch,
): Promise<number> {
  const cfg = b2Config(env);
  if (!cfg || !env.BACKUP_KEY) throw new Error("B2_* settings and BACKUP_KEY are required");
  const f: Fetch = fetchFn ?? ((u, i) => fetch(u, i));
  let n = 0;
  for (const o of await b2List(cfg, "photos/", now, f)) {
    if (!o.key.endsWith(".enc")) continue;
    const rel = o.key.slice("photos/".length, -".enc".length);
    if (rel.split("/").some((p) => p === ".." || p === "." || p === "")) continue;
    write(rel, await decryptBytes(env.BACKUP_KEY, await b2Get(cfg, o.key, now, f)));
    n++;
  }
  return n;
}
