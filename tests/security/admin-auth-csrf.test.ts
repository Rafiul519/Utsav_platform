import { join } from "node:path";
import { bytesToBase64Url } from "@utsav/shared";
import { describe, expect, it } from "vitest";
import type { Deps, Env, JwkWithKid } from "../../apps/admin/src/env";
import { handle } from "../../apps/admin/src/handler";
import { issueFormToken } from "../../apps/admin/src/middleware/csrf-and-origin";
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

const get = async (path: string, token: string | null, env: Env, deps: Deps) =>
  handle(
    new Request(`${ORIGIN}${path}`, { headers: token ? { "Cf-Access-Jwt-Assertion": token } : {} }),
    env,
    deps,
    "r",
  );

describe("Access token checks (every one must be refused with 401)", () => {
  it("accepts a good token", async () => {
    const { env, deps } = setup();
    expect((await get("/", await jwt(), env, deps)).status).toBe(200);
  });
  const bad: Array<[string, () => Promise<string | null>]> = [
    ["no token", async () => null],
    ["garbage", async () => "abc.def.ghi"],
    ["alg none", () => jwt({}, { alg: "none" })],
    ["HS256 key confusion", () => jwt({}, { alg: "HS256" })],
    ["signed by another key", () => jwt({}, { key: otherRsa.privateKey })],
    ["unknown kid", () => jwt({}, { kid: "zzz" })],
    ["tampered payload", () => jwt({}, { tamper: true })],
    ["wrong audience", () => jwt({ aud: ["other"] })],
    ["wrong issuer", () => jwt({ iss: "https://evil.example.com" })],
    ["expired", () => jwt({ exp: Math.floor(NOW.getTime() / 1000) - 5 })],
    ["not yet valid", () => jwt({ nbf: Math.floor(NOW.getTime() / 1000) + 600 })],
    ["no email", () => jwt({ email: undefined })],
  ];
  for (const [name, mk] of bad) {
    it(`refuses: ${name}`, async () => {
      const { env, deps } = setup();
      expect((await get("/", await mk(), env, deps)).status).toBe(401);
    });
  }
});

describe("staff allow-list and roles", () => {
  it("valid Access login but not in staff table = 403", async () => {
    const { env, deps } = setup();
    expect((await get("/", await jwt({ email: "stranger@x.com" }), env, deps)).status).toBe(403);
  });
  it("disabled staff = 403", async () => {
    const { env, deps } = setup();
    expect((await get("/", await jwt({ email: "off@x.com" }), env, deps)).status).toBe(403);
  });
  it("email case does not matter", async () => {
    const { env, deps } = setup();
    expect((await get("/", await jwt({ email: "OP@X.COM" }), env, deps)).status).toBe(200);
  });
  it("viewer cannot open the new-order form (403) but can see orders (200)", async () => {
    const { env, deps } = setup();
    const t = await jwt({ email: "vw@x.com" });
    expect((await get("/orders/new", t, env, deps)).status).toBe(403);
    expect((await get("/orders", t, env, deps)).status).toBe(200);
  });
  it("unknown path = 404 page, other methods = 405", async () => {
    const { env, deps } = setup();
    const t = await jwt();
    expect((await get("/nothing", t, env, deps)).status).toBe(404);
    expect(
      (
        await handle(
          new Request(`${ORIGIN}/`, {
            method: "DELETE",
            headers: { "Cf-Access-Jwt-Assertion": t },
          }),
          env,
          deps,
          "r",
        )
      ).status,
    ).toBe(405);
  });
});

describe("POST protection", () => {
  async function post(
    over: {
      origin?: string | null;
      site?: string;
      token?: string;
      idem?: string | null;
      staffId?: string;
      email?: string;
      body?: Record<string, string>;
    } = {},
  ) {
    const { env, deps, core } = setup();
    const form = new URLSearchParams({
      name: "Asha",
      phone: "9876543210",
      template: "none",
      source: "phone",
      days: "90",
      consent_note: "phone par haan",
      form_token:
        over.token ?? (await issueFormToken(env.FORM_TOKEN_KEY, over.staffId ?? "s-op", NOW)),
      ...(over.idem === null ? {} : { idempotency_key: over.idem ?? crypto.randomUUID() }),
      ...(over.body ?? {}),
    });
    const headers: Record<string, string> = {
      "Cf-Access-Jwt-Assertion": await jwt({ email: over.email ?? "op@x.com" }),
      "Content-Type": "application/x-www-form-urlencoded",
    };
    if (over.origin !== null) headers.Origin = over.origin ?? ORIGIN;
    if (over.site) headers["Sec-Fetch-Site"] = over.site;
    const res = await handle(
      new Request(`${ORIGIN}/orders/new`, { method: "POST", headers, body: form }),
      env,
      deps,
      "r",
    );
    return { res, core };
  }

  it("a good POST passes the guards (and fails later only because the template does not exist: 303)", async () => {
    const { res } = await post();
    expect(res.status).toBe(303);
  });
  it("cross-origin Origin = 403", async () =>
    expect((await post({ origin: "https://evil.example.com" })).res.status).toBe(403));
  it("Sec-Fetch-Site cross-site = 403", async () =>
    expect((await post({ site: "cross-site" })).res.status).toBe(403));
  it("no Origin and no Sec-Fetch-Site = 403", async () =>
    expect((await post({ origin: null })).res.status).toBe(403));
  it("bad form token = 403", async () =>
    expect((await post({ token: "1.abc" })).res.status).toBe(403));
  it("form token of ANOTHER staff member = 403", async () =>
    expect((await post({ staffId: "s-ow" })).res.status).toBe(403));
  it("expired form token = 403", async () => {
    const { env } = setup();
    const old = await issueFormToken(env.FORM_TOKEN_KEY, "s-op", new Date("2026-11-29T00:00:00Z"));
    expect((await post({ token: old })).res.status).toBe(403);
  });
  it("missing or malformed idempotency key = 400", async () => {
    expect((await post({ idem: null })).res.status).toBe(400);
    expect((await post({ idem: "not-a-uuid" })).res.status).toBe(400);
  });
  it("viewer POST = 403 even with a valid token", async () => {
    const { env } = setup();
    const t = await issueFormToken(env.FORM_TOKEN_KEY, "s-vw", NOW);
    expect((await post({ email: "vw@x.com", staffId: "s-vw", token: t })).res.status).toBe(403);
  });
  it("a refused POST changes nothing in the database", async () => {
    const { res, core } = await post({ origin: "https://evil.example.com" });
    expect(res.status).toBe(403);
    expect((core.prepare("SELECT COUNT(*) n FROM orders").get() as { n: number }).n).toBe(0);
    expect((core.prepare("SELECT COUNT(*) n FROM customers").get() as { n: number }).n).toBe(0);
  });
});

describe("response headers", () => {
  it("every page has strict CSP, no-store and noindex", async () => {
    const { env, deps } = setup();
    const r = await get("/", await jwt(), env, deps);
    expect(r.headers.get("Content-Security-Policy")).toContain("style-src 'self'");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(r.headers.get("X-Frame-Options")).toBe("DENY");
  });
  it("pages contain no inline style or script", async () => {
    const { env, deps } = setup();
    const t = await jwt();
    for (const path of ["/", "/inbox", "/orders", "/orders/new"]) {
      const h = await (await get(path, t, env, deps)).text();
      // No inline style or script. A <script src="/static/admin.js"> (our own file, allowed by the CSP) is fine.
      expect(/ style=|<style|<script(?![^>]*\ssrc=)/i.test(h)).toBe(false);
    }
  });
});
