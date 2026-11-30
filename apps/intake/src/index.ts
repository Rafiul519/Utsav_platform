import { logLine } from "@utsav/shared";
import { Hono } from "hono";
import { defaultDeps, type Env } from "./env";
import { errorResponse } from "./lib/http";
import { corsHeaders, parseOrigins } from "./middleware/cors";
import { approvalHandler } from "./routes/approvals";
import { clientErrorsHandler } from "./routes/client-errors";
import { enquiryHandler } from "./routes/enquiries";
import { healthHandler } from "./routes/health";

type AppEnv = { Bindings: Env; Variables: { requestId: string } };

export const app = new Hono<AppEnv>();

// 1. Request id on every request (returned as X-Request-Id and written to the log).
app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set("requestId", requestId);
  const started = Date.now();
  await next();
  c.res.headers.set("X-Request-Id", requestId);
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  // One line per request: id, route, status, time. No names, numbers or tokens.
  logLine("info", "request", {
    requestId,
    method: c.req.method,
    route: new URL(c.req.url).pathname,
    status: c.res.status,
    ms: Date.now() - started,
  });
});

// 2. CORS: only the exact origins in ALLOWED_ORIGINS (www and c). Preflight answered here.
app.use("/v1/*", async (c, next) => {
  const headers = corsHeaders(c.req.header("Origin"), parseOrigins(c.env.ALLOWED_ORIGINS));
  if (c.req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  await next();
  for (const [k, v] of Object.entries(headers)) c.res.headers.set(k, v);
});

app.post("/v1/enquiries", (c) => enquiryHandler(c.req.raw, c.env, c.get("requestId"), defaultDeps));
app.post("/v1/approvals", (c) =>
  approvalHandler(c.req.raw, c.env, c.get("requestId"), defaultDeps),
);
app.post("/v1/client-errors", (c) =>
  clientErrorsHandler(c.req.raw, c.env, c.get("requestId"), defaultDeps),
);
app.get("/healthz", (c) => healthHandler(c.get("requestId")));

app.notFound((c) => errorResponse("not_found", "Not found.", c.get("requestId")));
app.onError((err, c) => {
  logLine("error", "unhandled", { requestId: c.get("requestId"), kind: err.name });
  return errorResponse("internal", "Something went wrong on our side.", c.get("requestId"));
});

export default app;
