import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Staff } from "../../apps/admin/src/env";
import {
  createOrder,
  dismissEnquiry,
  importEnquiry,
  saveDetails,
  transitionOrder,
} from "../../apps/admin/src/services/order.service";
import { makeD1 } from "../helpers/d1-sqlite";

const ROOT = join(import.meta.dirname, "..", "..");
const manifest = readFileSync(join(ROOT, "templates", "ref-test", "manifest.json"), "utf8");
const HERO = "11111111-1111-4111-8111-111111111111";

const tick = 0;
const deps = { now: () => new Date("2026-11-30T10:00:00Z"), uuid: () => crypto.randomUUID() };
const key = () => crypto.randomUUID();

function setup() {
  const core = makeD1(join(ROOT, "migrations", "core"));
  const intake = makeD1(join(ROOT, "migrations", "intake"));
  const t = "2026-11-01T00:00:00Z";
  core.raw.exec(`
    INSERT INTO staff_users (id,email,name,role,created_at) VALUES
      ('s-op','op@x.com','Op','operator','${t}'),('s-vw','vw@x.com','Vw','viewer','${t}'),('s-ow','ow@x.com','Ow','owner','${t}');
    INSERT INTO templates (id,slug,name,category,status) VALUES ('t1','ref-test','Ref','birthday','active');
  `);
  core.raw
    .prepare(
      "INSERT INTO template_versions (id,template_id,version,manifest,content_hash,status,released_at) VALUES ('tv1','t1','1.0.0',?,'h','released',?)",
    )
    .run(manifest, t);
  const env = { CORE_DB: core.d1, INTAKE_DB: intake.d1 };
  const op: Staff = { id: "s-op", email: "op@x.com", name: "Op", role: "operator" };
  return { env, core: core.raw, intake: intake.raw, op };
}

const base = () => ({
  name: "Asha",
  phone: "9876543210",
  templateSlug: "ref-test",
  lang: "en" as const,
  lifetimeDays: 90,
  priceAmountInr: 499,
  source: "whatsapp" as const,
  consentChannel: "whatsapp_note" as const,
  consentNote: "Asha ne WhatsApp par haan kaha",
  idempotencyKey: key(),
});

const count = (db: ReturnType<typeof setup>["core"], sql: string) =>
  (db.prepare(sql).get() as { n: number }).n;

describe("createOrder", () => {
  it("makes order, customer, history, consent and audit together", async () => {
    const { env, core, op } = setup();
    const r = await createOrder(env, op, base(), "r1", deps);
    expect(r.ok && r.value.refCode).toBe("DC-1041");
    expect(count(core, "SELECT COUNT(*) n FROM orders")).toBe(1);
    expect(count(core, "SELECT COUNT(*) n FROM customers")).toBe(1);
    expect(count(core, "SELECT COUNT(*) n FROM order_status_history")).toBe(1);
    expect(count(core, "SELECT COUNT(*) n FROM consents")).toBe(1);
    expect(count(core, "SELECT COUNT(*) n FROM audit_log WHERE action='order.create'")).toBe(1);
  });

  it("same idempotency key twice = one order", async () => {
    const { env, core, op } = setup();
    const input = base();
    const a = await createOrder(env, op, input, "r1", deps);
    const b = await createOrder(env, op, input, "r2", deps);
    expect(a.ok && b.ok && b.replay).toBe(true);
    expect(count(core, "SELECT COUNT(*) n FROM orders")).toBe(1);
  });

  it("refs count up", async () => {
    const { env, op } = setup();
    await createOrder(env, op, base(), "r", deps);
    const b = await createOrder(env, op, { ...base(), phone: "9876500000" }, "r", deps);
    expect(b.ok && b.value.refCode).toBe("DC-1042");
  });

  it("warns about an open order of the same number, then allows with acknowledgement", async () => {
    const { env, core, op } = setup();
    await createOrder(env, op, base(), "r", deps);
    const w = await createOrder(env, op, base(), "r", deps);
    expect(!w.ok && w.code).toBe("duplicate_warning");
    const ok = await createOrder(env, op, { ...base(), ackDuplicate: true }, "r", deps);
    expect(ok.ok).toBe(true);
    expect(count(core, "SELECT COUNT(*) n FROM customers")).toBe(1);
    expect(count(core, "SELECT COUNT(*) n FROM orders")).toBe(2);
  });

  it("needs a consent note for WhatsApp/phone orders", async () => {
    const { env, op } = setup();
    const r = await createOrder(env, op, { ...base(), consentNote: "  " }, "r", deps);
    expect(!r.ok && r.code).toBe("validation");
  });

  it("rejects bad phone, days and unknown template", async () => {
    const { env, op } = setup();
    expect((await createOrder(env, op, { ...base(), phone: "123" }, "r", deps)).ok).toBe(false);
    expect((await createOrder(env, op, { ...base(), lifetimeDays: 0 }, "r", deps)).ok).toBe(false);
    expect((await createOrder(env, op, { ...base(), templateSlug: "nope" }, "r", deps)).ok).toBe(
      false,
    );
  });
});

