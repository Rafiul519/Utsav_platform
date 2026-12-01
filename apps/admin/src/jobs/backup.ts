import type { Deps, Env } from "../env";
import { listAll } from "../lib/r2";
import { isoUtc } from "../lib/time";
import { b2Config, b2Get, b2List, b2Put } from "./b2";
import { decryptBytes, encryptBytes, gunzip, gzip } from "./crypto";
import type { Summary } from "./runner";

/** Offsite backup (Architecture 17.3, Decision D-13): paged read through the binding, gzip, AES-256-GCM, upload to B2. */

export type BackupEnv = Pick<
  Env,
  | "CORE_DB"
  | "INTAKE_DB"
  | "PRIVATE"
  | "B2_ENDPOINT"
  | "B2_BUCKET"
  | "B2_KEY_ID"
  | "B2_APP_KEY"
  | "BACKUP_KEY"
>;
type BackupDeps = Pick<Deps, "now" | "fetch" | "notify">;
const f = (d: BackupDeps) => d.fetch ?? ((u: string, i?: RequestInit) => fetch(u, i));
const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

export interface DumpResult {
  bytes: Uint8Array;
  tables: Record<string, number>;
  rows: number;
}

/** NDJSON: schema lines, row lines, and a manifest line with row counts per table at the end. */
export async function dumpDatabase(
  db: D1Database,
  label: "core" | "intake",
  nowIso: string,
): Promise<DumpResult> {
  const lines: string[] = [];
  const objs = (
    await db
      .prepare(
        "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY rowid",
      )
      .all<{ type: string; name: string; sql: string }>()
  ).results;
  const tables: Record<string, number> = {};
  for (const o of objs)
    lines.push(JSON.stringify({ t: "schema", type: o.type, name: o.name, sql: o.sql }));
  let total = 0;
  for (const o of objs.filter((x) => x.type === "table")) {
    let last = 0;
    let count = 0;
    for (let guard = 0; guard < 100_000; guard++) {
      const page = (
        await db
          .prepare(
            `SELECT rowid AS __rid, * FROM ${quote(o.name)} WHERE rowid > ? ORDER BY rowid LIMIT 500`,
          )
          .bind(last)
          .all<Record<string, unknown>>()
      ).results;
      if (!page.length) break;
      for (const row of page) {
        lines.push(JSON.stringify({ t: "row", table: o.name, row }));
        last = Number(row.__rid);
        count++;
      }
    }
    tables[o.name] = count;
    total += count;
  }
  lines.push(JSON.stringify({ t: "manifest", db: label, at: nowIso, tables }));
  return { bytes: new TextEncoder().encode(`${lines.join("\n")}\n`), tables, rows: total };
}

const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");

/** Daily job. Without B2 settings and BACKUP_KEY it reports "skipped" (shown on the Health screen), it never pretends. */
export async function backupJob(env: BackupEnv, deps: BackupDeps): Promise<Summary> {
  const cfg = b2Config(env);
  if (!cfg || !env.BACKUP_KEY) return { skipped: true, reason: "b2_or_key_not_configured" };
  const now = deps.now();
  const nowIso = isoUtc(now);
  const fetchFn = f(deps);
  const out: Summary = {};

  for (const [label, db] of [
    ["core", env.CORE_DB],
    ["intake", env.INTAKE_DB],
  ] as const) {
    const d = await dumpDatabase(db, label, nowIso);
    const blob = await encryptBytes(env.BACKUP_KEY, await gzip(d.bytes));
    await b2Put(cfg, `db/${label}/${stamp(now)}.ndjson.gz.enc`, blob, now, fetchFn);
    out[`${label}_rows`] = d.rows;
    out[`${label}_bytes`] = blob.length;
  }

  // Photos: only objects new since the last good run, at most 200 per run, oldest first. The watermark moves with them.
  const prev = await env.CORE_DB.prepare(
    "SELECT summary s FROM job_runs WHERE job='backup' AND status='ok' ORDER BY finished_at DESC LIMIT 1",
  ).first<{ s: string }>();
  let watermark = 0;
  try {
    watermark = Number(
      (JSON.parse(prev?.s ?? "{}") as { photoWatermark?: number }).photoWatermark ?? 0,
    );
  } catch {
    watermark = 0;
  }
  const fresh = (await listAll(env.PRIVATE, "masters/"))
    .filter((o) => o.uploaded.getTime() >= watermark)
    .sort((a, b) => a.uploaded.getTime() - b.uploaded.getTime());
  let copied = 0;
  for (const o of fresh.slice(0, 200)) {
    const obj = await env.PRIVATE.get(o.key);
    if (!obj) continue;
    await b2Put(
      cfg,
      `photos/${o.key}.enc`,
      await encryptBytes(env.BACKUP_KEY, new Uint8Array(await obj.arrayBuffer())),
      now,
      fetchFn,
    );
    watermark = Math.max(watermark, o.uploaded.getTime());
    copied++;
  }
  out.photos = copied;
  out.photosPending = Math.max(0, fresh.length - copied);
  out.photoWatermark = watermark;
  return out;
}

/** Weekly: download the newest database backups, decrypt, count rows, compare with the manifest and the live database. */
export async function restoreCheck(env: BackupEnv, deps: BackupDeps): Promise<Summary> {
  const cfg = b2Config(env);
  if (!cfg || !env.BACKUP_KEY) return { skipped: true, reason: "b2_or_key_not_configured" };
  const now = deps.now();
  const fetchFn = f(deps);
  const out: Summary = {};
  for (const [label, db] of [
    ["core", env.CORE_DB],
    ["intake", env.INTAKE_DB],
  ] as const) {
    const keys = (await b2List(cfg, `db/${label}/`, now, fetchFn)).map((k) => k.key).sort();
    const newest = keys[keys.length - 1];
    if (!newest) throw new Error(`no_backup_${label}`);
    const text = new TextDecoder().decode(
      await gunzip(await decryptBytes(env.BACKUP_KEY, await b2Get(cfg, newest, now, fetchFn))),
    );
    const counts: Record<string, number> = {};
    let manifest: Record<string, number> | null = null;
    for (const line of text.split("\n")) {
      if (!line) continue;
      const j = JSON.parse(line) as { t: string; table?: string; tables?: Record<string, number> };
      if (j.t === "row" && j.table) counts[j.table] = (counts[j.table] ?? 0) + 1;
      if (j.t === "manifest" && j.tables) manifest = j.tables;
    }
    if (!manifest) throw new Error(`no_manifest_${label}`);
    for (const [t, c] of Object.entries(manifest))
      if ((counts[t] ?? 0) !== c) throw new Error(`count_mismatch_${label}`);
    // Compare with the live database; the day's changes are allowed.
    let drift = 0;
    for (const [t, c] of Object.entries(manifest)) {
      const live =
        (await db.prepare(`SELECT COUNT(*) AS n FROM ${quote(t)}`).first<{ n: number }>())?.n ?? 0;
      if (Math.abs(live - c) > Math.max(20, live * 0.5)) drift++;
    }
    out[`${label}_tables`] = Object.keys(manifest).length;
    out[`${label}_drift`] = drift;
    if (drift)
      await deps.notify?.(
        "P2",
        `Restore check: ${label} backup differs a lot from the live database in ${drift} table(s).`,
      );
  }
  return out;
}
