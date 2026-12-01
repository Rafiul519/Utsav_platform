import { sha256Hex } from "@utsav/shared";
import type { Deps, Staff } from "../env";
import { addDays, isoUtc } from "../lib/time";
import { fail, guardedChange, type Result } from "./common";

type Pick2 = Pick<Deps, "now" | "uuid">;
const BATCH = 500;
const FIX_KEEP_DAYS = 14;

interface Report {
  id: string;
  received_at: string;
  area: string;
  code: string;
  path: string;
  status_code: number | null;
  browser_family: string;
}

/**
 * Hourly job (ADR-A15): copies public problem reports from intake_db into the staff list
 * `problems`, one row per kind of problem with a counter, then removes the copied reports.
 * Same problem = same (area, code, path, status). A fixed problem that shows up again re-opens.
 * The two databases cannot share a transaction, so the order is: write core, THEN delete intake.
 * If the delete fails, the next run counts those reports again (only a counter is affected).
 */
export async function foldProblems(
  env: { CORE_DB: D1Database; INTAKE_DB: D1Database },
  deps: Pick2,
): Promise<{ problemReports: number; problemKinds: number }> {
  const rows = (
    await env.INTAKE_DB.prepare(
      "SELECT id, received_at, area, code, path, status_code, browser_family FROM problem_reports ORDER BY received_at, id LIMIT ?",
    )
      .bind(BATCH)
      .all<Report>()
  ).results;
  if (rows.length === 0) return { problemReports: 0, problemKinds: 0 };

  const groups = new Map<string, { r: Report; n: number; first: string; last: string }>();
  for (const r of rows) {
    const fp = (await sha256Hex(`${r.area}|${r.code}|${r.path}|${r.status_code ?? ""}`)).slice(
      0,
      32,
    );
    const g = groups.get(fp);
    if (g) {
      g.n += 1;
      if (r.received_at > g.last) {
        g.last = r.received_at;
        g.r = r;
      }
      if (r.received_at < g.first) g.first = r.received_at;
    } else groups.set(fp, { r, n: 1, first: r.received_at, last: r.received_at });
  }

  const db = env.CORE_DB;
  const stmts = [...groups.entries()].map(([fp, g]) =>
    db
      .prepare(
        `INSERT INTO problems (id, fingerprint, area, summary, detail, count, first_seen_at, last_seen_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')
         ON CONFLICT(fingerprint) DO UPDATE SET
           count = count + excluded.count,
           first_seen_at = min(first_seen_at, excluded.first_seen_at),
           last_seen_at = max(last_seen_at, excluded.last_seen_at),
           detail = excluded.detail,
           status = CASE WHEN status = 'fixed' THEN 'open' ELSE status END,
           fixed_by = CASE WHEN status = 'fixed' THEN NULL ELSE fixed_by END,
           fixed_at = CASE WHEN status = 'fixed' THEN NULL ELSE fixed_at END,
           delete_after = CASE WHEN status = 'fixed' THEN NULL ELSE delete_after END`,
      )
      .bind(
        deps.uuid(),
        fp,
        g.r.area,
        `${g.r.code} on ${g.r.path}`.slice(0, 200),
        JSON.stringify({
          code: g.r.code,
          path: g.r.path,
          statusCode: g.r.status_code,
          browser: g.r.browser_family,
        }),
        g.n,
        g.first,
        g.last,
      ),
  );
  await db.batch(stmts);

  for (let i = 0; i < rows.length; i += 50) {
    const ids = rows.slice(i, i + 50).map((r) => r.id);
    await env.INTAKE_DB.prepare(
      `DELETE FROM problem_reports WHERE id IN (${ids.map(() => "?").join(",")})`,
    )
      .bind(...ids)
      .run();
  }
  return { problemReports: rows.length, problemKinds: groups.size };
}

/** Staff marks a problem fixed (kept 14 days, then the retention job deletes it), needs_retry, or open again. */
export async function setProblemStatus(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: { id: string; status: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  if (!["open", "needs_retry", "fixed"].includes(input.status))
    return fail("validation", "Status sahi nahi hai.");
  const db = env.CORE_DB;
  const nowD = deps.now();
  const now = isoUtc(nowD);
  const fixed = input.status === "fixed";
  return guardedChange(db, {
    scope: `problem.status:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db
      .prepare(
        "UPDATE problems SET status = ?, fixed_by = ?, fixed_at = ?, delete_after = ? WHERE id = ? AND status <> ?",
      )
      .bind(
        input.status,
        fixed ? staff.id : null,
        fixed ? now : null,
        fixed ? isoUtc(addDays(nowD, FIX_KEEP_DAYS)) : null,
        input.id,
        input.status,
      ),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "problem.status",
      entityType: "problem",
      entityId: input.id,
      detail: { to: input.status },
      requestId,
    },
    conflictMessage: "Problem nahi mila ya pehle se aisa hi hai.",
  });
}
