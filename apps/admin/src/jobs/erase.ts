import type { Deps, Env } from "../env";
import { auditStmt } from "../lib/audit";
import { minimalPointer, readPointer, writePointer } from "../lib/pointer";
import { deletePrefix, listAll } from "../lib/r2";
import { isoUtc } from "../lib/time";
import type { Result } from "../services/order.service";
import { b2Config, readLedger, writeLedger } from "./b2";

/**
 * Permanent erasure of one order (Architecture 14.6 and ADR-A10). Every step checks what is already done,
 * so the whole thing can be repeated after a crash. Rows that other tables point at (snapshots, media, addresses)
 * are emptied and marked deleted rather than removed, because the schema keeps approval evidence.
 */

export type EraseEnv = Pick<Env, "CORE_DB" | "INTAKE_DB" | "PRIVATE" | "PUBLISHED"> &
  Partial<Pick<Env, "B2_ENDPOINT" | "B2_BUCKET" | "B2_KEY_ID" | "B2_APP_KEY">>;
type EraseDeps = Pick<Deps, "now" | "uuid" | "notify" | "fetch">;

const fail = (
  code: Extract<Result<never>, { ok: false }>["code"],
  message: string,
): Result<never> => ({ ok: false, code, message });
const ERASABLE = ["withdrawn", "expired", "cancelled"];

export interface EraseInput {
  orderId: string;
  kind: "scheduled" | "requested";
  staffId: string | null;
  /** Only the restore script sets this: erase whatever state the restored order is in. */
  force?: boolean;
}

