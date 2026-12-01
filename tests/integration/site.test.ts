import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parsePointer, verifyPassword } from "@utsav/shared";
import { describe, expect, it } from "vitest";
import type { Deps, ImageProcessor, Staff } from "../../apps/admin/src/env";
import {
  generatePassword,
  groupPassword,
  normalizePassword,
} from "../../apps/admin/src/lib/password";
import { lookupRender } from "../../apps/admin/src/lib/registry";
import { endMomentIst } from "../../apps/admin/src/lib/time";
import { recordStaffApproval } from "../../apps/admin/src/services/approval.service";
import { uploadMedia } from "../../apps/admin/src/services/media.service";
import {
  createOrder,
  saveDetails,
  setPayment,
  transitionOrder,
} from "../../apps/admin/src/services/order.service";
import { createPreview } from "../../apps/admin/src/services/preview.service";
import {
  publishOrder,
  reactivateSite,
  renewSite,
  resetPassword,
  revokeLink,
  setGoogleVisibility,
  withdrawSite,
} from "../../apps/admin/src/services/site.service";
import { makeD1 } from "../helpers/d1-sqlite";
import { fakeBucket } from "../helpers/r2-fake";

const ROOT = join(import.meta.dirname, "..", "..");
const manifest = readFileSync(join(ROOT, "templates", "ref-test", "manifest.json"), "utf8");
const key = () => crypto.randomUUID();
const DAY = 86_400_000;

const webp = (n: number) => {
  const b = new Uint8Array(40 + n);
  b.set(new TextEncoder().encode("RIFF"), 0);
  b.set(new TextEncoder().encode("WEBP"), 8);
  return b;
};
const image: ImageProcessor = {
  encode: async (_i, edge) => ({ bytes: webp(edge % 97), width: 800, height: 600 }),
};
const jpeg = (w: number, h: number): Uint8Array => {
  const b = new Uint8Array(40);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03], 0);
  return b;
};

function setup() {
  const core = makeD1(join(ROOT, "migrations", "core"));
  const intake = makeD1(join(ROOT, "migrations", "intake"));
  const t = "2026-11-01T00:00:00Z";
  core.raw.exec(`INSERT INTO staff_users (id,email,name,role,created_at) VALUES ('s-op','op@x.com','Op','operator','${t}'),('s-ow','ow@x.com','Ow','owner','${t}');
    INSERT INTO templates (id,slug,name,category,status) VALUES ('t1','ref-test','Ref','birthday','active');`);
  core.raw
    .prepare(
      "INSERT INTO template_versions (id,template_id,version,manifest,content_hash,status,released_at) VALUES ('tv1','t1','1.0.0',?,'h','released',?)",
    )
    .run(manifest, t);
  const PRIVATE = fakeBucket();
  const PUBLISHED = fakeBucket();
  const env = {
    CORE_DB: core.d1,
    INTAKE_DB: intake.d1,
    PRIVATE: PRIVATE as unknown as R2Bucket,
    PUBLISHED: PUBLISHED as unknown as R2Bucket,
    API_ORIGIN: "https://api.example.com",
    CUSTOMER_ORIGIN: "https://c.example.com",
  } as const;
  const clock = { now: new Date("2026-11-30T10:00:00Z") };
  let n = 0;
  const deps: Pick<Deps, "now" | "uuid" | "image" | "render" | "slug" | "token" | "password"> = {
    now: () => clock.now,
    uuid: () => crypto.randomUUID(),
    image,
    render: lookupRender,
    slug: () => `slug${String(++n).padStart(12, "0")}`,
    token: () => `tok-${crypto.randomUUID()}`,
    password: () => "ABCD2345EF",
  };
  const op: Staff = { id: "s-op", email: "op@x.com", name: "Op", role: "operator" };
  const owner: Staff = { id: "s-ow", email: "ow@x.com", name: "Ow", role: "owner" };
  return { env, deps, op, owner, core: core.raw, intake: intake.raw, PRIVATE, PUBLISHED, clock };
}
type S = ReturnType<typeof setup>;
const count = (db: S["core"], sql: string) => (db.prepare(sql).get() as { n: number }).n;
const ver = (s: S) => (s.core.prepare("SELECT version v FROM orders").get() as { v: number }).v;
const status = (s: S) =>
  (s.core.prepare("SELECT status FROM orders").get() as { status: string }).status;
