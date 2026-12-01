import type { Deps, Env } from "../env";
import { auditStmt } from "../lib/audit";
import { minimalPointer, readPointer, writePointer } from "../lib/pointer";
import { deletePrefix, listAll } from "../lib/r2";
import { addDays, isoUtc } from "../lib/time";
import { importLinkApprovals } from "../services/approval.service";
import { revokePointer } from "../services/preview.service";
import { rebuildLivePointer } from "../services/site.service";
import { b2Config } from "./b2";

/** The reconciler and the sweeps (Architecture 13.4, 18.4). Each function proves its fix from the database or raises an alert. */

export type ReconEnv = Pick<Env, "CORE_DB" | "INTAKE_DB" | "PRIVATE" | "PUBLISHED"> &
  Partial<Pick<Env, "B2_ENDPOINT" | "B2_BUCKET" | "B2_KEY_ID" | "B2_APP_KEY">>;
export type ReconDeps = Pick<Deps, "now" | "uuid" | "notify">;
const HOUR = 3_600_000;

/** Live sites past their end moment: order Expired, pointer shrunk. Guests are already blocked by the pointer's own date. */
export async function expirySweep(
  env: ReconEnv,
  requestId: string,
  deps: ReconDeps,
): Promise<{ expired: number; previewsCleaned: number }> {
  const db = env.CORE_DB;
  const nowIso = isoUtc(deps.now());
  const due = (
    await db
      .prepare(
        `SELECT o.id, o.ref_code, o.version, s.expires_at, a.id AS address_id, a.slug, a.pointer_seq
         FROM orders o JOIN sites s ON s.order_id = o.id LEFT JOIN site_addresses a ON a.id = s.current_address_id
         WHERE o.status = 'live' AND s.expires_at <= ? LIMIT 100`,
      )
      .bind(nowIso)
      .all<{
        id: string;
        ref_code: string;
        version: number;
        expires_at: string;
        address_id: string | null;
        slug: string | null;
        pointer_seq: number;
      }>()
  ).results;
  let expired = 0;
  for (const d of due) {
    let seq = d.pointer_seq;
    let etag: string | null = null;
    if (d.slug && d.address_id) {
      const cur = await readPointer(env.PUBLISHED, d.slug);
      if (cur && cur.pointer?.state !== "withdrawn" && cur.pointer?.state !== "revoked") {
        const w = await writePointer(
          env.PUBLISHED,
          d.slug,
          minimalPointer(
            { siteAddressId: d.address_id, seq: cur.pointer?.seq ?? seq },
            "withdrawn",
            nowIso,
            d.expires_at,
          ),
          cur.etag,
        );
        if (!w) {
          await deps.notify?.(
            "P2",
            `Expiry sweep: pointer of ${d.ref_code} changed while shrinking. Will retry.`,
          );
          continue;
        }
        seq = (cur.pointer?.seq ?? seq) + 1;
        etag = w.etag;
      }
    }
    const res = await db.batch([
      db
        .prepare(
          "UPDATE orders SET status='expired', status_changed_at=?, updated_at=?, version=version+1, erase_due_at=? WHERE id=? AND status='live'",
        )
        .bind(nowIso, nowIso, isoUtc(addDays(new Date(d.expires_at), 30)), d.id),
      db
        .prepare(
          "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,'live','expired',?,NULL,NULL WHERE changes() > 0",
        )
        .bind(deps.uuid(), d.id, nowIso),
      db
        .prepare(
          "UPDATE site_addresses SET state='expired', state_changed_at=?, pointer_seq=?, pointer_etag=COALESCE(?, pointer_etag) WHERE id=? AND changes() > 0",
        )
        .bind(nowIso, seq, etag, d.address_id),
      db.prepare("UPDATE sites SET google_visible=0 WHERE order_id=? AND changes() > 0").bind(d.id),
      auditStmt(db, {
        id: deps.uuid(),
        at: nowIso,
        staffId: null,
        action: "site.expire",
        entityType: "order",
        entityId: d.id,
        detail: {},
        requestId,
      }),
    ]);
    if ((res[0]?.meta?.changes ?? 0) > 0) expired++;
  }

  // Old preview links (7 days) of orders that are not waiting on a customer or on publishing.
  const oldPreviews = (
    await db
      .prepare(
        `SELECT a.id, a.slug, a.snapshot_id FROM site_addresses a JOIN orders o ON o.id = a.order_id
         WHERE a.kind='preview' AND a.state IN ('active','revoked','expired') AND a.expires_at <= ? AND o.status NOT IN ('in_preview','approved') LIMIT 100`,
      )
      .bind(nowIso)
      .all<{ id: string; slug: string; snapshot_id: string }>()
  ).results;
  let previewsCleaned = 0;
  for (const p of oldPreviews) {
    await revokePointer(env.PUBLISHED, p.slug, p.id, nowIso);
    await env.PUBLISHED.delete(`sites/${p.slug}/pointer.json`);
    await deletePrefix(env.PUBLISHED, `snapshots/${p.snapshot_id}/`);
    await db.batch([
      db
        .prepare(
          "UPDATE site_addresses SET state='deleted', pointer_etag=NULL, state_changed_at=? WHERE id=?",
        )
        .bind(nowIso, p.id),
      db
        .prepare(
          "UPDATE snapshots SET files='{}', deleted_at=COALESCE(deleted_at, ?) WHERE id=? AND kind='preview'",
        )
        .bind(nowIso, p.snapshot_id),
    ]);
    previewsCleaned++;
  }
  return { expired, previewsCleaned };
}

