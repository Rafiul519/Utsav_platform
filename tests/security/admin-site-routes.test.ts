import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bytesToBase64Url } from "@utsav/shared";
import { describe, expect, it } from "vitest";
import type { Deps, Env, JwkWithKid } from "../../apps/admin/src/env";
import { handle } from "../../apps/admin/src/handler";
import { issueFormToken } from "../../apps/admin/src/middleware/csrf-and-origin";
import { createOrder } from "../../apps/admin/src/services/order.service";
import { makeD1 } from "../helpers/d1-sqlite";

const ROOT = join(import.meta.dirname, "..", "..");
const TEAM = "utsav.cloudflareaccess.com";
const AUD = "aud-123";
const ORIGIN = "https://admin.example.com";
const NOW = new Date("2026-11-30T10:00:00Z");
const enc = new TextEncoder();
const b64 = (o: unknown) => bytesToBase64Url(enc.encode(JSON.stringify(o)));

const rsa = (await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;
const otherRsa = (await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;
const pub: JwkWithKid = {
  ...((await crypto.subtle.exportKey("jwk", rsa.publicKey)) as unknown as JwkWithKid),
  kid: "k1",
};

async function jwt(
  claims: Record<string, unknown> = {},
  opts: { alg?: string; kid?: string; key?: CryptoKey; tamper?: boolean } = {},
) {
  const header = { alg: opts.alg ?? "RS256", kid: opts.kid ?? "k1", typ: "JWT" };
  const payload = {
    email: "op@x.com",
    iss: `https://${TEAM}`,
    aud: [AUD],
    exp: Math.floor(NOW.getTime() / 1000) + 600,
    ...claims,
  };
  const body = `${b64(header)}.${b64(payload)}`;
  let sig = "";
  if (opts.alg === "none") sig = "";
  else if (opts.alg === "HS256") {
    const k = await crypto.subtle.importKey(
      "raw",
      enc.encode(JSON.stringify(pub)),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    sig = bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(body))));
  } else {
    sig = bytesToBase64Url(
      new Uint8Array(
        await crypto.subtle.sign("RSASSA-PKCS1-v1_5", opts.key ?? rsa.privateKey, enc.encode(body)),
      ),
    );
  }
  let token = `${body}.${sig}`;
  if (opts.tamper) token = `${b64(header)}.${b64({ ...payload, email: "ow@x.com" })}.${sig}`;
  return token;
}

function setup() {
  const core = makeD1(join(ROOT, "migrations", "core"));
  const intake = makeD1(join(ROOT, "migrations", "intake"));
  core.raw.exec(`INSERT INTO staff_users (id,email,name,role,status,created_at) VALUES
    ('s-op','op@x.com','Op','operator','active','t'),('s-vw','vw@x.com','Vw','viewer','active','t'),
    ('s-ow','ow@x.com','Ow','owner','active','t'),('s-off','off@x.com','Off','owner','disabled','t');`);
  const env = {
    CORE_DB: core.d1,
    INTAKE_DB: intake.d1,
    ADMIN_ORIGIN: ORIGIN,
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    FORM_TOKEN_KEY: "form-key",
  } as unknown as Env;
  const deps: Deps = { now: () => NOW, uuid: () => crypto.randomUUID(), jwks: async () => [pub] };
  return { env, deps, core: core.raw };
}

async function call(
  path: string,
  email: string,
  staffId: string,
  fields: Record<string, string>,
  ctx = setup(),
) {
  const form = new URLSearchParams({
    form_token: await issueFormToken(ctx.env.FORM_TOKEN_KEY, staffId, NOW),
    idempotency_key: crypto.randomUUID(),
    ...fields,
  });
  const res = await handle(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": await jwt({ email }),
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: ORIGIN,
      },
      body: form,
    }),
    ctx.env,
    ctx.deps,
    "r",
  );
  return { res, core: ctx.core };
}

async function approvedUnpaid() {
  const ctx = setup();
  ctx.core.exec(
    "INSERT INTO templates (id,slug,name,category,status) VALUES ('t1','ref-test','Ref','birthday','active')",
  );
  ctx.core
    .prepare(
      "INSERT INTO template_versions (id,template_id,version,manifest,content_hash,status,released_at) VALUES ('tv1','t1','1.0.0',?,'h','released','t')",
    )
    .run(readFileSync(join(ROOT, "templates", "ref-test", "manifest.json"), "utf8"));
  const r = await createOrder(
    ctx.env,
    { id: "s-op", email: "op@x.com", name: "Op", role: "operator" },
    {
      name: "Asha",
      phone: "9876543210",
      templateSlug: "ref-test",
      lang: "en",
      lifetimeDays: 90,
      priceAmountInr: 499,
      source: "phone",
      consentChannel: "phone_note",
      consentNote: "haan",
      idempotencyKey: crypto.randomUUID(),
    },
    "r",
    ctx.deps,
  );
  if (!r.ok) throw new Error(r.message);
  ctx.core.exec("UPDATE orders SET status='approved'");
  return { ctx, id: r.value.orderId };
}