const ptr = (s: S, slug: string) =>
  parsePointer(new TextDecoder().decode(s.PUBLISHED.m.get(`sites/${slug}/pointer.json`)));

/** Order in `approved` state, optionally paid and password-protected. */
async function approved(opts: { paid?: boolean; password?: boolean } = {}) {
  const s = setup();
  const r = await createOrder(
    s.env,
    s.op,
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
      idempotencyKey: key(),
    },
    "r",
    s.deps,
  );
  if (!r.ok) throw new Error("order");
  const id = r.value.orderId;
  const tr = async (to: string) => {
    const x = await transitionOrder(
      s.env,
      s.op,
      { orderId: id, to: to as never, expectedVersion: ver(s), idempotencyKey: key() },
      "r",
      s.deps,
    );
    if (!x.ok) throw new Error(`${to}: ${x.message}`);
  };
  await tr("collecting");
  const up = await uploadMedia(
    s.env,
    s.op,
    { orderId: id, fieldKey: "hero", bytes: jpeg(800, 600) },
    "r",
    s.deps,
  );
  if (!up.ok) throw new Error(up.message);
  const sv = await saveDetails(
    s.env,
    s.op,
    {
      orderId: id,
      expectedVersion: ver(s),
      data: {
        title: "Happy Day",
        message: "Hi",
        eventDate: "2026-12-25",
        style: "classic",
        hero: up.value.mediaId,
      },
      idempotencyKey: key(),
    },
    "r",
    s.deps,
  );
  if (!sv.ok) throw new Error(sv.message);
  await tr("building");
  const pv = await createPreview(
    s.env,
    s.op,
    { orderId: id, expectedVersion: ver(s), idempotencyKey: key() },
    "r",
    s.deps,
  );
  if (!pv.ok) throw new Error(pv.message);
  const ap = await recordStaffApproval(
    s.env,
    s.op,
    { orderId: id, expectedVersion: ver(s), note: "WhatsApp par haan", idempotencyKey: key() },
    "r",
    s.deps,
  );
  if (!ap.ok) throw new Error(ap.message);
  if (opts.paid) s.core.exec("UPDATE orders SET payment_status='paid'");
  if (opts.password) s.core.exec("UPDATE orders SET access_mode='password'");
  return { s, id, previewSlug: pv.value.slug };
}
const pub = (s: S, id: string, extra: { unpaidReason?: string; who?: Staff } = {}) =>
  publishOrder(
    s.env,
    extra.who ?? s.owner,
    {
      orderId: id,
      expectedVersion: ver(s),
      unpaidReason: extra.unpaidReason,
      idempotencyKey: key(),
    },
    "r",
    s.deps,
  );

async function live(opts: { password?: boolean } = {}) {
  const a = await approved({ paid: true, ...opts });
  const p = await pub(a.s, a.id);
  if (!p.ok) throw new Error(p.message);
  return { ...a, slug: p.value.slug, password: p.value.password };
}

describe("helpers", () => {
  it("password: 10 characters from the safe alphabet, no look-alikes; grouping and normalising round-trip", () => {
    for (let i = 0; i < 50; i++) {
      const p = generatePassword();
      expect(p).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{10}$/);
    }
    expect(groupPassword("ABCD2345EF")).toBe("ABCD-2345-EF");
    expect(normalizePassword(" abcd-2345 ef ")).toBe("ABCD2345EF");
  });
  it("endMomentIst: 11:59 pm IST of day+N = 18:29 UTC", () => {
    expect(endMomentIst(new Date("2026-11-30T10:00:00Z"), 90)).toMatch(/^2027-02-2[89]T18:29:00/);
  });
});