/** Hourly: publishes stuck for 15+ minutes become "failed"; media stuck for 1+ hour is rejected and its upload removed. */
export async function repairStuck(
  env: ReconEnv,
  deps: ReconDeps,
): Promise<{ publishFailed: number; mediaRejected: number }> {
  const db = env.CORE_DB;
  const now = deps.now();
  const stuck = (
    await db
      .prepare(
        "SELECT s.order_id, o.ref_code FROM sites s JOIN orders o ON o.id = s.order_id WHERE s.publish_state='publishing' AND s.publish_started_at <= ?",
      )
      .bind(isoUtc(new Date(now.getTime() - 15 * 60_000)))
      .all<{ order_id: string; ref_code: string }>()
  ).results;
  for (const s of stuck) {
    await db
      .prepare(
        "UPDATE sites SET publish_state='failed', publish_error='timeout' WHERE order_id=? AND publish_state='publishing'",
      )
      .bind(s.order_id)
      .run();
    await deps.notify?.(
      "P2",
      `Publish of ${s.ref_code} was stuck and is marked failed. Press Publish again.`,
    );
  }
  const media = (
    await db
      .prepare(
        "SELECT id FROM media WHERE status IN ('pending','quarantined','processing') AND created_at <= ? LIMIT 200",
      )
      .bind(isoUtc(new Date(now.getTime() - HOUR)))
      .all<{ id: string }>()
  ).results;
  for (const m of media) {
    await env.PRIVATE.delete(`quarantine/${m.id}`);
    await db
      .prepare(
        "UPDATE media SET status='rejected', reject_reason='stuck' WHERE id=? AND status IN ('pending','quarantined','processing')",
      )
      .bind(m.id)
      .run();
  }
  return { publishFailed: stuck.length, mediaRejected: media.length };
}