describe("importEnquiry", () => {
  function seedEnquiry(intake: ReturnType<typeof setup>["intake"], slug = "ref-test") {
    intake
      .prepare(
        `INSERT INTO enquiries (id,ref_code,created_at,name,phone_e164,template_slug,consent_version,consent_at,dedup_key)
         VALUES ('e1','E-1001','2026-11-29T00:00:00Z','Ravi','+919812345678',?,'v1','2026-11-29T00:00:00Z','d1')`,
      )
      .run(slug);
  }
  const imp = (over = {}) => ({
    enquiryId: "e1",
    lang: "en" as const,
    lifetimeDays: 90,
    priceAmountInr: 499,
    idempotencyKey: key(),
    ...over,
  });

  it("importing twice (different keys) gives ONE order and blanks the enquiry", async () => {
    const { env, core, intake, op } = setup();
    seedEnquiry(intake);
    const a = await importEnquiry(env, op, imp(), "r", deps);
    const b = await importEnquiry(env, op, imp(), "r", deps);
    expect(a.ok && b.ok).toBe(true);
    expect(a.ok && b.ok && a.value.orderId === b.value.orderId).toBe(true);
    expect(count(core, "SELECT COUNT(*) n FROM orders")).toBe(1);
    const e = intake
      .prepare("SELECT status,name,phone_e164 FROM enquiries WHERE id='e1'")
      .get() as Record<string, string>;
    expect(e).toEqual({ status: "imported", name: "", phone_e164: "" });
    const c = core.prepare("SELECT channel FROM consents").get() as { channel: string };
    expect(c.channel).toBe("web_form");
  });

  it("a 'general' enquiry needs a template choice", async () => {
    const { env, intake, op } = setup();
    seedEnquiry(intake, "general");
    expect((await importEnquiry(env, op, imp(), "r", deps)).ok).toBe(false);
    expect((await importEnquiry(env, op, imp({ templateSlug: "ref-test" }), "r", deps)).ok).toBe(
      true,
    );
  });

  it("dismiss blanks personal data; unknown enquiry is not_found", async () => {
    const { env, intake, op } = setup();
    seedEnquiry(intake);
    expect((await dismissEnquiry(env, op, "e1", "r", deps)).ok).toBe(true);
    const e = intake.prepare("SELECT status,name FROM enquiries").get() as Record<string, string>;
    expect(e).toEqual({ status: "dismissed", name: "" });
    expect((await dismissEnquiry(env, op, "e1", "r", deps)).ok).toBe(false);
    expect(!(await importEnquiry(env, op, imp({ enquiryId: "zz" }), "r", deps)).ok).toBe(true);
  });
});

