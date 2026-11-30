import { hashPassword, signSession } from "@utsav/shared";
import { describe, expect, it } from "vitest";
import type { Deps, Env } from "../../apps/delivery/src/env";
import { handle } from "../../apps/delivery/src/handler";

const SLUG = "abcd1234efgh5678";
const NOW = new Date("2026-11-30T10:00:00Z");
const deps: Deps = { now: () => NOW, uuid: () => "req-1" };
const KEYS = "key-current,key-previous";

function bucket(objects: Record<string, string>) {
  const reads: string[] = [];
  return {
    reads,
    get: async (key: string) => {
      reads.push(key);
      const v = objects[key];
      if (v === undefined) return null;
      return { body: new Response(v).body as ReadableStream, text: async () => v, size: v.length };
    },
  };
}
function pointer(over: Record<string, unknown> = {}) {
  return {
    v: 1,
    siteAddressId: "addr-1",
    state: "live",
    snapshotId: "s1",
    templateRef: "birthday-a@1.0.0",
    lang: "en",
    expiresAt: "2026-12-31T18:29:59Z",
    access: { mode: "link", authVersion: 0 },
    files: {
      "index.html": { key: "snapshots/s1/index.html", ct: "text/html; charset=utf-8", bytes: 20 },
    },
    hosts: [],
    seq: 1,
    updatedAt: "2026-11-29T00:00:00Z",
    ...over,
  };
}
function mkEnv(objects: Record<string, string>, limit = true) {
  const b = bucket(objects);
  const env = {
    PUBLISHED: b,
    RL_UNLOCK: { limit: async () => ({ success: limit }) },
    COOKIE_KEYS: KEYS,
    API_ORIGIN: "https://api.example.com",
    CONTACT_TEXT: "[WHATSAPP NUMBER]",
  } as unknown as Env;
  return { env, b };
}
const site = (p: unknown, extra: Record<string, string> = {}) => ({
  [`sites/${SLUG}/pointer.json`]: JSON.stringify(p),
  "snapshots/s1/index.html": "<html>Aarav Birthday</html>",
  "snapshots/s1/secret.txt": "not in list",
  ...extra,
});
const get = (path: string, init: RequestInit = {}) =>
  new Request(`https://c.example.com${path}`, init);

describe("Delivery: normal serving", () => {
  it("serves the site with privacy headers and noindex by default", async () => {
    const { env } = mkEnv(site(pointer()));
    const r = await handle(get(`/${SLUG}/`), env, deps);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("Aarav Birthday");
    expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("private, no-cache");
    expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(r.headers.get("content-security-policy")).toContain(
      "connect-src https://api.example.com",
    );
  });
  it("sends 'index, follow' only for a LIVE LINK site with Google visibility on", async () => {
    const on = mkEnv(site(pointer({ googleVisible: true })));
    expect((await handle(get(`/${SLUG}/`), on.env, deps)).headers.get("x-robots-tag")).toBe(
      "index, follow",
    );
    const prev = mkEnv(site(pointer({ googleVisible: true, state: "preview" })));
    expect((await handle(get(`/${SLUG}/`), prev.env, deps)).headers.get("x-robots-tag")).toBe(
      "noindex, nofollow",
    );
  });
  it("redirects /<slug> to /<slug>/ the same way for every slug", async () => {
    const { env } = mkEnv({});
    const r = await handle(get(`/${SLUG}`), env, deps);
    expect(r.status).toBe(308);
    expect(r.headers.get("location")).toBe(`/${SLUG}/`);
  });
});

describe("Delivery: every failure is the SAME neutral page (D-16)", () => {
  async function body(objects: Record<string, string>, path = `/${SLUG}/`) {
    const { env } = mkEnv(objects);
    const r = await handle(get(path), env, deps);
    return { status: r.status, text: await r.text() };
  }
  it("unknown, withdrawn, revoked, ended, corrupt and malformed all look identical", async () => {
    const cases = await Promise.all([
      body({}),
      body(site(pointer({ state: "withdrawn" }))),
      body(site(pointer({ state: "revoked" }))),
      body(site(pointer({ expiresAt: "2026-11-30T09:59:59Z" }))), // ended even though the pointer says live
      body({ [`sites/${SLUG}/pointer.json`]: "{ not json" }),
      body(site(pointer({ files: "nope" }))),
      body({}, "/short/"),
      body({}, "/"),
      body({}, "/admin"),
    ]);
    for (const c of cases) {
      expect(c.status).toBe(404);
      expect(c.text).toBe(cases[0]?.text);
    }
  });
  it("a malformed slug never touches storage", async () => {
    const { env, b } = mkEnv({});
    await handle(get("/ABCD1234EFGH5678/"), env, deps);
    await handle(get("/abc/"), env, deps);
    expect(b.reads.length).toBe(0);
  });
  it("ending is enforced by the clock, with no write needed (R-43)", async () => {
    const { env } = mkEnv(site(pointer({ expiresAt: "2026-11-30T10:00:00Z" }))); // exactly now = ended
    expect((await handle(get(`/${SLUG}/`), env, deps)).status).toBe(404);
  });
});

describe("Delivery: file allow-list", () => {
  it("serves only files listed in the pointer", async () => {
    const { env } = mkEnv(site(pointer()));
    expect((await handle(get(`/${SLUG}/secret.txt`), env, deps)).status).toBe(404);
    expect((await handle(get(`/${SLUG}/../${SLUG}/secret.txt`), env, deps)).status).toBe(404);
    expect((await handle(get(`/${SLUG}/constructor`), env, deps)).status).toBe(404);
    expect((await handle(get(`/${SLUG}/__proto__`), env, deps)).status).toBe(404);
    expect((await handle(get(`/${SLUG}/toString`), env, deps)).status).toBe(404);
  });
  it("only GET, HEAD and POST are accepted", async () => {
    const { env } = mkEnv(site(pointer()));
    expect((await handle(get(`/${SLUG}/`, { method: "DELETE" }), env, deps)).status).toBe(404);
    expect((await handle(get(`/${SLUG}/index.html`, { method: "POST" }), env, deps)).status).toBe(
      404,
    );
  });
});