/** Compares each live-kind pointer with the database (Architecture 13.4 table). */
export async function checkPointers(
  env: ReconEnv,
  requestId: string,
  deps: ReconDeps,
): Promise<{ checked: number; rebuilt: number; rolledForward: number; alerts: number }> {
  const db = env.CORE_DB;
  const nowIso = isoUtc(deps.now());
  const rows = (
    await db
      .prepare(
        `SELECT a.id, a.slug, a.state, a.pointer_seq, a.pointer_etag, a.snapshot_id, a.expires_at, o.id AS order_id, o.ref_code, o.status, o.version
         FROM site_addresses a JOIN orders o ON o.id = a.order_id
         WHERE a.kind='live' AND a.state IN ('active','withdrawn','expired')`,
      )
      .all<{
        id: string;
        slug: string;
        state: string;
        pointer_seq: number;
        pointer_etag: string | null;
        snapshot_id: string;
        expires_at: string | null;
        order_id: string;
        ref_code: string;
        status: string;
        version: number;
      }>()
  ).results;
  let rebuilt = 0;
  let rolledForward = 0;
  let alerts = 0;
  for (const r of rows) {
    const cur = await readPointer(env.PUBLISHED, r.slug);
    const shouldServe = r.state === "active" && r.status === "live";
    if (!cur || !cur.pointer) {
      // Missing or invalid pointer.
      if (shouldServe) {
        if (await rebuildLivePointer(env, r.order_id, nowIso)) {
          rebuilt++;
          await deps.notify?.(
            "P2",
            `Pointer of ${r.ref_code} was missing or invalid and was rebuilt from the database.`,
          );
        } else {
          alerts++;
          await deps.notify?.(
            "P1",
            `Pointer of ${r.ref_code} is missing and could NOT be rebuilt.`,
          );
        }
      } else {
        const w = await writePointer(
          env.PUBLISHED,
          r.slug,
          minimalPointer(
            { siteAddressId: r.id, seq: Math.max(r.pointer_seq, 0) },
            "withdrawn",
            nowIso,
            r.expires_at ?? nowIso,
          ),
          cur ? cur.etag : null,
        );
        if (w) rebuilt++;
      }
      continue;
    }
    const p = cur.pointer;
    if (p.seq > r.pointer_seq) {
      // The pointer is ahead of the database: a publish or withdraw stopped half-way.
      if (p.state === "withdrawn" && r.status === "live") {
        const res = await db.batch([
          db
            .prepare(
              "UPDATE orders SET status='withdrawn', status_changed_at=?, updated_at=?, version=version+1, erase_due_at=? WHERE id=? AND status='live'",
            )
            .bind(
              nowIso,
              nowIso,
              isoUtc(addDays(new Date(r.expires_at ?? nowIso), 30)),
              r.order_id,
            ),
          db
            .prepare(
              "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,'live','withdrawn',?,NULL,'finished by reconciler' WHERE changes() > 0",
            )
            .bind(deps.uuid(), r.order_id, nowIso),
          db
            .prepare(
              "UPDATE site_addresses SET state='withdrawn', state_changed_at=?, pointer_seq=?, pointer_etag=? WHERE id=? AND changes() > 0",
            )
            .bind(nowIso, p.seq, cur.etag, r.id),
          db
            .prepare("UPDATE sites SET google_visible=0 WHERE order_id=? AND changes() > 0")
            .bind(r.order_id),
          auditStmt(db, {
            id: deps.uuid(),
            at: nowIso,
            staffId: null,
            action: "site.withdraw_rollforward",
            entityType: "order",
            entityId: r.order_id,
            detail: {},
            requestId,
          }),
        ]);
        if ((res[0]?.meta?.changes ?? 0) > 0) rolledForward++;
      } else if (p.state === "live" && p.snapshotId === r.snapshot_id && r.state === "active") {
        // Same snapshot, newer seq (renew, reset password, Google switch): record the new seq and etag.
        await db
          .prepare("UPDATE site_addresses SET pointer_seq=?, pointer_etag=? WHERE id=?")
          .bind(p.seq, cur.etag, r.id)
          .run();
        rolledForward++;
      } else {
        alerts++;
        await deps.notify?.(
          "P1",
          `Pointer of ${r.ref_code} is ahead of the database and cannot be rolled forward safely. Check it by hand.`,
        );
      }
      continue;
    }
    if (p.seq === r.pointer_seq && r.pointer_etag && cur.etag && cur.etag !== r.pointer_etag) {
      alerts++;
      await deps.notify?.(
        "P1",
        `Pointer of ${r.ref_code} changed outside the system (etag differs).`,
      );
      continue;
    }
    // Pointer says live but the database says it should not serve (e.g. a withdraw that never wrote the pointer): shut it.
    if (!shouldServe && p.state === "live") {
      const w = await writePointer(
        env.PUBLISHED,
        r.slug,
        minimalPointer(
          { siteAddressId: r.id, seq: p.seq },
          "withdrawn",
          nowIso,
          r.expires_at ?? nowIso,
        ),
        cur.etag,
      );
      if (w) {
        await db
          .prepare("UPDATE site_addresses SET pointer_seq=?, pointer_etag=? WHERE id=?")
          .bind(p.seq + 1, w.etag, r.id)
          .run();
        rebuilt++;
        await deps.notify?.(
          "P2",
          `Pointer of ${r.ref_code} was live while the order is ${r.status}. It was shut.`,
        );
      }
    }
  }
  return { checked: rows.length, rebuilt, rolledForward, alerts };
}

