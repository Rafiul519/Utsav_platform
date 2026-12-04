import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { templateKey } from "../../apps/delivery/src/routes/assets";
import { backupJob } from "../../apps/admin/src/jobs/backup";
import { listRegistry } from "../../apps/admin/src/lib/registry";
import { syncTemplates } from "../../apps/admin/src/services/catalog.service";
import { bootstrapOwnerSql } from "../../scripts/lib/bootstrap-owner";
import { passes, percentile, runLoad } from "../../scripts/lib/load-test";
import { buildRegistrySource, contentHash, readEntries } from "../../scripts/lib/registry-build";
import { ndjsonToSql, restoreLatest } from "../../scripts/lib/restore";
import { buildSeedSql } from "../../scripts/lib/seed-sql";
import { planUploads } from "../../scripts/lib/template-assets";
import { get, makeApp, post, WHO } from "../helpers/admin-http";
import { makeD1 } from "../helpers/d1-sqlite";
import { approved, b2Env, count, fakeB2, key, ROOT, setup } from "../helpers/site-fixture";

const fails = async (p: Promise<unknown>) => {
  try {
    await p;
    return false;
  } catch {
    return true;
  }
};
const throws = (fn: () => unknown) => {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
};
const migrations = (d: "core" | "intake") => join(ROOT, "migrations", d);
const fixtureData = JSON.parse(
  readFileSync(join(ROOT, "templates", "ref-test", "fixtures", "en.json"), "utf8"),
) as Record<string, unknown>;

describe("Template registry (generated)", () => {
  it("registry.generated.ts is up to date with the templates/ folders (run `npm run registry` if this fails)", () => {
    const committed = readFileSync(
      join(ROOT, "apps", "admin", "src", "lib", "registry.generated.ts"),
      "utf8",
    );
    expect(committed === buildRegistrySource(ROOT)).toBe(true);
  });

  it("every folder is in the registry with a 64-character fingerprint", () => {
    const e = readEntries(ROOT);
    expect(e.map((x) => x.slug).includes("ref-test")).toBe(true);
    for (const x of e) expect(/^[0-9a-f]{64}$/.test(x.contentHash)).toBe(true);
    expect(listRegistry().length).toBe(e.length);
  });

  it("the fingerprint changes when a template file changes, and not otherwise", () => {
    const dir = mkdtempSync(join(tmpdir(), "reg-"));
    cpSync(join(ROOT, "templates"), join(dir, "templates"), { recursive: true });
    const before = contentHash(dir, "ref-test");
    expect(before).toBe(contentHash(ROOT, "ref-test"));
    writeFileSync(join(dir, "templates", "ref-test", "fixtures", "en.json"), "{}"); // not part of it
    expect(contentHash(dir, "ref-test")).toBe(before);
    writeFileSync(join(dir, "templates", "ref-test", "template.css"), "body{}");
    expect(contentHash(dir, "ref-test") === before).toBe(false);
  });

  it("refuses a template whose manifest slug or version is wrong", () => {
    const dir = mkdtempSync(join(tmpdir(), "reg-"));
    cpSync(join(ROOT, "templates"), join(dir, "templates"), { recursive: true });
    const mp = join(dir, "templates", "ref-test", "manifest.json");
    const m = JSON.parse(readFileSync(mp, "utf8")) as Record<string, unknown>;
    writeFileSync(mp, JSON.stringify({ ...m, slug: "other" }));
    expect(throws(() => readEntries(dir))).toBe(true);
    writeFileSync(mp, JSON.stringify({ ...m, version: "v1" }));
    expect(throws(() => readEntries(dir))).toBe(true);
  });
});