describe("Part B2 routes: who may do what", () => {
  it("viewer cannot publish, withdraw, renew, reset password or change Google (403)", async () => {
    const { ctx, id } = await approvedUnpaid();
    for (const p of [
      "publish",
      "withdraw",
      "renew",
      "revoke-link",
      "reset-password",
      "google-visibility",
      "payment",
      "reactivate",
    ]) {
      const { res } = await call(`/orders/${id}/${p}`, "vw@x.com", "s-vw", {}, ctx);
      expect(res.status, p).toBe(403);
    }
  });
  it("operator cannot reactivate or change Google visibility (Owner only)", async () => {
    const { ctx, id } = await approvedUnpaid();
    for (const p of ["reactivate", "google-visibility"])
      expect(
        (await call(`/orders/${id}/${p}`, "op@x.com", "s-op", { note: "x" }, ctx)).res.status,
        p,
      ).toBe(403);
  });
  it("operator publishing an UNPAID order with a reason gets 403 and nothing changes", async () => {
    const { ctx, id } = await approvedUnpaid();
    const v = (ctx.core.prepare("SELECT version v FROM orders").get() as { v: number }).v;
    const { res } = await call(
      `/orders/${id}/publish`,
      "op@x.com",
      "s-op",
      { version: String(v), unpaid_reason: "customer kal paise dega pakka" },
      ctx,
    );
    expect(res.status).toBe(403);
    expect((ctx.core.prepare("SELECT status s FROM orders").get() as { s: string }).s).toBe(
      "approved",
    );
    expect((ctx.core.prepare("SELECT COUNT(*) n FROM sites").get() as { n: number }).n).toBe(0);
  });
  it("operator can change payment status; the order page then shows the new value and a Publish form", async () => {
    const { ctx, id } = await approvedUnpaid();
    const v = (ctx.core.prepare("SELECT version v FROM orders").get() as { v: number }).v;
    const { res } = await call(
      `/orders/${id}/payment`,
      "op@x.com",
      "s-op",
      { version: String(v), payment: "paid" },
      ctx,
    );
    expect(res.status).toBe(303);
    const page = await handle(
      new Request(`${ORIGIN}/orders/${id}`, {
        headers: { "Cf-Access-Jwt-Assertion": await jwt({ email: "op@x.com" }) },
      }),
      ctx.env,
      ctx.deps,
      "r",
    );
    const html = await page.text();
    expect(html.includes(`action="/orders/${id}/publish"`)).toBe(true);
    expect(html.includes('Payment: <span class="badge">paid</span>')).toBe(true);
    expect(/style=|<script(?![^>]*\ssrc=)/i.test(html)).toBe(false);
  });
});

describe("Part C routes: erase and health", () => {
  it("operator and viewer cannot erase (403)", async () => {
    const { ctx, id } = await approvedUnpaid();
    ctx.core.exec("UPDATE orders SET status='cancelled'");
    expect(
      (await call(`/orders/${id}/erase`, "op@x.com", "s-op", { confirm: "x" }, ctx)).res.status,
    ).toBe(403);
    expect(
      (await call(`/orders/${id}/erase`, "vw@x.com", "s-vw", { confirm: "x" }, ctx)).res.status,
    ).toBe(403);
    expect((ctx.core.prepare("SELECT status s FROM orders").get() as { s: string }).s).toBe(
      "cancelled",
    );
  });
  it("owner with a wrong confirmation erases nothing; with the right code the order is erased", async () => {
    const { ctx, id } = await approvedUnpaid();
    ctx.core.exec("UPDATE orders SET status='cancelled'");
    const bad = await call(`/orders/${id}/erase`, "ow@x.com", "s-ow", { confirm: "DC-0000" }, ctx);
    expect(bad.res.status).toBe(303);
    expect(bad.res.headers.get("location")?.includes("m=err")).toBe(true);
    expect((ctx.core.prepare("SELECT status s FROM orders").get() as { s: string }).s).toBe(
      "cancelled",
    );
    const ref = (ctx.core.prepare("SELECT ref_code r FROM orders").get() as { r: string }).r;
    const ok = await call(
      `/orders/${id}/erase`,
      "ow@x.com",
      "s-ow",
      { confirm: ref.toLowerCase() },
      ctx,
    );
    expect(ok.res.status).toBe(303);
    expect(ok.res.headers.get("location")?.includes("m=saved")).toBe(true);
    expect((ctx.core.prepare("SELECT status s FROM orders").get() as { s: string }).s).toBe(
      "erased",
    );
  });
  it("the erase form shows only to the Owner and only for withdrawn, expired or cancelled orders", async () => {
    const { ctx, id } = await approvedUnpaid();
    const view = async (email: string) =>
      await (
        await handle(
          new Request(`${ORIGIN}/orders/${id}`, {
            headers: { "Cf-Access-Jwt-Assertion": await jwt({ email }) },
          }),
          ctx.env,
          ctx.deps,
          "r",
        )
      ).text();
    expect((await view("ow@x.com")).includes(`/orders/${id}/erase`)).toBe(false);
    ctx.core.exec("UPDATE orders SET status='cancelled'");
    expect((await view("ow@x.com")).includes(`/orders/${id}/erase`)).toBe(true);
    expect((await view("op@x.com")).includes(`/orders/${id}/erase`)).toBe(false);
  });
  it("health page: viewer can open it; shows last job runs and says honestly when backup is not set up", async () => {
    const ctx = setup();
    ctx.core.exec(
      "INSERT INTO job_runs (id, job, started_at, finished_at, status, summary) VALUES ('j1','reconcile','2026-11-30T09:00:00Z','2026-11-30T09:00:05Z','failed','{\"error\":\"TypeError\"}')",
    );
    const res = await handle(
      new Request(`${ORIGIN}/health`, {
        headers: { "Cf-Access-Jwt-Assertion": await jwt({ email: "vw@x.com" }) },
      }),
      ctx.env,
      ctx.deps,
      "r",
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html.includes("reconcile")).toBe(true);
    expect(html.includes("Backup set NAHI hai")).toBe(true);
    expect(/style=|<script(?![^>]*\ssrc=)/i.test(html)).toBe(false);
  });
});
