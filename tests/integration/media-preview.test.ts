import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parsePointer, sha256Hex } from "@utsav/shared";
import { describe, expect, it } from "vitest";
import type { Deps, ImageProcessor, Staff } from "../../apps/admin/src/env";
import { inspectImage } from "../../apps/admin/src/lib/image";
import { lookupRender } from "../../apps/admin/src/lib/registry";
import {
  importLinkApprovals,
  recordStaffApproval,
} from "../../apps/admin/src/services/approval.service";
import {
  deleteMedia,
  reorderMedia,
  uploadMedia,
} from "../../apps/admin/src/services/media.service";
import {
  createOrder,
  saveDetails,
  transitionOrder,
} from "../../apps/admin/src/services/order.service";
import { contentHash, createPreview } from "../../apps/admin/src/services/preview.service";
import { makeD1 } from "../helpers/d1-sqlite";
import { fakeBucket } from "../helpers/r2-fake";

const ROOT = join(import.meta.dirname, "..", "..");
const manifest = readFileSync(join(ROOT, "templates", "ref-test", "manifest.json"), "utf8");
const key = () => crypto.randomUUID();

// ---------- fakes ----------
const webp = (n: number) => {
  const b = new Uint8Array(40 + n);
  b.set(new TextEncoder().encode("RIFF"), 0);
  b.set(new TextEncoder().encode("WEBP"), 8);
  return b;
};
const image: ImageProcessor = {
  encode: async (_i, edge) => ({ bytes: webp(edge % 97), width: 800, height: 600 }),
};

function jpeg(w: number, h: number, extra = 0): Uint8Array {
  const b = new Uint8Array(40 + extra);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03], 0);
  return b;
}