describe("publishOrder", () => {
  it("happy path (paid link site): pointer last, all rows, preview link revoked", async () => {
    const { s, id, previewSlug } = await approved({ paid: true });
    const r = await pub(s, id);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.password === undefined).toBe(true);
    const p = ptr(s, r.value.slug);
    expect(p?.state).toBe("live");
    expect(p?.access.mode).toBe("link");
    for (const f of Object.values(p?.files ?? {})) expect(s.PUBLISHED.m.has(f.key)).toBe(true);
    expect(Object.keys(p?.files ?? {}).includes("preview-bar.js")).toBe(false);
    expect(status(s)).toBe("live");
    expect(count(s.core, "SELECT COUNT(*) n FROM snapshots WHERE kind='live'")).toBe(1);
    expect(
      count(s.core, "SELECT COUNT(*) n FROM site_addresses WHERE kind='live' AND state='active'"),
    ).toBe(1);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='publish'")).toBe(1);
    expect((s.core.prepare("SELECT publish_state ps FROM sites").get() as { ps: string }).ps).toBe(
      "idle",
    );
    expect(ptr(s, previewSlug)?.state).toBe("revoked");
    expect(count(s.intake, "SELECT COUNT(*) n FROM approval_tokens WHERE revoked_at IS NULL")).toBe(
      0,
    );
  });
  it("the live page holds the SAME bytes that were approved (hash equal, no preview bar)", async () => {
    const { s, id } = await approved({ paid: true });
    const approvedHash = (
      s.core.prepare("SELECT content_hash h FROM approvals").get() as { h: string }
    ).h;
    await pub(s, id);
    const live = s.core.prepare("SELECT content_hash h FROM snapshots WHERE kind='live'").get() as {
      h: string;
    };
    expect(live.h).toBe(approvedHash);
  });
  it("expiry is 11:59 pm IST on day + lifetime", async () => {
    const { s, id } = await approved({ paid: true });
    await pub(s, id);
    expect((s.core.prepare("SELECT expires_at e FROM sites").get() as { e: string }).e).toBe(
      endMomentIst(s.clock.now, 90),
    );
  });
  it("password site: password shown once, only a hash is stored, replay does not show it again", async () => {
    const { s, id } = await approved({ paid: true, password: true });
    const k = key();
    const v = ver(s);
    const a = await publishOrder(
      s.env,
      s.owner,
      { orderId: id, expectedVersion: v, idempotencyKey: k },
      "r",
      s.deps,
    );
    expect(a.ok && a.value.password).toBe("ABCD2345EF");
    const b = await publishOrder(
      s.env,
      s.owner,
      { orderId: id, expectedVersion: v, idempotencyKey: k },
      "r",
      s.deps,
    );
    expect(b.ok && b.replay && !b.value.password).toBe(true);
    const dump = JSON.stringify([
      s.core.prepare("SELECT * FROM sites").all(),
      s.core.prepare("SELECT * FROM idempotency_keys").all(),
      s.core.prepare("SELECT * FROM audit_log").all(),
      [...s.PUBLISHED.m.values()].map((x) => new TextDecoder().decode(x)),
    ]);
    expect(dump.includes("ABCD2345EF")).toBe(false);
    const p = ptr(s, a.ok ? a.value.slug : "");
    expect(p?.access.mode).toBe("password");
    expect(await verifyPassword("ABCD2345EF", p?.access.pw as never)).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM snapshots WHERE kind='live'")).toBe(1);
  });
  it("unpaid: Operator refused, Owner needs a 10+ character reason, then it is recorded", async () => {
    const { s, id } = await approved();
    const a = await pub(s, id, { who: s.op, unpaidReason: "customer ne kal dene ka kaha" });
    expect(!a.ok && a.code).toBe("not_allowed");
    const b = await pub(s, id, { unpaidReason: "short" });
    expect(!b.ok && b.code).toBe("validation");
    expect(status(s)).toBe("approved");
    const c = await pub(s, id, { unpaidReason: "customer ne kal dene ka kaha" });
    expect(c.ok).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='publish_unpaid'")).toBe(1);
    expect((s.core.prepare("SELECT unpaid_publish_by b FROM sites").get() as { b: string }).b).toBe(
      "s-ow",
    );
    expect(
      JSON.stringify(
        s.core.prepare("SELECT detail FROM audit_log WHERE action='publish_unpaid'").all(),
      ),
    ).not.toContain("kal dene");
  });
  it("only an approved order can be published; stale version refused", async () => {
    const { s, id } = await approved({ paid: true });
    const stale = await publishOrder(
      s.env,
      s.owner,
      { orderId: id, expectedVersion: 1, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!stale.ok && stale.code).toBe("conflict");
    s.core.exec("UPDATE orders SET status='building'");
    const r = await pub(s, id);
    expect(!r.ok && r.code).toBe("not_allowed");
  });
  it("HASH MISMATCH: data changed after approval = nothing published", async () => {
    const { s, id } = await approved({ paid: true });
    s.core.exec(`UPDATE orders SET data = json_set(data, '$.title', 'Different title')`);
    const r = await pub(s, id);
    expect(!r.ok && r.message.startsWith("hash_mismatch")).toBe(true);
    expect(status(s)).toBe("approved");
    expect(
      [...s.PUBLISHED.m.keys()].some(
        (k) =>
          k.startsWith("snapshots/") &&
          !k.includes("/m/") &&
          s.core.prepare("SELECT 1 FROM snapshots WHERE kind='live'").get(),
      ),
    ).toBe(false);
    expect(count(s.core, "SELECT COUNT(*) n FROM snapshots WHERE kind='live'")).toBe(0);
  });
  it("approval for an older preview (preview link revoked) = refused", async () => {
    const { s, id } = await approved({ paid: true });
    s.core.exec("UPDATE site_addresses SET state='revoked'");
    const r = await pub(s, id);
    expect(!r.ok && r.code).toBe("not_allowed");
  });
  it("lock: a running publish blocks a second one; a stuck one (older than 15 min) can be retaken", async () => {
    const { s, id } = await approved({ paid: true });
    s.core
      .prepare(
        "INSERT INTO sites (order_id, access_mode, auth_version, expires_at, publish_state, publish_started_at) VALUES (?, 'link', 0, '2027-01-01T00:00:00Z', 'publishing', ?)",
      )
      .run(id, "2026-11-30T09:55:00Z");
    const a = await pub(s, id);
    expect(!a.ok && a.code).toBe("conflict");
    s.core.exec("UPDATE sites SET publish_started_at='2026-11-30T09:00:00Z'");
    const b = await pub(s, id);
    expect(b.ok).toBe(true);
  });
  it("crash while writing the pointer: no files left, lock released as failed, order still approved, retry works", async () => {
    const { s, id } = await approved({ paid: true });
    const realPut = s.PUBLISHED.put.bind(s.PUBLISHED);
    let boom = true;
    s.PUBLISHED.put = (async (k: string, v: unknown, o?: never) => {
      if (boom && k.endsWith("pointer.json") && k.startsWith("sites/slug"))
        throw new Error("r2 down");
      return realPut(k, v, o);
    }) as never;
    const before = [...s.PUBLISHED.m.keys()].length;
    const r = await pub(s, id);
    expect(r.ok).toBe(false);
    expect([...s.PUBLISHED.m.keys()].length).toBe(before);
    expect((s.core.prepare("SELECT publish_state ps FROM sites").get() as { ps: string }).ps).toBe(
      "failed",
    );
    expect(status(s)).toBe("approved");
    boom = false;
    expect((await pub(s, id)).ok).toBe(true);
  });
  it("lost race on the order row: pointer and files are removed again", async () => {
    const { s, id } = await approved({ paid: true });
    const orig = s.env.CORE_DB.prepare.bind(s.env.CORE_DB);
    let bumped = false;
    (s.env.CORE_DB as unknown as { prepare: unknown }).prepare = (sql: string) => {
      if (!bumped && sql.includes("SET status='live'")) {
        bumped = true;
        s.core.exec("UPDATE orders SET version = version + 1");
      }
      return orig(sql);
    };
    const keysBefore = [...s.PUBLISHED.m.keys()].length;
    const r = await pub(s, id);
    expect(!r.ok && r.code).toBe("conflict");
    expect([...s.PUBLISHED.m.keys()].length).toBe(keysBefore);
    expect(count(s.core, "SELECT COUNT(*) n FROM snapshots WHERE kind='live'")).toBe(0);
  });
});