describe("Template sync", () => {
  // How many templates the registry holds (it grows as real templates are added).
  const N = listRegistry().length;
  const fresh = () => {
    const s = setup();
    s.core.exec("DELETE FROM template_versions; DELETE FROM templates;");
    return s;
  };
  it("adds a new template as RETIRED with its released version, and repeating it adds nothing", async () => {
    const s = fresh();
    const r1 = await syncTemplates(s.env, s.op, listRegistry(), "r", s.deps);
    expect(r1.ok && r1.value.added).toBe(N);
    expect(
      (s.core.prepare("SELECT status FROM templates WHERE slug='ref-test'").get() as { status: string }).status,
    ).toBe("retired");
    expect(count(s.core, "SELECT COUNT(*) n FROM template_versions WHERE status='released'")).toBe(N);
    const r2 = await syncTemplates(s.env, s.op, listRegistry(), "r", s.deps);
    expect(r2.ok && r2.value.added).toBe(0);
    expect(r2.ok && r2.value.unchanged).toBe(N);
    expect(count(s.core, "SELECT COUNT(*) n FROM template_versions")).toBe(N);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='template.sync'")).toBe(2);
  });

  it("never changes a version that already exists; reports it as changed", async () => {
    const s = fresh();
    await syncTemplates(s.env, s.op, listRegistry(), "r", s.deps);
    s.core.exec("UPDATE template_versions SET content_hash='old-hash'");
    const r = await syncTemplates(s.env, s.op, listRegistry(), "r", s.deps);
    expect(r.ok && r.value.changed).toBe(N);
    expect(r.ok && r.value.added).toBe(0);
    expect(
      (s.core.prepare("SELECT content_hash h FROM template_versions").get() as { h: string }).h,
    ).toBe("old-hash");
  });

  it("a new version of a known template is added next to the old one", async () => {
    const s = fresh();
    await syncTemplates(s.env, s.op, listRegistry(), "r", s.deps);
    const e = listRegistry()[0];
    if (!e) throw new Error("no template");
    const r = await syncTemplates(s.env, s.op, [{ ...e, version: "9.9.9", contentHash: "new" }], "r", s.deps);
    expect(r.ok && r.value.added).toBe(1);
    expect(count(s.core, "SELECT COUNT(*) n FROM template_versions")).toBe(N + 1);
    expect(count(s.core, "SELECT COUNT(*) n FROM templates")).toBe(N);
  });

  it("through the page: operator may sync, viewer may not, the template then shows up", async () => {
    const a = makeApp();
    expect((await post(a, "/templates/sync", WHO.viewer)).status).toBe(403);
    const r = await post(a, "/templates/sync", WHO.operator);
    expect(r.status).toBe(303);
    expect((r.headers.get("Location") ?? "").includes("m=info")).toBe(true);
    const t = (await get(a, "/templates", WHO.viewer)).text;
    expect(t.includes("ref-test")).toBe(true);
    expect(t.includes("Sync karo")).toBe(false); // viewer does not see the button
    expect((await get(a, "/templates", WHO.operator)).text.includes("Sync karo")).toBe(true);
  });
});

describe("seed-local data", () => {
  const sql = () =>
    buildSeedSql({
      templates: listRegistry().map((e) => ({ ...e })),
      fixtureData,
      ownerEmail: "Me@Example.com",
      now: new Date("2026-12-01T00:00:00Z"),
    });
  it("loads into a freshly migrated database, twice, without a constraint error", () => {
    const d = makeD1(migrations("core"));
    d.raw.exec(sql());
    d.raw.exec(sql());
    expect(count(d.raw, "SELECT COUNT(*) n FROM customers")).toBe(5);
    expect(count(d.raw, "SELECT COUNT(*) n FROM orders")).toBe(5);
    expect(count(d.raw, "SELECT COUNT(*) n FROM staff_users WHERE email='me@example.com' AND role='owner'")).toBe(1);
    expect(count(d.raw, "SELECT COUNT(*) n FROM blog_posts WHERE status='published'")).toBe(1);
    expect(count(d.raw, "SELECT COUNT(*) n FROM offers WHERE active=1")).toBe(1);
  });
  it("the admin pages open on the seeded data and the next new order does not collide", async () => {
    const a = makeApp();
    a.core.exec(sql());
    const list = await get(a, "/orders", WHO.owner);
    expect(list.res.status).toBe(200);
    expect(list.text.includes("DC-1041")).toBe(true);
    expect((await get(a, "/orders/seed-o3", WHO.owner)).res.status).toBe(200);
    expect((await get(a, "/customers", WHO.owner)).res.status).toBe(200);
    expect((await get(a, "/blog", WHO.owner)).res.status).toBe(200);
    expect(count(a.core, "SELECT value n FROM counters WHERE name='order'")).toBe(1045);
  });
  it("uses only invented data (reserved .invalid addresses, +9199990000xx phones)", () => {
    const s = sql();
    expect(/\+91999900000\d/.test(s)).toBe(true);
    expect(s.includes("@example.invalid")).toBe(true);
  });
});