export async function eraseOrder(
  env: EraseEnv,
  input: EraseInput,
  requestId: string,
  deps: EraseDeps,
): Promise<Result<{ refCode: string; replay: boolean }>> {
  const db = env.CORE_DB;
  const now = deps.now();
  const nowIso = isoUtc(now);
  const o = await db
    .prepare("SELECT id, ref_code, status, customer_id FROM orders WHERE id = ?")
    .bind(input.orderId)
    .first<{ id: string; ref_code: string; status: string; customer_id: string }>();
  if (!o) return fail("not_found", "Order nahi mila.");
  if (o.status === "erased") return { ok: true, value: { refCode: o.ref_code, replay: true } };
  if (!input.force && !ERASABLE.includes(o.status))
    return fail(
      "not_allowed",
      "Pehle site withdraw ya order cancel karein. Live order seedha erase nahi hota.",
    );

  // Erasure log row (reuse a run that was cut off).
  let logId =
    (
      await db
        .prepare(
          "SELECT id FROM erasure_log WHERE order_id = ? AND status IN ('running','failed') ORDER BY started_at DESC LIMIT 1",
        )
        .bind(o.id)
        .first<{ id: string }>()
    )?.id ?? null;
  const steps: string[] = [];
  const saveLog = async (status: "running" | "done" | "failed") => {
    if (!logId) return;
    await db
      .prepare(
        "UPDATE erasure_log SET status=?, steps=?, finished_at=?, verified_at=CASE WHEN ?='done' THEN ? ELSE verified_at END WHERE id=?",
      )
      .bind(status, JSON.stringify(steps), nowIso, status, nowIso, logId)
      .run();
  };
  if (!logId) {
    logId = deps.uuid();
    const due =
      (
        await db
          .prepare("SELECT erase_due_at d FROM orders WHERE id = ?")
          .bind(o.id)
          .first<{ d: string | null }>()
      )?.d ?? nowIso;
    await db
      .prepare(
        "INSERT INTO erasure_log (id, order_id, ref_code, kind, due_at, started_at, status, steps, requested_by) VALUES (?,?,?,?,?,?, 'running','[]',?)",
      )
      .bind(logId, o.id, o.ref_code, input.kind, due, nowIso, input.staffId)
      .run();
  } else {
    await db
      .prepare("UPDATE erasure_log SET status='running', finished_at=NULL WHERE id=?")
      .bind(logId)
      .run();
  }

  try {
    const addresses = (
      await db
        .prepare("SELECT id, slug, expires_at FROM site_addresses WHERE order_id = ?")
        .bind(o.id)
        .all<{ id: string; slug: string; expires_at: string | null }>()
    ).results;
    const snapshots = (
      await db
        .prepare("SELECT id FROM snapshots WHERE order_id = ?")
        .bind(o.id)
        .all<{ id: string }>()
    ).results;
    const media = (
      await db.prepare("SELECT id FROM media WHERE order_id = ?").bind(o.id).all<{ id: string }>()
    ).results;

    // 1. Every pointer becomes the minimal "revoked" form (no file list, no password hash).
    for (const a of addresses) {
      const cur = await readPointer(env.PUBLISHED, a.slug);
      if (cur && cur.pointer?.state !== "revoked") {
        const seq = cur.pointer?.seq ?? 0;
        const w = await writePointer(
          env.PUBLISHED,
          a.slug,
          minimalPointer({ siteAddressId: a.id, seq }, "revoked", nowIso, a.expires_at ?? nowIso),
          cur.etag,
        );
        if (!w) throw new Error("pointer_conflict");
      }
    }
    steps.push("pointers_revoked");

    // 2. Published files and pointer objects.
    for (const s of snapshots) await deletePrefix(env.PUBLISHED, `snapshots/${s.id}/`);
    for (const a of addresses) await env.PUBLISHED.delete(`sites/${a.slug}/pointer.json`);
    steps.push("published_deleted");

    // 3. Private photos and anything left in quarantine.
    for (const m of media) {
      await deletePrefix(env.PRIVATE, `masters/${m.id}/`);
      await env.PRIVATE.delete(`quarantine/${m.id}`);
    }
    steps.push("private_deleted");

    // 4. Intake side: tokens and customer approvals for this order.
    await env.INTAKE_DB.batch([
      env.INTAKE_DB.prepare(
        "DELETE FROM approvals WHERE token_id IN (SELECT id FROM approval_tokens WHERE order_id = ?)",
      ).bind(o.id),
      env.INTAKE_DB.prepare("DELETE FROM approval_tokens WHERE order_id = ?").bind(o.id),
    ]);
    steps.push("intake_cleaned");

    // 5. Core database, one atomic batch. Rows are emptied, not removed (approval evidence keeps pointing at them).
    const eraseStatus = input.force
      ? "status <> 'erased'"
      : "status IN ('withdrawn','expired','cancelled')";
    const reason = input.kind === "scheduled" ? "retention" : "requested";
    await db.batch([
      db
        .prepare(
          "UPDATE media SET status='deleted', master_key=NULL, display_key=NULL, thumb_key=NULL, alt_text=NULL, sha256=NULL, deleted_at=COALESCE(deleted_at, ?) WHERE order_id=?",
        )
        .bind(nowIso, o.id),
      db
        .prepare(
          "UPDATE snapshots SET files='{}', deleted_at=COALESCE(deleted_at, ?) WHERE order_id=?",
        )
        .bind(nowIso, o.id),
      db
        .prepare(
          "UPDATE site_addresses SET state='deleted', pointer_etag=NULL, state_changed_at=? WHERE order_id=? AND state <> 'deleted'",
        )
        .bind(nowIso, o.id),
      db
        .prepare(
          "UPDATE sites SET pw_hash=NULL, google_visible=0, google_visible_note=NULL, unpaid_publish_reason=NULL, unpaid_publish_by=NULL WHERE order_id=?",
        )
        .bind(o.id),
      db
        .prepare(
          "UPDATE approvals SET note = CASE WHEN method='staff_recorded' THEN '[erased]' ELSE NULL END WHERE order_id=?",
        )
        .bind(o.id),
      db
        .prepare(
          "UPDATE site_extensions SET note = CASE WHEN note IS NULL THEN NULL ELSE '[erased]' END WHERE order_id=?",
        )
        .bind(o.id),
      db.prepare("UPDATE order_status_history SET note = NULL WHERE order_id=?").bind(o.id),
      db
        .prepare(
          "UPDATE consents SET evidence_note = NULL WHERE subject_type='order' AND subject_id=?",
        )
        .bind(o.id),
      // The guarded chain: order row first, then history and audit only if it really changed.
      db
        .prepare(
          `UPDATE orders SET status='erased', status_changed_at=?, updated_at=?, version=version+1, data='{}', internal_note=NULL, erased_at=?, erase_due_at=NULL WHERE id=? AND ${eraseStatus}`,
        )
        .bind(nowIso, nowIso, nowIso, o.id),
      db
        .prepare(
          "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,?,'erased',?,?,NULL WHERE changes() > 0",
        )
        .bind(deps.uuid(), o.id, o.status, nowIso, input.staffId),
      auditStmt(db, {
        id: deps.uuid(),
        at: nowIso,
        staffId: input.staffId,
        action: "order.erase",
        entityType: "order",
        entityId: o.id,
        detail: { ref: o.ref_code, reason, from: o.status },
        requestId,
      }),
      db
        .prepare(
          `UPDATE customers SET name='[erased]', phone_e164='', erased_at=?, updated_at=?
           WHERE id=? AND erased_at IS NULL AND NOT EXISTS (SELECT 1 FROM orders WHERE customer_id=? AND status <> 'erased')`,
        )
        .bind(nowIso, nowIso, o.customer_id, o.customer_id),
    ]);
    steps.push("database_erased");

    // 6. Ledger outside the database (ADR-A10). Needed after a restore. Without B2 configured this step is reported, not hidden.
    const b2 = b2Config(env);
    if (b2) {
      await writeLedger(
        b2,
        { orderId: o.id, ref: o.ref_code, erasedAt: nowIso },
        now,
        deps.fetch ?? ((u, i) => fetch(u, i)),
      );
      steps.push("ledger_written");
    } else {
      steps.push("ledger_skipped_no_b2");
    }

    // 7. Verify: old address answers nothing, storage prefixes are empty.
    for (const a of addresses) {
      const cur = await readPointer(env.PUBLISHED, a.slug);
      if (cur) throw new Error("verify_pointer_present");
    }
    for (const s of snapshots)
      if ((await listAll(env.PUBLISHED, `snapshots/${s.id}/`)).length)
        throw new Error("verify_published_not_empty");
    for (const m of media)
      if ((await listAll(env.PRIVATE, `masters/${m.id}/`)).length)
        throw new Error("verify_private_not_empty");
    const st = await db
      .prepare("SELECT status FROM orders WHERE id=?")
      .bind(o.id)
      .first<{ status: string }>();
    if (st?.status !== "erased") throw new Error("verify_order_not_erased");
    steps.push("verified");
    await saveLog("done");
    return { ok: true, value: { refCode: o.ref_code, replay: false } };
  } catch (e) {
    const kind = e instanceof Error ? e.message.slice(0, 40) : "error";
    steps.push(`failed:${kind}`);
    await saveLog("failed");
    await deps.notify?.(
      "P1",
      `Erasure of ${o.ref_code} failed (${kind}). It will be retried by the daily job.`,
    );
    return fail(
      "conflict",
      `Erase poora nahi hua (${kind}). Dobara try karein, ya kal automatic retry hoga.`,
    );
  }
}

