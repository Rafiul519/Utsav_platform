import type { Deps, Env } from "../env";
import { isoUtc } from "../lib/time";

export type JobDeps = Pick<Deps, "now" | "uuid" | "notify" | "ping">;
export type Summary = Record<string, number | string | boolean>;

/**
 * Runs one scheduled job and records it in job_runs (Architecture 18.4).
 * Never throws: a failed job is recorded, alerted and pinged as failed. Only the error NAME is stored, never its message.
 */
export async function runJob(
  env: Pick<Env, "CORE_DB">,
  job: string,
  deps: JobDeps,
  fn: () => Promise<Summary>,
): Promise<{ ok: boolean; summary: Summary }> {
  const id = deps.uuid();
  const started = isoUtc(deps.now());
  await env.CORE_DB.prepare(
    "INSERT INTO job_runs (id, job, started_at, status, summary) VALUES (?,?,?,'running','{}')",
  )
    .bind(id, job, started)
    .run();
  try {
    const summary = await fn();
    await env.CORE_DB.prepare(
      "UPDATE job_runs SET status='ok', finished_at=?, summary=? WHERE id=?",
    )
      .bind(isoUtc(deps.now()), JSON.stringify(summary), id)
      .run();
    await deps.ping?.(job, true);
    return { ok: true, summary };
  } catch (e) {
    const kind = e instanceof Error ? e.name : "Error";
    const summary: Summary = { error: kind };
    try {
      await env.CORE_DB.prepare(
        "UPDATE job_runs SET status='failed', finished_at=?, summary=? WHERE id=?",
      )
        .bind(isoUtc(deps.now()), JSON.stringify(summary), id)
        .run();
    } catch {
      // core_db itself down: the alert below still goes out
    }
    await deps.notify?.("P2", `Job ${job} failed (${kind}).`);
    await deps.ping?.(job, false);
    return { ok: false, summary };
  }
}