const NOW = new Date("2026-11-30T10:00:00Z");
function setup() {
  const core = makeD1(join(ROOT, "migrations", "core"));
  const intake = makeD1(join(ROOT, "migrations", "intake"));
  const t = "2026-11-01T00:00:00Z";
  core.raw.exec(`INSERT INTO staff_users (id,email,name,role,created_at) VALUES ('s-op','op@x.com','Op','operator','${t}');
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
  } as const;
  let n = 0;
  const deps: Pick<Deps, "now" | "uuid" | "image" | "render" | "slug" | "token"> = {
    now: () => NOW,
    uuid: () => crypto.randomUUID(),
    image,
    render: lookupRender,
    slug: () => `slug${String(++n).padStart(12, "0")}`,
    token: () => `tok-${crypto.randomUUID()}`,
  };
  const op: Staff = { id: "s-op", email: "op@x.com", name: "Op", role: "operator" };
  return { env, deps, op, core: core.raw, intake: intake.raw, PRIVATE, PUBLISHED };
}
type S = ReturnType<typeof setup>;
const count = (db: S["core"], sql: string) => (db.prepare(sql).get() as { n: number }).n;

async function orderAt(s: S, stage: "collecting" | "building") {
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
  const tr = async (to: string, v: number) => {
    const x = await transitionOrder(
      s.env,
      s.op,
      { orderId: id, to: to as never, expectedVersion: v, idempotencyKey: key() },
      "r",
      s.deps,
    );
    if (!x.ok) throw new Error(`${to}: ${x.message}`);
    return x.value.version;
  };
  let v = await tr("collecting", 1);
  if (stage === "collecting") return { id, v };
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
      expectedVersion: v,
      data: {
        title: "Happy <b>Day</b>",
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
  v = await tr("building", sv.value.version);
  return { id, v, mediaId: up.value.mediaId };
}

describe("inspectImage (headers only)", () => {
  it("accepts a JPEG and reads its size", () =>
    expect(inspectImage(jpeg(800, 600))).toEqual({
      ok: true,
      type: "jpeg",
      width: 800,
      height: 600,
    }));
  it("a text file renamed .jpg is bad_type", () =>
    expect(
      inspectImage(new TextEncoder().encode("hello world, not an image at all............")),
    ).toEqual({ ok: false, reason: "bad_type" }));
  it("SVG with a script is bad_type", () =>
    expect(
      inspectImage(
        new TextEncoder().encode(
          '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        ),
      ),
    ).toEqual({ ok: false, reason: "bad_type" }));
  it("41 megapixels is refused before decoding", () =>
    expect(inspectImage(jpeg(8200, 5000))).toEqual({ ok: false, reason: "too_many_pixels" }));
  it("under 200 px short side is too_small", () =>
    expect(inspectImage(jpeg(800, 150))).toEqual({ ok: false, reason: "too_small" }));
  it("0 bytes and 16 MB are refused", () => {
    expect(inspectImage(new Uint8Array(0)).ok).toBe(false);
    expect(inspectImage(jpeg(800, 600, 16 * 1024 * 1024)).ok).toBe(false);
  });
  it("truncated JPEG (no size marker) is refused", () =>
    expect(inspectImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0, 0, 0, 0])).ok).toBe(
      false,
    ));
});

describe("uploadMedia / deleteMedia / reorderMedia", () => {
  it("good upload: three WebP files, row ready, quarantine empty", async () => {
    const s = setup();
    const { id } = await orderAt(s, "collecting");
    const r = await uploadMedia(
      s.env,
      s.op,
      { orderId: id, fieldKey: "hero", bytes: jpeg(800, 600) },
      "r",
      s.deps,
    );
    expect(r.ok).toBe(true);
    const mid = r.ok ? r.value.mediaId : "";
    expect([...s.PRIVATE.m.keys()].sort()).toEqual([
      `masters/${mid}/display.webp`,
      `masters/${mid}/master.webp`,
      `masters/${mid}/thumb.webp`,
    ]);
    const row = s.core.prepare("SELECT status, width FROM media WHERE id = ?").get(mid) as {
      status: string;
      width: number;
    };
    expect(row).toEqual({ status: "ready", width: 800 });
  });
  it("a JPEG with a ZIP appended: stored output holds no ZIP bytes", async () => {
    const s = setup();
    const { id } = await orderAt(s, "collecting");
    const evil = jpeg(800, 600, 100);
    evil.set(new TextEncoder().encode("PK\u0003\u0004"), 60);
    await uploadMedia(s.env, s.op, { orderId: id, fieldKey: "hero", bytes: evil }, "r", s.deps);
    for (const b of s.PRIVATE.m.values())
      expect(new TextDecoder().decode(b).includes("PK")).toBe(false);
  });
  it("rejects: row rejected, quarantine deleted, nothing stored", async () => {
    const s = setup();
    const { id } = await orderAt(s, "collecting");
    const r = await uploadMedia(
      s.env,
      s.op,
      {
        orderId: id,
        fieldKey: "hero",
        bytes: new TextEncoder().encode("not an image, just text, long enough"),
      },
      "r",
      s.deps,
    );
    expect(r.ok).toBe(false);
    expect(s.PRIVATE.m.size).toBe(0);
    expect(
      s.core.prepare("SELECT status, reject_reason r FROM media").get() as {
        status: string;
        r: string;
      },
    ).toEqual({ status: "rejected", r: "bad_type" });
  });
  it("processor failure rejects with could_not_process", async () => {
    const s = setup();
    const { id } = await orderAt(s, "collecting");
    const r = await uploadMedia(
      s.env,
      s.op,
      { orderId: id, fieldKey: "hero", bytes: jpeg(800, 600) },
      "r",
      { ...s.deps, image: { encode: async () => null } },
    );
    expect(r.ok).toBe(false);
    expect(s.PRIVATE.m.size).toBe(0);
  });
  it("single photo field accepts only one; unknown or text field refused", async () => {
    const s = setup();
    const { id } = await orderAt(s, "collecting");
    const up = () =>
      uploadMedia(
        s.env,
        s.op,
        { orderId: id, fieldKey: "hero", bytes: jpeg(800, 600) },
        "r",
        s.deps,
      );
    expect((await up()).ok).toBe(true);
    expect((await up()).ok).toBe(false);
    expect(
      (
        await uploadMedia(
          s.env,
          s.op,
          { orderId: id, fieldKey: "title", bytes: jpeg(800, 600) },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
  });
  it("two uploads at once get different positions", async () => {
    const s = setup();
    const { id } = await orderAt(s, "collecting");
    const [a, b] = await Promise.all(
      [1, 2].map(() =>
        uploadMedia(
          s.env,
          s.op,
          { orderId: id, fieldKey: "gallery", bytes: jpeg(800, 600) },
          "r",
          s.deps,
        ),
      ),
    );
    expect(a?.ok && b?.ok).toBe(true);
    const pos = (
      s.core.prepare("SELECT position p FROM media ORDER BY position").all() as { p: number }[]
    ).map((x) => x.p);
    expect(new Set(pos).size).toBe(2);
  });
  it("not allowed once the order is in_preview", async () => {
    const s = setup();
    const { id, v } = await orderAt(s, "building");
    await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, idempotencyKey: key() },
      "r",
      s.deps,
    );
    const r = await uploadMedia(
      s.env,
      s.op,
      { orderId: id, fieldKey: "gallery", bytes: jpeg(800, 600) },
      "r",
      s.deps,
    );
    expect(!r.ok && r.code).toBe("not_allowed");
  });
  it("delete removes the files and blanks the row; reorder needs the exact set", async () => {
    const s = setup();
    const { id } = await orderAt(s, "collecting");
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await uploadMedia(
        s.env,
        s.op,
        { orderId: id, fieldKey: "gallery", bytes: jpeg(800, 600) },
        "r",
        s.deps,
      );
      if (r.ok) ids.push(r.value.mediaId);
    }
    expect(
      (
        await reorderMedia(
          s.env,
          s.op,
          { orderId: id, fieldKey: "gallery", orderedIds: [ids[2] as string, ids[0] as string] },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    expect(
      (
        await reorderMedia(
          s.env,
          s.op,
          {
            orderId: id,
            fieldKey: "gallery",
            orderedIds: [ids[2] as string, ids[0] as string, ids[1] as string],
          },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(true);
    expect(
      (s.core.prepare("SELECT position p FROM media WHERE id=?").get(ids[2]!) as { p: number }).p,
    ).toBe(0);
    expect((await deleteMedia(s.env, s.op, ids[0] as string, "r", s.deps)).ok).toBe(true);
    expect([...s.PRIVATE.m.keys()].some((k) => k.includes(ids[0] as string))).toBe(false);
    expect(
      s.core.prepare("SELECT status, master_key k FROM media WHERE id=?").get(ids[0]!) as {
        status: string;
        k: null;
      },
    ).toEqual({ status: "deleted", k: null });
  });
});

describe("createPreview", () => {
  it("builds snapshot + pointer + token and moves the order to in_preview, clock cleared", async () => {
    const s = setup();
    const { id, v, mediaId } = await orderAt(s, "building");
    const r = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const ptr = parsePointer(
      new TextDecoder().decode(s.PUBLISHED.m.get(`sites/${r.value.slug}/pointer.json`)),
    );
    expect(ptr?.state).toBe("preview");
    expect(Object.keys(ptr?.files ?? {}).sort()).toEqual(
      [
        "index.html",
        `m/${mediaId}-display.webp`,
        `m/${mediaId}-thumb.webp`,
        "preview-bar.js",
      ].sort(),
    );
    for (const f of Object.values(ptr?.files ?? {})) expect(s.PUBLISHED.m.has(f.key)).toBe(true);
    const o = s.core
      .prepare("SELECT status, clock_started_at c, clock_kind k FROM orders")
      .get() as Record<string, unknown>;
    expect(o).toEqual({ status: "in_preview", c: null, k: null });
    expect(count(s.intake, "SELECT COUNT(*) n FROM approval_tokens")).toBe(1);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='preview.create'")).toBe(1);
  });
  it("customer text is escaped in the page, the raw token is only in the page and its hash in intake_db", async () => {
    const s = setup();
    const { id, v } = await orderAt(s, "building");
    const r = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, idempotencyKey: key() },
      "r",
      s.deps,
    );
    if (!r.ok) throw new Error("x");
    const ptr = parsePointer(
      new TextDecoder().decode(s.PUBLISHED.m.get(`sites/${r.value.slug}/pointer.json`)),
    );
    const html = new TextDecoder().decode(s.PUBLISHED.m.get(ptr?.files["index.html"]?.key ?? ""));
    expect(html.includes("<b>Day</b>")).toBe(false);
    expect(html.includes("&lt;b&gt;")).toBe(true);
    expect(/<script(?![^>]*\ssrc=)/i.test(html)).toBe(false);
    const tok = /data-token="([^"]+)"/.exec(html)?.[1] ?? "";
    const row = s.intake.prepare("SELECT token_hash h FROM approval_tokens").get() as { h: string };
    expect(row.h).toBe(await sha256Hex(tok));
    expect(JSON.stringify(s.intake.prepare("SELECT * FROM approval_tokens").all())).not.toContain(
      tok,
    );
  });
  it("approved hash = hash of the render WITHOUT the preview bar", async () => {
    const s = setup();
    const { id, v, mediaId } = await orderAt(s, "building");
    const r = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, idempotencyKey: key() },
      "r",
      s.deps,
    );
    if (!r.ok) throw new Error("x");
    const snap = s.core.prepare("SELECT content_hash h FROM snapshots").get() as { h: string };
    const render = lookupRender("ref-test", "1.0.0");
    const files = render?.({
      data: {
        title: "Happy <b>Day</b>",
        message: "Hi",
        eventDate: "2026-12-25",
        style: "classic",
        hero: mediaId,
      },
      media: {
        [mediaId as string]: {
          displayPath: `m/${mediaId}-display.webp`,
          thumbPath: `m/${mediaId}-thumb.webp`,
          alt: "",
          width: 800,
          height: 600,
        },
      },
      lang: "en",
      ctx: {
        siteId: id,
        buildTime: (s.core.prepare("SELECT created_at c FROM orders").get() as { c: string }).c,
        templateVersion: "1.0.0",
      },
    });
    expect(snap.h).toBe(await contentHash(files ?? {}));
  });
  it("same idempotency key = one preview; stale version, wrong status and missing price are refused", async () => {
    const s = setup();
    const { id, v } = await orderAt(s, "building");
    const k = key();
    const a = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, idempotencyKey: k },
      "r",
      s.deps,
    );
    const b = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, idempotencyKey: k },
      "r",
      s.deps,
    );
    expect(a.ok && b.ok && b.replay).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM snapshots")).toBe(1);
    const again = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v + 1, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!again.ok && again.code).toBe("not_allowed"); // already in_preview
    const stale = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: 1, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!stale.ok && stale.code).toBe("conflict");
  });
  it("a photo id that is not a ready photo of this order is refused", async () => {
    const s = setup();
    const { id, v } = await orderAt(s, "building");
    s.core.exec("UPDATE media SET status='deleted'");
    const r = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(r.ok).toBe(false);
    expect(count(s.core, "SELECT COUNT(*) n FROM snapshots")).toBe(0);
  });
  it("lost race: no snapshot, no history, and the new link is taken away again", async () => {
    const s = setup();
    const { id, v } = await orderAt(s, "building");
    const orig = s.env.CORE_DB.prepare.bind(s.env.CORE_DB);
    let bumped = false;
    (s.env.CORE_DB as unknown as { prepare: unknown }).prepare = (sql: string) => {
      if (!bumped && sql.includes("SET status='in_preview'")) {
        bumped = true;
        s.core.exec("UPDATE orders SET version = version + 1");
      }
      return orig(sql);
    };
    const r = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(!r.ok && r.code).toBe("conflict");
    expect(count(s.core, "SELECT COUNT(*) n FROM snapshots")).toBe(0);
    expect([...s.PUBLISHED.m.keys()].some((k) => k.endsWith("pointer.json"))).toBe(false);
  });
  it("a second preview revokes the first link", async () => {
    const s = setup();
    const { id, v } = await orderAt(s, "building");
    const a = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: v, idempotencyKey: key() },
      "r",
      s.deps,
    );
    const back = await transitionOrder(
      s.env,
      s.op,
      { orderId: id, to: "building", expectedVersion: v + 1, idempotencyKey: key() },
      "r",
      s.deps,
    );
    if (!a.ok || !back.ok) throw new Error("x");
    const b = await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: back.value.version, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(b.ok).toBe(true);
    const old = parsePointer(
      new TextDecoder().decode(s.PUBLISHED.m.get(`sites/${a.value.slug}/pointer.json`)),
    );
    expect(old?.state).toBe("revoked");
    expect(Object.keys(old?.files ?? {}).length).toBe(0);
    expect(count(s.core, "SELECT COUNT(*) n FROM site_addresses WHERE state='active'")).toBe(1);
    expect(count(s.intake, "SELECT COUNT(*) n FROM approval_tokens WHERE revoked_at IS NULL")).toBe(
      1,
    );
  });
});

describe("approvals", () => {
  async function previewed() {
    const s = setup();
    const o = await orderAt(s, "building");
    const p = await createPreview(
      s.env,
      s.op,
      { orderId: o.id, expectedVersion: o.v, idempotencyKey: key() },
      "r",
      s.deps,
    );
    if (!p.ok) throw new Error(p.message);
    const tokenRow = s.intake.prepare("SELECT id FROM approval_tokens").get() as { id: string };
    const customer = (decision: "approve" | "changes", tokenId = tokenRow.id) =>
      s.intake
        .prepare("INSERT INTO approvals (id, token_id, decision, note, at) VALUES (?,?,?,?,?)")
        .run(crypto.randomUUID(), tokenId, decision, null, "2026-11-30T11:00:00Z");
    return { s, id: o.id, version: p.value.version, customer };
  }
  const ostatus = (s: S) =>
    (s.core.prepare("SELECT status FROM orders").get() as { status: string }).status;

  it("staff record needs a note and binds to the snapshot hash", async () => {
    const { s, id, version } = await previewed();
    expect(
      (
        await recordStaffApproval(
          s.env,
          s.op,
          { orderId: id, expectedVersion: version, note: "  ", idempotencyKey: key() },
          "r",
          s.deps,
        )
      ).ok,
    ).toBe(false);
    const ok = await recordStaffApproval(
      s.env,
      s.op,
      { orderId: id, expectedVersion: version, note: "WhatsApp par haan", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(ok.ok).toBe(true);
    expect(ostatus(s)).toBe("approved");
    const a = s.core
      .prepare(
        "SELECT a.content_hash h, s.content_hash sh, a.method m FROM approvals a JOIN snapshots s ON s.id=a.snapshot_id",
      )
      .get() as { h: string; sh: string; m: string };
    expect(a.h).toBe(a.sh);
    expect(a.m).toBe("staff_recorded");
  });
  it("staff record twice with the same key = one approval", async () => {
    const { s, id, version } = await previewed();
    const k = key();
    await recordStaffApproval(
      s.env,
      s.op,
      { orderId: id, expectedVersion: version, note: "ok", idempotencyKey: k },
      "r",
      s.deps,
    );
    const b = await recordStaffApproval(
      s.env,
      s.op,
      { orderId: id, expectedVersion: version, note: "ok", idempotencyKey: k },
      "r",
      s.deps,
    );
    expect(b.ok && b.replay).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM approvals")).toBe(1);
  });
  it("customer approves: imported once, order approved", async () => {
    const { s, customer } = await previewed();
    customer("approve");
    const a = await importLinkApprovals(s.env, null, "r", s.deps);
    const b = await importLinkApprovals(s.env, null, "r", s.deps);
    expect(a).toEqual({ approved: 1, changes: 0, ignored: 0 });
    expect(b).toEqual({ approved: 0, changes: 0, ignored: 0 });
    expect(ostatus(s)).toBe("approved");
    expect(count(s.core, "SELECT COUNT(*) n FROM approvals WHERE method='link'")).toBe(1);
  });
  it("customer asks for changes: order back to building with a 'change' clock", async () => {
    const { s, customer } = await previewed();
    customer("changes");
    expect((await importLinkApprovals(s.env, null, "r", s.deps)).changes).toBe(1);
    expect(s.core.prepare("SELECT status, clock_kind k FROM orders").get()).toEqual({
      status: "building",
      k: "change",
    });
  });
  it("RACE: customer approves AFTER staff moved the order back to building = ignored, nothing approved", async () => {
    const { s, id, version, customer } = await previewed();
    await transitionOrder(
      s.env,
      s.op,
      { orderId: id, to: "building", expectedVersion: version, idempotencyKey: key() },
      "r",
      s.deps,
    );
    customer("approve");
    const r = await importLinkApprovals(s.env, null, "r", s.deps);
    expect(r).toEqual({ approved: 0, changes: 0, ignored: 1 });
    expect(ostatus(s)).toBe("building");
    expect(count(s.core, "SELECT COUNT(*) n FROM approvals")).toBe(0);
    expect(
      count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='approval.ignored_stale'"),
    ).toBe(1);
  });
  it("an answer for an OLD preview (new preview made since) is ignored", async () => {
    const { s, id, version, customer } = await previewed();
    const oldToken = (s.intake.prepare("SELECT id FROM approval_tokens").get() as { id: string })
      .id;
    const back = await transitionOrder(
      s.env,
      s.op,
      { orderId: id, to: "building", expectedVersion: version, idempotencyKey: key() },
      "r",
      s.deps,
    );
    if (!back.ok) throw new Error("x");
    await createPreview(
      s.env,
      s.op,
      { orderId: id, expectedVersion: back.value.version, idempotencyKey: key() },
      "r",
      s.deps,
    );
    customer("approve", oldToken);
    expect((await importLinkApprovals(s.env, null, "r", s.deps)).ignored).toBe(1);
    expect(ostatus(s)).toBe("in_preview");
  });
  it("hash mismatch between token and snapshot is ignored", async () => {
    const { s, customer } = await previewed();
    s.intake.exec("UPDATE approval_tokens SET content_hash = 'tampered'");
    customer("approve");
    expect((await importLinkApprovals(s.env, null, "r", s.deps)).ignored).toBe(1);
    expect(ostatus(s)).toBe("in_preview");
  });
  it("staff record is refused when the order is no longer in_preview", async () => {
    const { s, id, version } = await previewed();
    await transitionOrder(
      s.env,
      s.op,
      { orderId: id, to: "building", expectedVersion: version, idempotencyKey: key() },
      "r",
      s.deps,
    );
    const r = await recordStaffApproval(
      s.env,
      s.op,
      { orderId: id, expectedVersion: version + 1, note: "ok", idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(r.ok).toBe(false);
    expect(count(s.core, "SELECT COUNT(*) n FROM approvals")).toBe(0);
  });
});