/** Daily job: erase every order whose 30 days are over (and whose earlier run failed). */
export async function runScheduledErasure(
  env: EraseEnv,
  requestId: string,
  deps: EraseDeps,
): Promise<{ done: number; failed: number }> {
  const nowIso = isoUtc(deps.now());
  const due = (
    await env.CORE_DB.prepare(
      "SELECT id FROM orders WHERE status IN ('withdrawn','expired','cancelled') AND erase_due_at IS NOT NULL AND erase_due_at <= ? ORDER BY erase_due_at LIMIT 25",
    )
      .bind(nowIso)
      .all<{ id: string }>()
  ).results;
  let done = 0;
  let failed = 0;
  for (const d of due) {
    const r = await eraseOrder(
      env,
      { orderId: d.id, kind: "scheduled", staffId: null },
      requestId,
      deps,
    );
    if (r.ok) done++;
    else failed++;
  }
  return { done, failed };
}

/** After ANY restore from backup: erase again everything on the offsite ledger (Architecture 14.6 step 8, ADR-A10). */
export async function replayErasureLedger(
  env: EraseEnv,
  requestId: string,
  deps: EraseDeps,
): Promise<{ replayed: number; alreadyErased: number; missing: number }> {
  const b2 = b2Config(env);
  if (!b2) throw new Error("b2_not_configured");
  const entries = await readLedger(b2, deps.now(), deps.fetch ?? ((u, i) => fetch(u, i)));
  let replayed = 0;
  let alreadyErased = 0;
  let missing = 0;
  for (const e of entries) {
    const row = await env.CORE_DB.prepare("SELECT status FROM orders WHERE id=?")
      .bind(e.orderId)
      .first<{ status: string }>();
    if (!row) {
      missing++;
      continue;
    }
    if (row.status === "erased") {
      alreadyErased++;
      continue;
    }
    const r = await eraseOrder(
      env,
      { orderId: e.orderId, kind: "scheduled", staffId: null, force: true },
      requestId,
      deps,
    );
    if (!r.ok) throw new Error("replay_failed");
    replayed++;
  }
  return { replayed, alreadyErased, missing };
}