describe("bootstrap-owner", () => {
  it("makes the first owner once; a second run does nothing", () => {
    const d = makeD1(migrations("core"));
    d.raw.exec(bootstrapOwnerSql(" Boss@Example.com ", "The Boss", new Date("2026-12-01T00:00:00Z")));
    d.raw.exec(bootstrapOwnerSql("other@example.com", "Other", new Date("2026-12-01T00:00:00Z")));
    expect(count(d.raw, "SELECT COUNT(*) n FROM staff_users")).toBe(1);
    expect(count(d.raw, "SELECT COUNT(*) n FROM staff_users WHERE email='boss@example.com' AND role='owner' AND status='active'")).toBe(1);
  });
  it("refuses a bad email or name, and a name cannot break out of the SQL", () => {
    const now = new Date();
    expect(throws(() => bootstrapOwnerSql("nope", "X", now))).toBe(true);
    expect(throws(() => bootstrapOwnerSql("a@b.com", "", now))).toBe(true);
    const d = makeD1(migrations("core"));
    d.raw.exec(bootstrapOwnerSql("a@b.com", "x'); DROP TABLE staff_users;--", now));
    expect(count(d.raw, "SELECT COUNT(*) n FROM staff_users")).toBe(1);
  });
});

describe("load test helper", () => {
  it("percentiles", () => {
    const s = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(s, 50)).toBe(50);
    expect(percentile(s, 95)).toBe(95);
    expect(percentile(s, 99)).toBe(99);
    expect(percentile([], 95)).toBe(0);
  });
  it("sends exactly `total` requests, never more than `concurrency` at once, and judges p95 and failures", async () => {
    let inflight = 0;
    let peak = 0;
    let calls = 0;
    const f = async () => {
      calls++;
      inflight++;
      peak = Math.max(peak, inflight);
      await new Promise((r) => setTimeout(r, 2));
      inflight--;
      return new Response("ok", { status: 200 });
    };
    const r = await runLoad({ url: "https://x/", total: 50, concurrency: 10, fetchFn: f });
    expect(calls).toBe(50);
    expect(peak <= 10).toBe(true);
    expect(r.ok).toBe(50);
    expect(passes(r, 10_000)).toBe(true);
    expect(passes(r, 0)).toBe(false);
    const bad = await runLoad({
      url: "https://x/",
      total: 5,
      concurrency: 5,
      fetchFn: async () => new Response("", { status: 503 }),
    });
    expect(bad.failed).toBe(5);
    expect(passes(bad)).toBe(false);
    const boom = await runLoad({
      url: "https://x/",
      total: 3,
      concurrency: 3,
      fetchFn: async () => {
        throw new Error("net");
      },
    });
    expect(boom.statuses.error).toBe(3);
  });
});

describe("template asset upload plan", () => {
  it("lists css and js (and assets), with keys Delivery will accept, and never render code or manifests", () => {
    const { items } = planUploads(ROOT, () => "1.0.0");
    const keys = items.map((i) => i.key);
    expect(keys.includes("_t/ref-test/1.0.0/template.css")).toBe(true);
    expect(keys.includes("_t/ref-test/1.0.0/template.js")).toBe(true);
    for (const k of keys) {
      expect(templateKey(`/${k}`)).toBe(k);
      expect(/render|manifest|fixtures|pricing/.test(k)).toBe(false);
    }
    expect(items.find((i) => i.key.endsWith(".css"))?.contentType).toBe("text/css; charset=utf-8");
  });
});

