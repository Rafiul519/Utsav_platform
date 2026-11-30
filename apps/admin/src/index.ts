import { Hono } from "hono";
import { logLine } from "@utsav/shared";
import { type Env, defaultDeps } from "./env";
import { handle } from "./handler";

type AppEnv = { Bindings: Env };
export const app = new Hono<AppEnv>();

app.all("*", async (c) => {
  const requestId = crypto.randomUUID();
  const started = Date.now();
  const res = await handle(c.req.raw, c.env, defaultDeps, requestId);
  logLine("info", "request", { requestId, method: c.req.method, route: new URL(c.req.url).pathname, status: res.status, ms: Date.now() - started });
  return res;
});

app.onError((err, c) => {
  logLine("error", "unhandled", { kind: err.name });
  return new Response("Something went wrong", { status: 500 });
});

export default {
  fetch: app.fetch,
  // Part C adds the real jobs (expiry, reconciler, backup, canary). Nothing runs yet.
  async scheduled(_event: ScheduledController, _env: Env, _ctx: ExecutionContext): Promise<void> {
    logLine("info", "scheduled", { note: "no jobs yet" });
  },
};
