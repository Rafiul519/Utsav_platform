import type { OrderStatus } from "@utsav/shared";
import type { Deps, Env, Staff } from "../env";
import { auditStmt, idemStmt, readIdem } from "../lib/audit";
import { isoUtc } from "../lib/time";
import type { Result } from "./order.service";

const fail = (
  code: Extract<Result<never>, { ok: false }>["code"],
  message: string,
): Result<never> => ({ ok: false, code, message });

type Core = Pick<Env, "CORE_DB">;

/** The newest ACTIVE preview snapshot of an order, with its hash. */
async function latestPreview(db: D1Database, orderId: string) {
  return db
    .prepare(
      `SELECT s.id, s.content_hash FROM snapshots s JOIN site_addresses a ON a.snapshot_id = s.id
       WHERE s.order_id = ? AND s.kind='preview' AND a.state='active' AND s.deleted_at IS NULL
       ORDER BY s.created_at DESC, s.rowid DESC LIMIT 1`,
    )
    .bind(orderId)
    .first<{ id: string; content_hash: string }>();
}

/**
 * Staff records an approval received on WhatsApp (note required). Binds to the current preview snapshot's hash.
 * Approval and status move are ONE batch that only succeeds if the order is still in_preview at this version,
 * so an approval can never be written for an order that staff just moved back to Building (Architecture check 3).
 */
export async function recordStaffApproval(
  env: Core,
  staff: Staff,
  input: { orderId: string; expectedVersion: number; note: string; idempotencyKey: string },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ version: number }>> {
  const db = env.CORE_DB;
  const scope = `approval.record:${input.orderId}`;
  const prev = await readIdem<{ version: number }>(db, scope, input.idempotencyKey);
  if (prev) return { ok: true, value: prev, replay: true };

  const note = input.note.trim();
  if (!note) return fail("validation", "Customer ne kya kaha, uska note likhna zaroori hai.");
  if (note.length > 500) return fail("validation", "Note 500 akshar se chhota rakhein.");

  const o = await db
    .prepare("SELECT status, version FROM orders WHERE id = ?")
    .bind(input.orderId)
    .first<{ status: OrderStatus; version: number }>();
  if (!o) return fail("not_found", "Order nahi mila.");
  if (o.version !== input.expectedVersion)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  if (o.status !== "in_preview")
    return fail("not_allowed", "Approval sirf In-preview order ka record hota hai.");
  const snap = await latestPreview(db, input.orderId);
  if (!snap) return fail("not_allowed", "Is order ka koi chalu preview nahi hai.");

  const now = isoUtc(deps.now());
  const out = { version: o.version + 1 };
  const stmts = [
    db
      .prepare(
        "UPDATE orders SET status='approved', status_changed_at=?, updated_at=?, version=version+1 WHERE id=? AND status='in_preview' AND version=?",
      )
      .bind(now, now, input.orderId, o.version),
    db
      .prepare(
        `INSERT INTO approvals (id, order_id, snapshot_id, content_hash, method, decision, note, recorded_by, at)
         SELECT ?,?,?,?,'staff_recorded','approved',?,?,? WHERE changes() > 0`,
      )
      .bind(deps.uuid(), input.orderId, snap.id, snap.content_hash, note, staff.id, now),
    db
      .prepare(
        "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,'in_preview','approved',?,?,? WHERE changes() > 0",
      )
      .bind(deps.uuid(), input.orderId, now, staff.id, note),
    auditStmt(db, {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "approval.record",
      entityType: "order",
      entityId: input.orderId,
      detail: { method: "staff_recorded" },
      requestId,
    }),
    idemStmt(db, scope, input.idempotencyKey, out, now),
  ];
  let res: Array<{ meta?: { changes?: number } }>;
  try {
    res = (await db.batch(stmts)) as typeof res;
  } catch {
    const again = await readIdem<typeof out>(db, scope, input.idempotencyKey);
    return again
      ? { ok: true, value: again, replay: true }
      : fail("conflict", "Approval save nahi ho paya. Dobara try karein.");
  }
  if (!res[0]?.meta?.changes)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  return { ok: true, value: out };
}

export interface ImportSummary {
  approved: number;
  changes: number;
  ignored: number;
}

