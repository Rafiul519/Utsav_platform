import { logLine } from "@utsav/shared";
import { Hono } from "hono";
import { cloudflareImages, defaultDeps, type Env } from "./env";
import { handle } from "./handler";
import { healthPing, telegramNotifier } from "./jobs/notify";
import { runScheduled } from "./jobs/schedule";
import { withStorage } from "./lib/storage";

type AppEnv = { Bindings: Env };
export const app = new Hono<AppEnv>();

app.all("*", async (c) => {
  const requestId = crypto.randomUUID();
  const started = Date.now();
  // Photo uploads need the Cloudflare Images binding (IMAGES in wrangler). Without it uploads say "not set up".
  const deps = { ...defaultDeps, image: cloudflareImages(c.env.IMAGES) };
  const res = await handle(c.req.raw, withStorage(c.env), deps, requestId);
  logLine("info", "request", {
    requestId,
    method: c.req.method,
    route: new URL(c.req.url).pathname,
    status: res.status,
    ms: Date.now() - started,
  });
  return res;
});

app.onError((err, c) => {
  logLine("error", "unhandled", { kind: err.name, reason: err.message.slice(0, 80) });
  return new Response("Something went wrong", { status: 500 });
});

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const requestId = crypto.randomUUID();
    const deps = {
      ...defaultDeps,
      notify: telegramNotifier(env),
      ping: healthPing(env),
      fetch: (u: string, i?: RequestInit) => fetch(u, i),
    };
    ctx.waitUntil(
      runScheduled(event.cron, withStorage(env), deps, requestId).then((ran) =>
        logLine("info", "scheduled", { cron: event.cron, jobs: ran.join(",") }),
      ),
    );
  },
};