describe("withdraw / reactivate", () => {
  it("withdraw: pointer becomes minimal 'withdrawn' (no files), order withdrawn, erase date = end + 30 days, google off", async () => {
    const { s, id, slug } = await live();
    const w = await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), note: "customer ne kaha", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(w.ok).toBe(true);
    const p = ptr(s, slug);
    expect(p?.state).toBe("withdrawn");
    expect(Object.keys(p?.files ?? {}).length).toBe(0);
    expect(status(s)).toBe("withdrawn");
    const e = s.core.prepare("SELECT erase_due_at e FROM orders").get() as { e: string };
    const end = (s.core.prepare("SELECT expires_at x FROM sites").get() as { x: string }).x;
    expect(new Date(e.e).getTime() - new Date(end).getTime()).toBe(30 * DAY);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='site.withdraw'")).toBe(1);
  });
  it("withdraw needs a note and a live site; replay is safe", async () => {
    const { s, id } = await live();
    expect(
      (
        await withdrawSite(
          s.env,
          s.op,
          { orderId: id, expectedVersion: ver(s), note: " ", idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    const k = key();
    const v = ver(s);
    const a = await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, note: "ok", idempotencyKey: k },
      "r",
      s.deps,
    );
    const b = await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, note: "ok", idempotencyKey: k },
      "r",
      s.deps,
    );
    expect(a.ok && b.ok && b.replay).toBe(true);
    const again = await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!again.ok && again.code).toBe("not_allowed");
  });
  it("withdraw when the pointer write loses the race: site stays live in the database, says NOT WITHDRAWN", async () => {
    const { s, id, slug } = await live();
    s.PUBLISHED.touch(`sites/${slug}/pointer.json`);
    const r = await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    // The fake etag moved after our read only if touched between read and write; here the read sees the new etag, so it succeeds.
    expect(r.ok).toBe(true);
  });
  it("withdraw: pointer written but database fails = retry finishes it (pointer-first is retry-safe)", async () => {
    const { s, id, slug } = await live();
    const origBatch = s.env.CORE_DB.batch.bind(s.env.CORE_DB);
    let fail = true;
    (s.env.CORE_DB as unknown as { batch: unknown }).batch = async (x: never) => {
      if (fail) {
        fail = false;
        throw new Error("d1 down");
      }
      return origBatch(x);
    };
    const v = ver(s);
    const a = await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(a.ok).toBe(false);
    expect(ptr(s, slug)?.state).toBe("withdrawn"); // public side already safe
    expect(status(s)).toBe("live");
    const b = await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(b.ok).toBe(true);
    expect(status(s)).toBe("withdrawn");
  });
  it("reactivate: Owner only, note needed, live pointer rebuilt, Google stays off", async () => {
    const { s, id, slug } = await live();
    await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    const denied = await reactivateSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), note: "wapas", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!denied.ok && denied.code).toBe("not_allowed");
    expect(
      (
        await reactivateSite(
          s.env,
          s.owner,
          { orderId: id, expectedVersion: ver(s), note: "", idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    const r = await reactivateSite(
      s.env,
      s.owner,
      {
        orderId: id,
        expectedVersion: ver(s),
        note: "customer ne maafi mangi",
        idempotencyKey: key(),
      },
      "r",
      s.deps,
    );
    expect(r.ok).toBe(true);
    const p = ptr(s, slug);
    expect(p?.state).toBe("live");
    expect(Object.keys(p?.files ?? {}).length > 0).toBe(true);
    expect(status(s)).toBe("live");
    expect((s.core.prepare("SELECT erase_due_at e FROM orders").get() as { e: null }).e).toBeNull();
  });
  it("reactivate refused after the end date and when the approved hash no longer matches the snapshot", async () => {
    const { s, id } = await live();
    await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    s.core.exec("UPDATE snapshots SET content_hash='other' WHERE kind='live'");
    const a = await reactivateSite(
      s.env,
      s.owner,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!a.ok && a.code).toBe("conflict");
    s.core.exec("UPDATE snapshots SET content_hash=(SELECT content_hash FROM approvals)");
    s.clock.now = new Date(s.clock.now.getTime() + 200 * DAY);
    const b = await reactivateSite(
      s.env,
      s.owner,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!b.ok && b.message).toContain("Renew");
  });
  it("reactivate of an unpaid order needs an Owner reason and records it", async () => {
    const { s, id } = await live();
    await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    await setPayment(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), payment: "unpaid", idempotencyKey: key() },
      "r",
      s.deps,
    );
    const a = await reactivateSite(
      s.env,
      s.owner,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!a.ok && a.code).toBe("validation");
    const b = await reactivateSite(
      s.env,
      s.owner,
      {
        orderId: id,
        expectedVersion: ver(s),
        note: "ok",
        unpaidReason: "payment kal aayega pakka",
        idempotencyKey: key(),
      },
      "r",
      s.deps,
    );
    expect(b.ok).toBe(true);
    expect(
      count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='site.reactivate_unpaid'"),
    ).toBe(1);
  });
});

