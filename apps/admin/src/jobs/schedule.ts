import type { Deps, Env } from "../env";
import { foldProblems } from "../services/problems.service";
import { backupJob, restoreCheck } from "./backup";
import { canaryJob } from "./canary";
import { runScheduledErasure } from "./erase";
import {
  checkPointers,
  cleanOrphans,
  dailyChecks,
  expirySweep,
  importApprovalsJob,
  repairStuck,
} from "./reconcile";
import { retentionSweep } from "./retention";
import { runJob } from "./runner";

/** Which job runs for which cron line in wrangler.jsonc (Architecture D-27). */
export const CRON_5MIN = "*/5 * * * *";
export const CRON_HOURLY = "0 * * * *";
export const CRON_DAILY = "30 2 * * *";

type SchedDeps = Pick<Deps, "now" | "uuid" | "notify" | "ping" | "fetch">;

export async function runScheduled(
  cron: string,
  env: Env,
  deps: SchedDeps,
  requestId: string,
): Promise<string[]> {
  const ran: string[] = [];
  const run = async (
    name: string,
    fn: () => Promise<Record<string, number | string | boolean>>,
  ) => {
    ran.push(name);
    await runJob(env, name, deps, fn);
  };

  if (cron === CRON_5MIN) {
    await run("canary", () => canaryJob(env, deps));
    await run("approvals-import", async () => ({
      ...(await importApprovalsJob(env, requestId, deps)),
    }));
  } else if (cron === CRON_HOURLY) {
    await run("reconcile", async () => ({
      ...(await repairStuck(env, deps)),
      ...(await checkPointers(env, requestId, deps)),
      ...(await expirySweep(env, requestId, deps)),
    }));
    await run("problems-fold", async () => ({ ...(await foldProblems(env, deps)) }));
  } else if (cron === CRON_DAILY) {
    await run("daily-jobs", async () => ({
      ...(await expirySweep(env, requestId, deps)),
      ...(await cleanOrphans(env, deps)),
      ...(await retentionSweep(env, deps)),
      ...(await dailyChecks(env, deps)),
      ...(await (async () => {
        const e = await runScheduledErasure(env, requestId, deps);
        return { erased: e.done, eraseFailed: e.failed };
      })()),
    }));
    await run("backup", () => backupJob(env, deps));
    if (deps.now().getUTCDay() === 0) await run("restore-check", () => restoreCheck(env, deps));
  }
  return ran;
}