describe("Delivery: password sites", () => {
  async function protectedSite() {
    const pw = await hashPassword("rose-2027", 1000);
    return site(pointer({ access: { mode: "password", authVersion: 2, pw } }));
  }
  const form = (password: string) =>
    get(`/${SLUG}/unlock`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password }).toString(),
    });

  it("shows the gate (no names, no photos) without a cookie; files get 401", async () => {
    const { env } = mkEnv(await protectedSite());
    const r = await handle(get(`/${SLUG}/`), env, deps);
    const t = await r.text();
    expect(t).toContain('type="password"');
    expect(t).not.toContain("Aarav");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect((await handle(get(`/${SLUG}/index.html`), env, deps)).status).toBe(200); // index.html is a page request too -> gate
    const gated = await (await handle(get(`/${SLUG}/index.html`), env, deps)).text();
    expect(gated).not.toContain("Aarav");
  });
  it("wrong password: 401 and generic message, no cookie", async () => {
    const { env } = mkEnv(await protectedSite());
    const r = await handle(form("wrong"), env, deps);
    expect(r.status).toBe(401);
    expect(r.headers.get("set-cookie")).toBeNull();
  });
  it("right password: 303 with a safe cookie, and the cookie opens the site", async () => {
    const { env } = mkEnv(await protectedSite());
    const r = await handle(form("rose-2027"), env, deps);
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe(`/${SLUG}/`);
    const sc = r.headers.get("set-cookie") ?? "";
    for (const flag of ["HttpOnly", "Secure", "SameSite=Lax", `Path=/${SLUG}/`])
      expect(sc).toContain(flag);
    expect(sc).not.toMatch(/Domain=/i);
    const cookie = sc.split(";")[0] ?? "";
    const open = await handle(get(`/${SLUG}/`, { headers: { cookie } }), env, deps);
    expect(await open.text()).toContain("Aarav Birthday");
  });
  it("a cookie from before a password reset (older authVersion) stops working", async () => {
    const { env } = mkEnv(await protectedSite());
    const old = await signSession({ sid: "addr-1", av: 1, exp: 9999999999 }, ["key-current"]);
    const r = await handle(get(`/${SLUG}/`, { headers: { cookie: `dcs=${old}` } }), env, deps);
    expect(await r.text()).toContain('type="password"');
  });
  it("a cookie made for another site, an expired cookie, or a forged one is refused", async () => {
    const { env } = mkEnv(await protectedSite());
    const other = await signSession({ sid: "addr-OTHER", av: 2, exp: 9999999999 }, ["key-current"]);
    const expired = await signSession({ sid: "addr-1", av: 2, exp: 1000 }, ["key-current"]);
    const forged = await signSession({ sid: "addr-1", av: 2, exp: 9999999999 }, ["attacker-key"]);
    for (const c of [other, expired, forged]) {
      const r = await handle(get(`/${SLUG}/`, { headers: { cookie: `dcs=${c}` } }), env, deps);
      expect(await r.text()).not.toContain("Aarav");
    }
  });
  it("a cookie signed with the PREVIOUS key still works (key rotation)", async () => {
    const { env } = mkEnv(await protectedSite());
    const c = await signSession({ sid: "addr-1", av: 2, exp: 9999999999 }, ["key-previous"]);
    const r = await handle(get(`/${SLUG}/`, { headers: { cookie: `dcs=${c}` } }), env, deps);
    expect(await r.text()).toContain("Aarav Birthday");
  });
  it("too many tries: 429, and the password is not even checked", async () => {
    const { env } = mkEnv(await protectedSite(), false);
    const r = await handle(form("rose-2027"), env, deps);
    expect(r.status).toBe(429);
    expect(r.headers.get("set-cookie")).toBeNull();
  });
  it("unlock on a link-only site or unknown site is just the neutral page", async () => {
    const { env } = mkEnv(site(pointer()));
    expect((await handle(form("x"), env, deps)).status).toBe(404);
  });
});

describe("Delivery: template files, robots, sitemap", () => {
  it("serves template files with a one-year immutable cache", async () => {
    const { env } = mkEnv({ "_t/birthday-a/1.0.0/template.css": "body{}" });
    const r = await handle(get("/_t/birthday-a/1.0.0/template.css"), env, deps);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(r.headers.get("content-type")).toContain("text/css");
  });
  it("refuses traversal and odd shapes in /_t/", async () => {
    const { env } = mkEnv({ "_t/x": "secret", [`sites/${SLUG}/pointer.json`]: "p" });
    for (const p of [
      "/_t/../sites/x/pointer.json",
      "/_t/birthday-a/1.0.0/../../../x",
      "/_t/birthday-a/latest/a.css",
      "/_t/a/1.0.0/",
      "/_t/A/1.0.0/a.css",
      "/_t/a/1.0.0/%2e%2e/x",
    ]) {
      expect((await handle(get(p), env, deps)).status).toBe(404);
    }
  });
  it("robots allows crawling; sitemap is empty-but-valid when no file exists", async () => {
    const { env } = mkEnv({});
    expect(await (await handle(get("/robots.txt"), env, deps)).text()).toContain("Allow: /");
    const s = await handle(get("/sitemap.xml"), env, deps);
    expect(await s.text()).toContain("<urlset");
  });
});
