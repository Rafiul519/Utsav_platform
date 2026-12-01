import type { Deps, Env } from "../env";
import { addDays, isoUtc } from "../lib/time";

/**
 * Daily retention clean-up (Architecture 14.5). Only data that the schedule says must go.
 * Not done here, on purpose:
 *  - audit_log (12 months): the table is append-only by database triggers, so no code path may delete it. Owner decision pending.
 *  - order shells (7 years): nothing to do for years.
 */
export async function retentionSweep(
  env: Pick<Env, "CORE_DB" | "INTAKE_DB">,
  deps: Pick<Deps, "now">,
): Promise<Record<string, number>> {
  const now = deps.now();
  const d30 = isoUtc(addDays(now, -30));
  const d14 = isoUtc(addDays(now, -14));
  const d90 = isoUtc(addDays(now, -90));
  const h48 = isoUtc(new Date(now.getTime() - 48 * 3_600_000));
  const y1 = isoUtc(addDays(now, -365));
  const nowIso = isoUtc(now);
  const n = (r: { meta?: { changes?: number } }) => r.meta?.changes ?? 0;

  const intake = await env.INTAKE_DB.batch([
    env.INTAKE_DB.prepare("DELETE FROM enquiries WHERE created_at <= ?").bind(d30),
    env.INTAKE_DB.prepare(
      "DELETE FROM approvals WHERE token_id IN (SELECT id FROM approval_tokens WHERE expires_at <= ?)",
    ).bind(d30),
    env.INTAKE_DB.prepare("DELETE FROM approval_tokens WHERE expires_at <= ?").bind(d30),
    env.INTAKE_DB.prepare("DELETE FROM client_errors WHERE at <= ?").bind(d30),
    env.INTAKE_DB.prepare("DELETE FROM problem_reports WHERE received_at <= ?").bind(d14),
  ]);
  const core = await env.CORE_DB.batch([
    env.CORE_DB.prepare("DELETE FROM idempotency_keys WHERE created_at <= ?").bind(h48),
    env.CORE_DB.prepare("DELETE FROM job_runs WHERE started_at <= ?").bind(d90),
    env.CORE_DB.prepare(
      "DELETE FROM problems WHERE delete_after IS NOT NULL AND delete_after <= ?",
    ).bind(nowIso),
    env.CORE_DB.prepare(
      "DELETE FROM consents WHERE subject_type='order' AND subject_id IN (SELECT id FROM orders WHERE erased_at IS NOT NULL AND erased_at <= ?)",
    ).bind(y1),
    env.CORE_DB.prepare(
      "DELETE FROM approvals WHERE order_id IN (SELECT id FROM orders WHERE erased_at IS NOT NULL AND erased_at <= ?)",
    ).bind(y1),
  ]);
  return {
    enquiries: n(intake[0] ?? {}),
    approvalTokens: n(intake[2] ?? {}),
    clientErrors: n(intake[3] ?? {}),
    problemReports: n(intake[4] ?? {}),
    idempotencyKeys: n(core[0] ?? {}),
    jobRuns: n(core[1] ?? {}),
    problems: n(core[2] ?? {}),
    consents: n(core[3] ?? {}),
    approvalEvidence: n(core[4] ?? {}),
  };
}