/**
 * Copies customer approvals from intake_db into core_db (Architecture 13.5).
 * An answer counts only if: the token was not revoked, the order is still in_preview, the snapshot is still the
 * newest preview, and the snapshot's hash equals the hash the token was made for. Everything else is ignored (audited).
 * Repeating it is safe: core approvals.intake_approval_id is UNIQUE and intake rows get imported_at.
 */
export async function importLinkApprovals(
  env: Pick<Env, "CORE_DB" | "INTAKE_DB">,
  orderId: string | null,
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<ImportSummary> {
  const sum: ImportSummary = { approved: 0, changes: 0, ignored: 0 };
  const rows = (
    await env.INTAKE_DB.prepare(
      `SELECT a.id, a.decision, a.note, a.at, t.order_id, t.snapshot_id, t.content_hash, t.revoked_at
         FROM approvals a JOIN approval_tokens t ON t.id = a.token_id
         WHERE a.imported_at IS NULL ${orderId ? "AND t.order_id = ?" : ""} ORDER BY a.at LIMIT 50`,
    )
      .bind(...(orderId ? [orderId] : []))
      .all<{
        id: string;
        decision: "approve" | "changes";
        note: string | null;
        at: string;
        order_id: string;
        snapshot_id: string;
        content_hash: string;
        revoked_at: string | null;
      }>()
  ).results;

  const now = isoUtc(deps.now());
  for (const r of rows) {
    const db = env.CORE_DB;
    const o = await db
      .prepare("SELECT status, version FROM orders WHERE id = ?")
      .bind(r.order_id)
      .first<{ status: OrderStatus; version: number }>();
    const snap = o ? await latestPreview(db, r.order_id) : null;
    const fresh =
      !!o &&
      !r.revoked_at &&
      o.status === "in_preview" &&
      snap?.id === r.snapshot_id &&
      snap.content_hash === r.content_hash;

    if (!fresh || !o) {
      await db
        .prepare(
          "INSERT INTO audit_log (id, at, staff_id, action, entity_type, entity_id, detail, request_id) VALUES (?,?,NULL,?,?,?,?,?)",
        )
        .bind(
          deps.uuid(),
          now,
          "approval.ignored_stale",
          "order",
          r.order_id,
          JSON.stringify({ decision: r.decision }),
          requestId,
        )
        .run();
      sum.ignored++;
    } else {
      const approve = r.decision === "approve";
      const to = approve ? "approved" : "building";
      const note = r.note ? r.note.slice(0, 500) : null;
      const stmts = [
        db
          .prepare(
            `UPDATE orders SET status=?, status_changed_at=?, updated_at=?, version=version+1
               ${approve ? "" : ", clock_started_at=?, clock_kind='change'"}
             WHERE id=? AND status='in_preview' AND version=?`,
          )
          .bind(...(approve ? [to, now, now] : [to, now, now, now]), r.order_id, o.version),
        db
          .prepare(
            `INSERT INTO approvals (id, order_id, snapshot_id, content_hash, method, decision, note, recorded_by, intake_approval_id, at)
             SELECT ?,?,?,?,'link',?,?,NULL,?,? WHERE changes() > 0`,
          )
          .bind(
            deps.uuid(),
            r.order_id,
            r.snapshot_id,
            r.content_hash,
            approve ? "approved" : "changes_requested",
            note,
            r.id,
            r.at,
          ),
        db
          .prepare(
            "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,'in_preview',?,?,NULL,? WHERE changes() > 0",
          )
          .bind(deps.uuid(), r.order_id, to, now, note),
        auditStmt(db, {
          id: deps.uuid(),
          at: now,
          staffId: null,
          action: "approval.link",
          entityType: "order",
          entityId: r.order_id,
          detail: { decision: r.decision },
          requestId,
        }),
      ];
      let changed = 0;
      try {
        const res = (await db.batch(stmts)) as Array<{ meta?: { changes?: number } }>;
        changed = res[0]?.meta?.changes ?? 0;
      } catch {
        changed = 0; // duplicate intake_approval_id: already imported earlier
      }
      if (changed) approve ? sum.approved++ : sum.changes++;
      else sum.ignored++;
    }
    await env.INTAKE_DB.prepare("UPDATE approvals SET imported_at = ? WHERE id = ?")
      .bind(now, r.id)
      .run();
  }
  return sum;
}
