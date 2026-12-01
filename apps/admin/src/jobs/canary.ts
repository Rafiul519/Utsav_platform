import type { Deps, Env } from "../env";
import type { Summary } from "./runner";

/** Synthetic canary (Architecture 17.2 layer 2). Alerts only after 2 failed runs in a row, so one blip is ignored. */
type CanaryEnv = Pick<
  Env,
  | "CORE_DB"
  | "PRIVATE"
  | "API_ORIGIN"
  | "CUSTOMER_ORIGIN"
  | "SHOWROOM_ORIGIN"
  | "CANARY_LIVE_SLUG"
  | "CANARY_LIVE_MARKER"
  | "CANARY_WITHDRAWN_SLUG"
  | "CANARY_PASSWORD_SLUG"
>;

export async function canaryJob(
  env: CanaryEnv,
  deps: Pick<Deps, "now" | "uuid" | "fetch" | "notify">,
): Promise<Summary> {
  const get = async (url: string) => {
    const f = deps.fetch ?? ((u: string, i?: RequestInit) => fetch(u, i));
    const r = await f(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
    return { status: r.status, text: await r.text() };
  };
  const failed: string[] = [];
  const check = async (name: string, fn: () => Promise<boolean>) => {
    let ok = false;
    try {
      ok = await fn();
    } catch {
      ok = false;
    }
    if (!ok) failed.push(name);
  };
  const site = (slug: string) => `${env.CUSTOMER_ORIGIN}/${slug}/`;

  if (env.SHOWROOM_ORIGIN)
    await check("showroom", async () => (await get(`${env.SHOWROOM_ORIGIN}/`)).status === 200);
  await check("intake", async () => (await get(`${env.API_ORIGIN}/healthz`)).status === 200);
  if (env.CANARY_LIVE_SLUG) {
    await check("canary_live", async () => {
      const r = await get(site(env.CANARY_LIVE_SLUG as string));
      return (
        r.status === 200 && (!env.CANARY_LIVE_MARKER || r.text.includes(env.CANARY_LIVE_MARKER))
      );
    });
  }
  if (env.CANARY_WITHDRAWN_SLUG)
    await check(
      "canary_withdrawn",
      async () => (await get(site(env.CANARY_WITHDRAWN_SLUG as string))).status === 404,
    );
  if (env.CANARY_PASSWORD_SLUG) {
    await check("canary_gate", async () => {
      const r = await get(site(env.CANARY_PASSWORD_SLUG as string));
      return (
        (r.status === 200 || r.status === 401) &&
        !(env.CANARY_LIVE_MARKER && r.text.includes(env.CANARY_LIVE_MARKER))
      );
    });
  }
  await check(
    "database",
    async () => (await env.CORE_DB.prepare("SELECT 1 AS x").first<{ x: number }>())?.x === 1,
  );
  await check("private_bucket", async () => {
    const k = `canary/${deps.uuid()}`;
    await env.PRIVATE.put(k, "x");
    const back = await env.PRIVATE.get(k);
    await env.PRIVATE.delete(k);
    return !!back;
  });

  const prev = await env.CORE_DB.prepare(
    "SELECT summary s FROM job_runs WHERE job='canary' AND status='ok' ORDER BY started_at DESC LIMIT 1",
  ).first<{ s: string }>();
  let prevFailed = "";
  try {
    prevFailed = String((JSON.parse(prev?.s ?? "{}") as { failed?: string }).failed ?? "");
  } catch {
    prevFailed = "";
  }
  const nowFailed = failed.join(",");
  if (nowFailed && prevFailed) {
    const guestFacing = failed.some(
      (n) => n === "canary_live" || n === "canary_withdrawn" || n === "canary_gate",
    );
    await deps.notify?.(guestFacing ? "P1" : "P2", `Canary failed twice in a row: ${nowFailed}.`);
  }
  return { failed: nowFailed, checks: failed.length };
}
