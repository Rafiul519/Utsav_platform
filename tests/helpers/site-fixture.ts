import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parsePointer } from "@utsav/shared";
import type { Deps, ImageProcessor, Staff } from "../../apps/admin/src/env";
import { lookupRender } from "../../apps/admin/src/lib/registry";
import { recordStaffApproval } from "../../apps/admin/src/services/approval.service";
import { uploadMedia } from "../../apps/admin/src/services/media.service";
import {
  createOrder,
  saveDetails,
  transitionOrder,
} from "../../apps/admin/src/services/order.service";
import { createPreview } from "../../apps/admin/src/services/preview.service";
import { publishOrder } from "../../apps/admin/src/services/site.service";
import { makeD1 } from "./d1-sqlite";
import { fakeBucket } from "./r2-fake";

export const ROOT = join(import.meta.dirname, "..", "..");
const manifest = readFileSync(join(ROOT, "templates", "ref-test", "manifest.json"), "utf8");
export const key = () => crypto.randomUUID();
export const DAY = 86_400_000;

export const webp = (n: number) => {
  const b = new Uint8Array(40 + n);
  b.set(new TextEncoder().encode("RIFF"), 0);
  b.set(new TextEncoder().encode("WEBP"), 8);
  return b;
};
const image: ImageProcessor = {
  encode: async (_i, edge) => ({ bytes: webp(edge % 97), width: 800, height: 600 }),
};
export const jpeg = (w: number, h: number): Uint8Array => {
  const b = new Uint8Array(40);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03], 0);
  return b;
};

export function setup() {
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
export type S = ReturnType<typeof setup>;
export const count = (db: S["core"], sql: string) => (db.prepare(sql).get() as { n: number }).n;
export const ver = (s: S) =>
  (s.core.prepare("SELECT version v FROM orders").get() as { v: number }).v;
export const status = (s: S) =>
  (s.core.prepare("SELECT status FROM orders").get() as { status: string }).status;
export const ptr = (s: S, slug: string) =>
  parsePointer(new TextDecoder().decode(s.PUBLISHED.m.get(`sites/${slug}/pointer.json`)));

/** Order in `approved` state, optionally paid and password-protected. */
export async function approved(opts: { paid?: boolean; password?: boolean } = {}) {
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
export const pub = (s: S, id: string, extra: { unpaidReason?: string; who?: Staff } = {}) =>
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

export async function live(opts: { password?: boolean } = {}) {
  const a = await approved({ paid: true, ...opts });
  const p = await pub(a.s, a.id);
  if (!p.ok) throw new Error(p.message);
  return { ...a, slug: p.value.slug, password: p.value.password };
}

/** In-memory Backblaze B2 (S3 API): PUT, GET and ListObjectsV2. Records every request for assertions. */
export function fakeB2() {
  const objects = new Map<string, Uint8Array>();
  const requests: Array<{ method: string; url: string; auth: string }> = [];
  const fetchFn = async (url: string, init?: RequestInit): Promise<Response> => {
    const u = new URL(url);
    const method = init?.method ?? "GET";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    requests.push({ method, url, auth: headers.Authorization ?? "" });
    const path = decodeURIComponent(u.pathname).replace(/^\/bucket\/?/, "");
    if (method === "PUT") {
      objects.set(path, new Uint8Array(init?.body as Uint8Array));
      return new Response("", { status: 200 });
    }
    if (u.searchParams.get("list-type") === "2") {
      const prefix = u.searchParams.get("prefix") ?? "";
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
      return new Response(
        `<ListBucketResult><IsTruncated>false</IsTruncated>${keys.map((k) => `<Contents><Key>${k}</Key><LastModified>2026-12-01T00:00:00Z</LastModified></Contents>`).join("")}</ListBucketResult>`,
        { status: 200 },
      );
    }
    const o = objects.get(path);
    return o ? new Response(o as BodyInit, { status: 200 }) : new Response("", { status: 404 });
  };
  return { objects, requests, fetch: fetchFn };
}

export const b2Env = {
  B2_ENDPOINT: "https://s3.us-west-004.backblazeb2.com",
  B2_BUCKET: "bucket",
  B2_KEY_ID: "keyid",
  B2_APP_KEY: "secret",
  BACKUP_KEY: btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i + 1))),
};