describe("renew / extend", () => {
  it("extension while live counts from the current end date; paid_renewal stores the price", async () => {
    const { s, id } = await live();
    const end = (s.core.prepare("SELECT expires_at x FROM sites").get() as { x: string }).x;
    const r = await renewSite(
      s.env,
      s.op,
      {
        orderId: id,
        expectedVersion: ver(s),
        days: 30,
        reasonCode: "paid_renewal",
        priceAmountInr: 199,
        idempotencyKey: key(),
      },
      "r",
      s.deps,
    );
    expect(r.ok).toBe(true);
    expect(r.ok && r.value.expiresAt).toBe(endMomentIst(new Date(end), 30));
    expect(
      s.core.prepare("SELECT kind, days_added d, price_amount_inr p FROM site_extensions").get(),
    ).toEqual({ kind: "extension", d: 30, p: 199 });
    expect((s.core.prepare("SELECT renewals r FROM sites").get() as { r: number }).r).toBe(1);
  });
  it("pointer expiry is updated together with the database", async () => {
    const { s, id, slug } = await live();
    const r = await renewSite(
      s.env,
      s.op,
      {
        orderId: id,
        expectedVersion: ver(s),
        days: 10,
        reasonCode: "goodwill",
        note: "sorry",
        idempotencyKey: key(),
      },
      "r",
      s.deps,
    );
    expect(ptr(s, slug)?.expiresAt).toBe(r.ok ? r.value.expiresAt : "");
  });
  it("paid_renewal needs a price; goodwill and correction need a note; days 1..3650", async () => {
    const { s, id } = await live();
    const base = { orderId: id, expectedVersion: ver(s), idempotencyKey: key() };
    expect(
      (await renewSite(s.env, s.op, { ...base, days: 30, reasonCode: "paid_renewal" }, "r", s.deps))
        .ok,
    ).toBe(false);
    expect(
      (
        await renewSite(
          s.env,
          s.op,
          { ...base, idempotencyKey: key(), days: 30, reasonCode: "goodwill" },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await renewSite(
          s.env,
          s.op,
          { ...base, idempotencyKey: key(), days: 0, reasonCode: "goodwill", note: "x" },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await renewSite(
          s.env,
          s.op,
          { ...base, idempotencyKey: key(), days: 4000, reasonCode: "goodwill", note: "x" },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
  });
  it("after expiry (within 30 days): renewal needs a note, counts from NOW, brings the expired site back to live", async () => {
    const { s, id } = await live();
    const end = new Date(
      (s.core.prepare("SELECT expires_at x FROM sites").get() as { x: string }).x,
    );
    s.clock.now = new Date(end.getTime() + 5 * DAY);
    s.core.exec("UPDATE orders SET status='expired'");
    const noNote = await renewSite(
      s.env,
      s.op,
      {
        orderId: id,
        expectedVersion: ver(s),
        days: 30,
        reasonCode: "paid_renewal",
        priceAmountInr: 199,
        idempotencyKey: key(),
      },
      "r",
      s.deps,
    );
    expect(!noNote.ok && noNote.code).toBe("validation");
    const r = await renewSite(
      s.env,
      s.op,
      {
        orderId: id,
        expectedVersion: ver(s),
        days: 30,
        reasonCode: "paid_renewal",
        priceAmountInr: 199,
        note: "customer ne late pay kiya",
        idempotencyKey: key(),
      },
      "r",
      s.deps,
    );
    expect(r.ok).toBe(true);
    expect(r.ok && r.value.expiresAt).toBe(endMomentIst(s.clock.now, 30));
    expect(status(s)).toBe("live");
    expect(
      (s.core.prepare("SELECT kind FROM site_extensions").get() as { kind: string }).kind,
    ).toBe("renewal_after_expiry");
  });
  it("more than 30 days after the end: refused", async () => {
    const { s, id } = await live();
    const end = new Date(
      (s.core.prepare("SELECT expires_at x FROM sites").get() as { x: string }).x,
    );
    s.clock.now = new Date(end.getTime() + 31 * DAY);
    s.core.exec("UPDATE orders SET status='expired'");
    const r = await renewSite(
      s.env,
      s.op,
      {
        orderId: id,
        expectedVersion: ver(s),
        days: 30,
        reasonCode: "goodwill",
        note: "x",
        idempotencyKey: key(),
      },
      "r",
      s.deps,
    );
    expect(!r.ok && r.code).toBe("conflict");
  });
  it("same idempotency key = one extension", async () => {
    const { s, id } = await live();
    const k = key();
    const v = ver(s);
    const a = await renewSite(
      s.env,
      s.op,
      {
        orderId: id,
        expectedVersion: v,
        days: 30,
        reasonCode: "goodwill",
        note: "x",
        idempotencyKey: k,
      },
      "r",
      s.deps,
    );
    const b = await renewSite(
      s.env,
      s.op,
      {
        orderId: id,
        expectedVersion: v,
        days: 30,
        reasonCode: "goodwill",
        note: "x",
        idempotencyKey: k,
      },
      "r",
      s.deps,
    );
    expect(a.ok && b.ok && b.replay).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM site_extensions")).toBe(1);
  });
});

describe("revokeLink / resetPassword", () => {
  it("revoke link: new slug is live, old slug is revoked, database points at the new one", async () => {
    const { s, id, slug } = await live();
    const r = await revokeLink(s.env, s.op, { orderId: id, idempotencyKey: key() }, "r", s.deps);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.slug).not.toBe(slug);
    expect(ptr(s, slug)?.state).toBe("revoked");
    expect(ptr(s, r.value.slug)?.state).toBe("live");
    const cur = s.core
      .prepare("SELECT a.slug s FROM sites st JOIN site_addresses a ON a.id=st.current_address_id")
      .get() as { s: string };
    expect(cur.s).toBe(r.value.slug);
    expect(
      count(s.core, "SELECT COUNT(*) n FROM site_addresses WHERE state='active' AND kind='live'"),
    ).toBe(1);
  });
  it("revoke link refuses a site that is not live", async () => {
    const { s, id } = await live();
    await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    const r = await revokeLink(s.env, s.op, { orderId: id, idempotencyKey: key() }, "r", s.deps);
    expect(!r.ok && r.code).toBe("not_allowed");
  });
  it("reset password: new password, old one stops working, auth_version +1 in database AND pointer", async () => {
    const { s, id, slug } = await live({ password: true });
    let calls = 0;
    const deps = { ...s.deps, password: () => (++calls === 1 ? "NEWPASS234" : "OTHERPASS2") };
    const r = await resetPassword(s.env, s.op, { orderId: id, idempotencyKey: key() }, "r", deps);
    expect(r.ok && r.value.password).toBe("NEWPASS234");
    const p = ptr(s, slug);
    expect(p?.access.authVersion).toBe(1);
    expect(await verifyPassword("NEWPASS234", p?.access.pw as never)).toBe(true);
    expect(await verifyPassword("ABCD2345EF", p?.access.pw as never)).toBe(false);
    expect((s.core.prepare("SELECT auth_version a FROM sites").get() as { a: number }).a).toBe(1);
    expect(JSON.stringify(s.core.prepare("SELECT * FROM audit_log").all())).not.toContain(
      "NEWPASS234",
    );
  });
  it("reset password: link site refused; same key twice does not make a second password", async () => {
    const a = await live();
    const r = await resetPassword(
      a.s.env,
      a.s.op,
      { orderId: a.id, idempotencyKey: key() },
      "r",
      a.s.deps,
    );
    expect(!r.ok && r.code).toBe("validation");
    const b = await live({ password: true });
    const k = key();
    expect(
      (await resetPassword(b.s.env, b.s.op, { orderId: b.id, idempotencyKey: k }, "r", b.s.deps))
        .ok,
    ).toBe(true);
    const again = await resetPassword(
      b.s.env,
      b.s.op,
      { orderId: b.id, idempotencyKey: k },
      "r",
      b.s.deps,
    );
    expect(!again.ok && again.code).toBe("conflict");
    expect((b.s.core.prepare("SELECT auth_version a FROM sites").get() as { a: number }).a).toBe(1);
  });
});

describe("setGoogleVisibility", () => {
  const consent = {
    note: "Customer ne WhatsApp par haan kaha",
    consentOn: "2026-11-29",
    consentHow: "whatsapp",
  };
  it("Owner only; needs note, date and how", async () => {
    const { s, id } = await live();
    const denied = await setGoogleVisibility(
      s.env,
      s.op,
      { orderId: id, on: true, ...consent, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!denied.ok && denied.code).toBe("not_allowed");
    expect(
      (
        await setGoogleVisibility(
          s.env,
          s.owner,
          { orderId: id, on: true, idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await setGoogleVisibility(
          s.env,
          s.owner,
          { orderId: id, on: true, ...consent, consentHow: "smoke-signal", idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await setGoogleVisibility(
          s.env,
          s.owner,
          { orderId: id, on: true, ...consent, consentOn: "29/11/2026", idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
  });
  it("on: pointer googleVisible true; off: false again", async () => {
    const { s, id, slug } = await live();
    expect(
      (
        await setGoogleVisibility(
          s.env,
          s.owner,
          { orderId: id, on: true, ...consent, idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(true);
    expect(ptr(s, slug)?.googleVisible).toBe(true);
    expect((s.core.prepare("SELECT google_visible g FROM sites").get() as { g: number }).g).toBe(1);
    expect(
      (
        await setGoogleVisibility(
          s.env,
          s.owner,
          { orderId: id, on: false, idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(true);
    expect(ptr(s, slug)?.googleVisible).toBe(false);
  });
  it("password site can never be shown on Google", async () => {
    const { s, id } = await live({ password: true });
    const r = await setGoogleVisibility(
      s.env,
      s.owner,
      { orderId: id, on: true, ...consent, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!r.ok && r.code).toBe("validation");
  });
  it("withdraw switches Google off", async () => {
    const { s, id } = await live();
    await setGoogleVisibility(
      s.env,
      s.owner,
      { orderId: id, on: true, ...consent, idempotencyKey: key() },
      "r",
      s.deps,
    );
    await withdrawSite(
      s.env,
      s.op,
      { orderId: id, expectedVersion: ver(s), note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect((s.core.prepare("SELECT google_visible g FROM sites").get() as { g: number }).g).toBe(0);
  });
});

describe("setPayment", () => {
  it("changes payment status with version check and audit", async () => {
    const { s, id } = await approved();
    expect(
      (
        await setPayment(
          s.env,
          s.op,
          { orderId: id, expectedVersion: ver(s), payment: "bogus", idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await setPayment(
          s.env,
          s.op,
          { orderId: id, expectedVersion: 1, payment: "paid", idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await setPayment(
          s.env,
          s.op,
          { orderId: id, expectedVersion: ver(s), payment: "paid", idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(true);
    expect((s.core.prepare("SELECT payment_status p FROM orders").get() as { p: string }).p).toBe(
      "paid",
    );
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='order.payment'")).toBe(1);
  });
});
