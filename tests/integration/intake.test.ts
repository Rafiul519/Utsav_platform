import { join } from "node:path";
import { sha256Hex } from "@utsav/shared";
import { describe, expect, it } from "vitest";
import type { Deps, Env } from "../../apps/intake/src/env";
import { corsHeaders, parseOrigins } from "../../apps/intake/src/middleware/cors";
import { approvalHandler } from "../../apps/intake/src/routes/approvals";
import { clientErrorsHandler, scrubMessage } from "../../apps/intake/src/routes/client-errors";
import { enquiryHandler } from "../../apps/intake/src/routes/enquiries";
import { makeD1 } from "../helpers/d1-sqlite";

const MIG = join(import.meta.dirname, "..", "..", "migrations", "intake");
let tick = 0;
function setup(opts: { turnstileOk?: boolean; limit?: boolean } = {}) {
  const { d1, raw } = makeD1(MIG);
  const limiter = { limit: async () => ({ success: opts.limit ?? true }) };
  const env = {
    INTAKE_DB: d1,
    RL_ENQUIRIES: limiter,
    RL_APPROVALS: limiter,
    RL_CLIENT_ERRORS: limiter,
    TURNSTILE_SECRET: "s",
    ALLOWED_ORIGINS: "https://www.example.com,https://c.example.com",
    SITE_ORIGIN: "https://www.example.com",
  } as unknown as Env;
  const deps: Deps = {
    fetch: (async () => Response.json({ success: opts.turnstileOk ?? true })) as typeof fetch,
    now: () => new Date("2026-11-30T10:00:00Z"),
    random: () => 0.01,
    uuid: () => `id-${++tick}`,
  };
  return { env, deps, raw };
}
const good = {
  name: "Meera",
  phone: "98765 43210",
  template: "birthday-a",
  consent: true,
  consentVersion: "v1",
  turnstileToken: "t",
  website: "",
};
const post = (body: unknown, ct = "application/json") =>
  new Request("https://api.example.com/x", {
    method: "POST",
    headers: { "content-type": ct },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("POST /v1/enquiries", () => {
  it("saves an enquiry and returns 201 with a reference", async () => {
    const { env, deps, raw } = setup();
    const r = await enquiryHandler(post(good), env, "rid", deps);
    expect(r.status).toBe(201);
    const j = (await r.json()) as { ok: boolean; ref: string };
    expect(j.ref).toBe("E-1001");
    const row = raw.prepare("select phone_e164, status from enquiries").get() as {
      phone_e164: string;
      status: string;
    };
    expect(row.phone_e164).toBe("+919876543210");
    expect(row.status).toBe("new");
  });
  it("same phone and template within 24h returns the first ref, no new row", async () => {
    const { env, deps, raw } = setup();
    const a = (await (await enquiryHandler(post(good), env, "r", deps)).json()) as { ref: string };
    const b = (await (await enquiryHandler(post(good), env, "r", deps)).json()) as { ref: string };
    expect(b.ref).toBe(a.ref);
    expect((raw.prepare("select count(*) n from enquiries").get() as { n: number }).n).toBe(1);
  });
  it("a different template gets a new, higher reference", async () => {
    const { env, deps } = setup();
    await enquiryHandler(post(good), env, "r", deps);
    const b = (await (
      await enquiryHandler(post({ ...good, template: "baby-a" }), env, "r", deps)
    ).json()) as { ref: string };
    expect(b.ref).toBe("E-1002");
  });
  it("400 for bad phone with a friendly message, nothing saved", async () => {
    const { env, deps, raw } = setup();
    const r = await enquiryHandler(post({ ...good, phone: "123" }), env, "rid", deps);
    expect(r.status).toBe(400);
    const j = (await r.json()) as { error: { code: string; message: string; requestId: string } };
    expect(j.error.code).toBe("validation_failed");
    expect(j.error.message).toContain("98765 43210");
    expect(j.error.requestId).toBe("rid");
    expect((raw.prepare("select count(*) n from enquiries").get() as { n: number }).n).toBe(0);
  });
  it("honeypot filled, no consent, unknown field: all refused", async () => {
    const { env, deps } = setup();
    for (const bad of [
      { ...good, website: "x" },
      { ...good, consent: false },
      { ...good, extra: 1 },
    ]) {
      expect((await enquiryHandler(post(bad), env, "r", deps)).status).toBe(400);
    }
  });
  it("403 when Turnstile fails", async () => {
    const { env, deps } = setup({ turnstileOk: false });
    const r = await enquiryHandler(post(good), env, "r", deps);
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("turnstile_failed");
  });
  it("429 when rate limited", async () => {
    const { env, deps } = setup({ limit: false });
    expect((await enquiryHandler(post(good), env, "r", deps)).status).toBe(429);
  });
  it("413-style: body over 32 KB is refused", async () => {
    const { env, deps } = setup();
    const r = await enquiryHandler(post({ ...good, message: "x".repeat(40_000) }), env, "r", deps);
    expect(r.status).toBe(400);
  });
  it("a plain browser form post gets 303 to the thanks page", async () => {
    const { env, deps } = setup();
    const body = new URLSearchParams({
      name: "Meera",
      phone: "9876543210",
      template: "birthday-a",
      consent: "on",
      consentVersion: "v1",
      "cf-turnstile-response": "t",
      website: "",
    }).toString();
    const r = await enquiryHandler(post(body, "application/x-www-form-urlencoded"), env, "r", deps);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("https://www.example.com/thanks/?ref=E-1001");
  });
});

describe("POST /v1/approvals", () => {
  async function withToken(
    env: Env,
    raw: ReturnType<typeof setup>["raw"],
    expires = "2026-12-05T00:00:00Z",
    revoked: string | null = null,
  ) {
    raw
      .prepare(
        "insert into approval_tokens (id, token_hash, order_id, snapshot_id, content_hash, expires_at, created_at, revoked_at) values (?,?,?,?,?,?,?,?)",
      )
      .run(
        "tk1",
        await sha256Hex("the-real-token-1234567890"),
        "o1",
        "s1",
        "h1",
        expires,
        "2026-11-29T00:00:00Z",
        revoked,
      );
    return env;
  }
  const req = (token: string, decision = "approve") => post({ token, decision });

  it("records an approval and repeats are 200", async () => {
    const { env, deps, raw } = setup();
    await withToken(env, raw);
    const a = await approvalHandler(req("the-real-token-1234567890"), env, "r", deps);
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual({ ok: true, state: "approved" });
    expect((await approvalHandler(req("the-real-token-1234567890"), env, "r", deps)).status).toBe(
      200,
    );
    expect((raw.prepare("select count(*) n from approvals").get() as { n: number }).n).toBe(1);
  });
  it("a different later decision is a 409", async () => {
    const { env, deps, raw } = setup();
    await withToken(env, raw);
    await approvalHandler(req("the-real-token-1234567890"), env, "r", deps);
    expect(
      (await approvalHandler(req("the-real-token-1234567890", "changes"), env, "r", deps)).status,
    ).toBe(409);
  });
  it("unknown and revoked tokens give the identical 404 body", async () => {
    const { env, deps, raw } = setup();
    await withToken(env, raw, undefined, "2026-11-29T01:00:00Z");
    const u = await approvalHandler(req("totally-unknown-token-000000"), env, "r", deps);
    const v = await approvalHandler(req("the-real-token-1234567890"), env, "r", deps);
    expect(u.status).toBe(404);
    expect(v.status).toBe(404);
    expect(await u.text()).toBe(await v.text());
  });
  it("expired token is 410", async () => {
    const { env, deps, raw } = setup();
    await withToken(env, raw, "2026-11-30T09:00:00Z");
    expect((await approvalHandler(req("the-real-token-1234567890"), env, "r", deps)).status).toBe(
      410,
    );
  });
});

describe("POST /v1/client-errors", () => {
  const send = (env: Env, deps: Deps, body: unknown) =>
    clientErrorsHandler(post(JSON.stringify(body), "text/plain"), env, "r", deps);
  it("always 204; stores a sampled report with personal data scrubbed", async () => {
    const { env, deps, raw } = setup();
    const r = await send(env, deps, {
      t: "birthday-a@1.0.0",
      m: "failed for aarav@mail.com call 98765 43210",
    });
    expect(r.status).toBe(204);
    const row = raw.prepare("select message from client_errors").get() as { message: string };
    expect(row.message).not.toContain("aarav");
    expect(row.message).not.toMatch(/9876/);
  });
  it("204 and nothing stored for garbage, unsampled and rate-limited requests", async () => {
    const a = setup();
    a.deps.random = () => 0.9;
    expect((await send(a.env, a.deps, { m: "x" })).status).toBe(204);
    expect((a.raw.prepare("select count(*) n from client_errors").get() as { n: number }).n).toBe(
      0,
    );
    const b = setup({ limit: false });
    expect((await send(b.env, b.deps, { m: "x" })).status).toBe(204);
    const c = setup();
    expect(
      (await clientErrorsHandler(post("not json", "text/plain"), c.env, "r", c.deps)).status,
    ).toBe(204);
  });
  it("showroom problem reports are stored without a query string", async () => {
    const { env, deps, raw } = setup();
    await send(env, deps, { area: "website", code: "404", path: "/old-page/", statusCode: 404 });
    await send(env, deps, { area: "website", code: "404", path: "/old?name=Meera" });
    expect((raw.prepare("select count(*) n from problem_reports").get() as { n: number }).n).toBe(
      1,
    );
  });
  it("scrubMessage removes urls", () =>
    expect(scrubMessage("see https://x.com/a?b=1")).toBe("see [url]"));
});

describe("CORS", () => {
  const allowed = parseOrigins("https://www.example.com, https://c.example.com/ ,*");
  it("exact allow-list, never wildcard", () => {
    expect(allowed).toEqual(["https://www.example.com", "https://c.example.com"]);
    expect(corsHeaders("https://www.example.com", allowed)["Access-Control-Allow-Origin"]).toBe(
      "https://www.example.com",
    );
    expect(corsHeaders("https://evil.com", allowed)["Access-Control-Allow-Origin"]).toBe(undefined);
    expect(corsHeaders(null, allowed)["Access-Control-Allow-Origin"]).toBe(undefined);
  });
});