describe("restore from backup", () => {
  async function backedUp() {
    const { s } = await approved({ paid: true });
    const b2 = fakeB2();
    const env = { ...s.env, ...b2Env };
    await backupJob(env, { ...s.deps, fetch: b2.fetch });
    return { s, b2 };
  }
  const load = (sql: string) => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("BEGIN");
    db.exec(sql);
    db.exec("COMMIT");
    return db;
  };
  const n = (db: DatabaseSync, t: string) =>
    (db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n;

  it("restores the newest backup into an empty database with every row, constraint and trigger", async () => {
    const { s, b2 } = await backedUp();
    const r = await restoreLatest(b2Env, "core", new Date("2026-12-01T00:00:00Z"), b2.fetch);
    expect(r.rows > 20).toBe(true);
    const db = load(r.sql);
    for (const t of Object.keys(r.tables)) expect(n(db, t)).toBe(count(s.core, `SELECT COUNT(*) n FROM "${t}"`));
    expect(db.prepare("PRAGMA foreign_key_check").all().length).toBe(0);
    expect(
      (db.prepare("SELECT ref_code FROM orders").all() as Array<{ ref_code: string }>).map((x) => x.ref_code).sort().join(),
    ).toBe(
      (s.core.prepare("SELECT ref_code FROM orders").all() as Array<{ ref_code: string }>).map((x) => x.ref_code).sort().join(),
    );
    // The append-only protection of the audit log came back with the restore.
    let blocked = false;
    try {
      db.exec("UPDATE audit_log SET action='x'");
    } catch {
      blocked = true;
    }
    expect(blocked).toBe(true);
  });

  it("restores the intake database too", async () => {
    const { b2 } = await backedUp();
    const r = await restoreLatest(b2Env, "intake", new Date("2026-12-01T00:00:00Z"), b2.fetch);
    const db = load(r.sql);
    expect(n(db, "enquiries") >= 0).toBe(true);
  });

  it("fails clearly: no backup, wrong key, damaged data, missing settings", async () => {
    const { b2 } = await backedUp();
    const now = new Date("2026-12-01T00:00:00Z");
    expect(await fails(restoreLatest(b2Env, "core", now, fakeB2().fetch))).toBe(true);
    const other = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
    expect(await fails(restoreLatest({ ...b2Env, BACKUP_KEY: other }, "core", now, b2.fetch))).toBe(true);
    expect(await fails(restoreLatest({ ...b2Env, BACKUP_KEY: undefined }, "core", now, b2.fetch))).toBe(true);
    expect(throws(() => ndjsonToSql('{"t":"schema","type":"table","name":"a","sql":"CREATE TABLE a (x)"}\n'))).toBe(true);
    expect(
      throws(() =>
        ndjsonToSql(
          '{"t":"schema","type":"table","name":"a","sql":"CREATE TABLE a (x)"}\n{"t":"manifest","at":"t","tables":{"a":2}}\n',
        ),
      ),
    ).toBe(true);
  });

  it("text with quotes, newlines and unicode survives the trip", () => {
    const nd = [
      '{"t":"schema","type":"table","name":"a","sql":"CREATE TABLE a (id INTEGER PRIMARY KEY, v TEXT, n INTEGER)"}',
      JSON.stringify({ t: "row", table: "a", row: { __rid: 1, id: 1, v: "it's \"x\"\nनमस्ते; DROP TABLE a;--", n: null } }),
      '{"t":"manifest","at":"t","tables":{"a":1}}',
      "",
    ].join("\n");
    const db = load(ndjsonToSql(nd).sql);
    const row = db.prepare("SELECT v, n FROM a").get() as { v: string; n: null };
    expect(row.v).toBe("it's \"x\"\nनमस्ते; DROP TABLE a;--");
    expect(row.n).toBeNull();
  });
});

describe("replay erasures through the Health page", () => {
  it("is owner only and needs the word REPLAY", async () => {
    const a = makeApp();
    expect((await post(a, "/health/replay-ledger", WHO.operator, { confirm: "REPLAY" })).status).toBe(403);
    expect((await post(a, "/health/replay-ledger", WHO.viewer, { confirm: "REPLAY" })).status).toBe(403);
    const wrong = await post(a, "/health/replay-ledger", WHO.owner, { confirm: "yes" });
    expect((wrong.headers.get("Location") ?? "").includes("m=err")).toBe(true);
    // Right word but no B2 settings: a clear error, nothing erased, no crash.
    const nob2 = await post(a, "/health/replay-ledger", WHO.owner, { confirm: "replay" });
    expect((nob2.headers.get("Location") ?? "").includes("m=err")).toBe(true);
    expect((await get(a, "/health", WHO.owner)).text.includes("REPLAY")).toBe(true);
    expect((await get(a, "/health", WHO.operator)).text.includes("/health/replay-ledger")).toBe(false);
  });
  it("key() is unique", () => {
    expect(key() === key()).toBe(false);
  });
});