/** Daily: files and pointers that no database row owns (older than 1 hour, so a publish in progress is left alone). */
export async function cleanOrphans(
  env: ReconEnv,
  deps: ReconDeps,
): Promise<{ orphanSnapshots: number; orphanPointers: number }> {
  const db = env.CORE_DB;
  const cutoff = deps.now().getTime() - HOUR;
  const nowIso = isoUtc(deps.now());

  const snapObjs = await listAll(env.PUBLISHED, "snapshots/");
  const byId = new Map<string, Date>();
  for (const o of snapObjs) {
    const id = o.key.split("/")[1] ?? "";
    const prev = byId.get(id);
    if (!prev || o.uploaded > prev) byId.set(id, o.uploaded);
  }
  let orphanSnapshots = 0;
  for (const [id, newest] of byId) {
    if (!id || newest.getTime() > cutoff) continue;
    const known = await db.prepare("SELECT 1 AS x FROM snapshots WHERE id = ?").bind(id).first();
    if (known) continue;
    await deletePrefix(env.PUBLISHED, `snapshots/${id}/`);
    orphanSnapshots++;
  }

  let orphanPointers = 0;
  for (const o of await listAll(env.PUBLISHED, "sites/")) {
    const m = /^sites\/([a-z0-9]{16})\/pointer\.json$/.exec(o.key);
    if (!m || o.uploaded.getTime() > cutoff) continue;
    const known = await db
      .prepare("SELECT 1 AS x FROM site_addresses WHERE slug = ?")
      .bind(m[1])
      .first();
    if (known) continue;
    const cur = await readPointer(env.PUBLISHED, m[1] as string);
    if (cur?.pointer && (cur.pointer.state === "live" || cur.pointer.state === "preview")) {
      await writePointer(
        env.PUBLISHED,
        m[1] as string,
        minimalPointer(
          { siteAddressId: cur.pointer.siteAddressId, seq: cur.pointer.seq },
          "revoked",
          nowIso,
          nowIso,
        ),
        cur.etag,
      );
      orphanPointers++;
      await deps.notify?.("P1", "An unknown live pointer (no database row) was found and revoked.");
    }
  }
  return { orphanSnapshots, orphanPointers };
}

/** Every 5 minutes: customer approvals waiting in intake_db are copied in. */
export async function importApprovalsJob(
  env: ReconEnv,
  requestId: string,
  deps: ReconDeps,
): Promise<{ approved: number; changes: number; ignored: number }> {
  return importLinkApprovals(env, null, requestId, deps);
}

/** Daily health checks that only alert: stale backup, foreign-key problems. */
export async function dailyChecks(
  env: ReconEnv,
  deps: ReconDeps,
): Promise<{ backupAgeHours: number; fkProblems: number }> {
  const db = env.CORE_DB;
  let backupAgeHours = -1;
  if (b2Config(env)) {
    const last = await db
      .prepare(
        "SELECT finished_at f FROM job_runs WHERE job='backup' AND status='ok' ORDER BY finished_at DESC LIMIT 1",
      )
      .first<{ f: string }>();
    if (last) {
      backupAgeHours = Math.round((deps.now().getTime() - new Date(last.f).getTime()) / HOUR);
      if (backupAgeHours > 26)
        await deps.notify?.("P2", `Last good backup is ${backupAgeHours} hours old.`);
    } else {
      const first = await db
        .prepare("SELECT MIN(started_at) s FROM job_runs")
        .first<{ s: string | null }>();
      if (first?.s && deps.now().getTime() - new Date(first.s).getTime() > 26 * HOUR)
        await deps.notify?.("P2", "No successful backup has ever run.");
    }
  }
  let fkProblems = 0;
  try {
    fkProblems = (await db.prepare("PRAGMA foreign_key_check").all()).results.length;
    if (fkProblems)
      await deps.notify?.("P2", `Database foreign-key check found ${fkProblems} bad row(s).`);
  } catch {
    // PRAGMA not available on this connection: skip rather than fail the job
  }
  return { backupAgeHours, fkProblems };
}