describe("transitionOrder and saveDetails", () => {
  async function newOrder() {
    const s = setup();
    const r = await createOrder(s.env, s.op, base(), "r", deps);
    if (!r.ok) throw new Error("setup");
    return { ...s, id: r.value.orderId };
  }
  const tr = (s: Awaited<ReturnType<typeof newOrder>>, to: string, v: number, extra = {}) =>
    transitionOrder(
      s.env,
      s.op,
      { orderId: s.id, to: to as never, expectedVersion: v, idempotencyKey: key(), ...extra },
      "r",
      deps,
    );

  it("new -> collecting writes history and audit, bumps version", async () => {
    const s = await newOrder();
    const r = await tr(s, "collecting", 1);
    expect(r.ok && r.value).toEqual({ status: "collecting", version: 2 });
    expect(count(s.core, "SELECT COUNT(*) n FROM order_status_history")).toBe(2);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='order.transition'")).toBe(
      1,
    );
  });

  it("lost optimistic-lock race writes NO history and NO audit", async () => {
    const s = await newOrder();
    await tr(s, "collecting", 1);
    const stale = await tr(s, "cancelled", 1, { note: "x" });
    expect(!stale.ok && stale.code).toBe("conflict");
    expect(count(s.core, "SELECT COUNT(*) n FROM order_status_history")).toBe(2);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='order.transition'")).toBe(
      1,
    );
  });

  it("the guarded batch itself refuses a stale write (version changed after the read)", async () => {
    const s = await newOrder();
    // Simulate someone else winning between our read and our write.
    const orig = s.env.CORE_DB.prepare.bind(s.env.CORE_DB);
    let bumped = false;
    (s.env.CORE_DB as unknown as { prepare: unknown }).prepare = (sql: string) => {
      const st = orig(sql);
      if (!bumped && sql.startsWith("UPDATE orders SET status")) {
        bumped = true;
        s.core.exec("UPDATE orders SET version = version + 1");
      }
      return st;
    };
    const r = await tr(s, "collecting", 1);
    expect(!r.ok && r.code).toBe("conflict");
    expect(count(s.core, "SELECT COUNT(*) n FROM order_status_history")).toBe(1);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='order.transition'")).toBe(
      0,
    );
  });

  it("invalid moves, wrong role and Part B moves are refused", async () => {
    const s = await newOrder();
    expect((await tr(s, "live", 1)).ok).toBe(false);
    expect((await tr(s, "approved", 1)).ok).toBe(false);
    const viewer: Staff = { id: "s-vw", email: "vw@x.com", name: "Vw", role: "viewer" };
    const r = await transitionOrder(
      s.env,
      viewer,
      { orderId: s.id, to: "collecting", expectedVersion: 1, idempotencyKey: key() },
      "r",
      deps,
    );
    expect(!r.ok && r.code).toBe("not_allowed");
  });

  it("cancel needs a note and sets erase_due_at = +30 days", async () => {
    const s = await newOrder();
    expect((await tr(s, "cancelled", 1)).ok).toBe(false);
    const r = await tr(s, "cancelled", 1, { note: "customer ne mana kiya" });
    expect(r.ok).toBe(true);
    const o = s.core.prepare("SELECT erase_due_at FROM orders").get() as { erase_due_at: string };
    expect(o.erase_due_at).toBe("2026-12-30T10:00:00Z");
  });

  it("same idempotency key replays without a second move", async () => {
    const s = await newOrder();
    const k = key();
    const a = await transitionOrder(
      s.env,
      s.op,
      { orderId: s.id, to: "collecting", expectedVersion: 1, idempotencyKey: k },
      "r",
      deps,
    );
    const b = await transitionOrder(
      s.env,
      s.op,
      { orderId: s.id, to: "collecting", expectedVersion: 1, idempotencyKey: k },
      "r",
      deps,
    );
    expect(a.ok && b.ok && b.replay).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM order_status_history")).toBe(2);
  });

  it("collecting -> building needs full data and ready photos, then starts the 24h clock", async () => {
    const s = await newOrder();
    await tr(s, "collecting", 1);
    expect((await tr(s, "building", 2)).ok).toBe(false); // no data
    const full = {
      title: "Happy",
      message: "Hi",
      eventDate: "2026-12-25",
      style: "classic",
      hero: HERO,
    };
    const sv = await saveDetails(
      s.env,
      s.op,
      { orderId: s.id, expectedVersion: 2, data: full, idempotencyKey: key() },
      "r",
      deps,
    );
    expect(sv.ok && sv.value.version).toBe(3);
    expect((await tr(s, "building", 3)).ok).toBe(false); // no ready photo
    s.core.exec(
      `INSERT INTO media (id,order_id,field_key,position,status,created_by,created_at)
       VALUES ('m1','${s.id}','hero',0,'ready','s-op','2026-11-30T00:00:00Z')`,
    );
    const ok = await tr(s, "building", 3);
    expect(ok.ok).toBe(true);
    const o = s.core.prepare("SELECT clock_started_at c, clock_kind k FROM orders").get() as Record<
      string,
      string
    >;
    expect(o).toEqual({ c: "2026-11-30T10:00:00Z", k: "first_delivery" });
  });

  it("collecting -> building counts photos uploaded through the media table (hero not in data)", async () => {
    const s = await newOrder();
    await tr(s, "collecting", 1);
    const noHero = { title: "Happy", message: "Hi", eventDate: "2026-12-25", style: "classic" };
    const sv = await saveDetails(
      s.env,
      s.op,
      { orderId: s.id, expectedVersion: 2, data: noHero, idempotencyKey: key() },
      "r",
      deps,
    );
    expect(sv.ok).toBe(true);
    const missing = await tr(s, "building", 3);
    expect(missing.ok).toBe(false);
    expect(!missing.ok && missing.message).toContain("photo"); // names the missing photo field
    s.core.exec(
      `INSERT INTO media (id,order_id,field_key,position,status,created_by,created_at)
       VALUES ('${HERO}','${s.id}','hero',0,'ready','s-op','2026-11-30T00:00:00Z')`,
    );
    expect((await tr(s, "building", 3)).ok).toBe(true);
  });

  it("saveDetails rejects bad fields and unknown keys, accepts partial data", async () => {
    const s = await newOrder();
    const sd = (data: Record<string, unknown>, v = 1) =>
      saveDetails(
        s.env,
        s.op,
        { orderId: s.id, expectedVersion: v, data, idempotencyKey: key() },
        "r",
        deps,
      );
    expect((await sd({ eventDate: "2026-02-31" })).ok).toBe(false);
    expect((await sd({ evil: "x" })).ok).toBe(false);
    expect((await sd({ title: "Only a title" })).ok).toBe(true);
    expect((await sd({ title: "Stale" }, 1)).ok).toBe(false); // version moved
  });
});
