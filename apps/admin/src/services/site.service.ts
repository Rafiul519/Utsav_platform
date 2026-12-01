import {
  can,
  hashPassword,
  type OrderStatus,
  type Pointer,
  type PointerParsed,
  randomSlug,
} from "@utsav/shared";
import type { Deps, Env, Staff } from "../env";
import { auditStmt, idemStmt, readIdem } from "../lib/audit";
import { generatePassword } from "../lib/password";
import { minimalPointer, pointerKey, readPointer, writePointer } from "../lib/pointer";
import { addDays, endMomentIst, isoUtc } from "../lib/time";
import type { Result } from "./order.service";
import { revokePointer } from "./preview.service";
import { prepareRender } from "./render-order";

const fail = (
  code: Extract<Result<never>, { ok: false }>["code"],
  message: string,
): Result<never> => ({ ok: false, code, message });
type Changes = Array<{ meta?: { changes?: number } }>;
const DAY = 86_400_000;
const NOT_LIVE_MSG = "Yeh site abhi live nahi hai.";

const CT: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json",
  webp: "image/webp",
  svg: "image/svg+xml",
};
const ctOf = (path: string) => CT[path.split(".").pop() ?? ""] ?? "application/octet-stream";

export type SiteEnv = Pick<
  Env,
  "CORE_DB" | "INTAKE_DB" | "PRIVATE" | "PUBLISHED" | "CUSTOMER_ORIGIN"
>;
type SiteDeps = Pick<Deps, "now" | "uuid" | "render" | "slug" | "password">;

interface SiteRow {
  order_id: string;
  status: OrderStatus;
  version: number;
  payment_status: string;
  lang: "en" | "hi";
  tslug: string;
  tversion: string;
  access_mode: "link" | "password";
  auth_version: number;
  pw_hash: string | null;
  expires_at: string;
  renewals: number;
  google_visible: number;
  address_id: string | null;
  slug: string | null;
  snapshot_id: string | null;
  snap_hash: string | null;
  snap_files: string | null;
  snap_deleted: string | null;
}

async function loadSite(db: D1Database, orderId: string): Promise<SiteRow | null> {
  return db
    .prepare(
      `SELECT o.id AS order_id, o.status, o.version, o.payment_status, o.lang, t.slug AS tslug, tv.version AS tversion,
              s.access_mode, s.auth_version, s.pw_hash, s.expires_at, s.renewals, s.google_visible,
              a.id AS address_id, a.slug, a.snapshot_id, sn.content_hash AS snap_hash, sn.files AS snap_files, sn.deleted_at AS snap_deleted
       FROM orders o
       JOIN template_versions tv ON tv.id = o.template_version_id JOIN templates t ON t.id = tv.template_id
       JOIN sites s ON s.order_id = o.id
       LEFT JOIN site_addresses a ON a.id = s.current_address_id
       LEFT JOIN snapshots sn ON sn.id = a.snapshot_id
       WHERE o.id = ?`,
    )
    .bind(orderId)
    .first<SiteRow>();
}

/** Full live pointer rebuilt from the database (Architecture 13.1: pointer is a projection of D1). */
function livePointer(
  r: SiteRow,
  addressId: string,
  seq: number,
  expiresAt: string,
  nowIso: string,
  overrides: { googleVisible?: boolean; authVersion?: number; pw?: Pointer["access"]["pw"] } = {},
): Pointer {
  const pw =
    overrides.pw ?? (r.pw_hash ? (JSON.parse(r.pw_hash) as Pointer["access"]["pw"]) : undefined);
  return {
    v: 1,
    siteAddressId: addressId,
    state: "live",
    snapshotId: r.snapshot_id ?? "",
    templateRef: `${r.tslug}@${r.tversion}`,
    lang: r.lang,
    expiresAt,
    access:
      r.access_mode === "password"
        ? { mode: "password", authVersion: overrides.authVersion ?? r.auth_version, pw }
        : { mode: "link", authVersion: overrides.authVersion ?? r.auth_version },
    files: JSON.parse(r.snap_files ?? "{}") as Pointer["files"],
    hosts: [],
    seq,
    updatedAt: nowIso,
    googleVisible: overrides.googleVisible ?? r.google_visible === 1,
  };
}

/** Rebuilds a lost or corrupt live pointer from the database (Architecture 13.4). Returns false when it is not safe to do. */
export async function rebuildLivePointer(
  env: Pick<Env, "CORE_DB" | "PUBLISHED">,
  orderId: string,
  nowIso: string,
): Promise<boolean> {
  const r = await loadSite(env.CORE_DB, orderId);
  if (!r || r.status !== "live" || !r.address_id || !r.slug || r.snap_deleted || !r.snapshot_id)
    return false;
  const cur = await readPointer(env.PUBLISHED, r.slug);
  const dbSeq =
    (
      await env.CORE_DB.prepare("SELECT pointer_seq AS s FROM site_addresses WHERE id = ?")
        .bind(r.address_id)
        .first<{ s: number }>()
    )?.s ?? 0;
  const seq = Math.max(cur?.pointer?.seq ?? 0, dbSeq) + 1;
  const w = await writePointer(
    env.PUBLISHED,
    r.slug,
    livePointer(r, r.address_id, seq, r.expires_at, nowIso),
    cur ? cur.etag : null,
  );
  if (!w) return false;
  await env.CORE_DB.prepare(
    "UPDATE site_addresses SET pointer_seq = ?, pointer_etag = ? WHERE id = ?",
  )
    .bind(seq, w.etag, r.address_id)
    .run();
  return true;
}

async function approvedHash(db: D1Database, orderId: string) {
  return db
    .prepare(
      "SELECT snapshot_id, content_hash FROM approvals WHERE order_id = ? AND decision='approved' ORDER BY at DESC, rowid DESC LIMIT 1",
    )
    .bind(orderId)
    .first<{ snapshot_id: string; content_hash: string }>();
}

// ------------------------------------------------------------------ publish

export interface PublishOut {
  slug: string;
  version: number;
  /** Shown ONCE. Never stored in plain text. Absent on a replay and for link sites. */
  password?: string;
}

export async function publishOrder(
  env: SiteEnv,
  staff: Staff,
  input: {
    orderId: string;
    expectedVersion: number;
    unpaidReason?: string;
    idempotencyKey: string;
  },
  requestId: string,
  deps: SiteDeps,
): Promise<Result<PublishOut>> {
  const db = env.CORE_DB;
  const scope = `publish:${input.orderId}`;
  const prev = await readIdem<PublishOut>(db, scope, input.idempotencyKey);
  if (prev) return { ok: true, value: prev, replay: true };

  const o = await db
    .prepare(
      `SELECT o.id, o.status, o.version, o.data, o.lang, o.created_at, o.lifetime_days, o.access_mode, o.payment_status, o.template_version_id AS tv_id,
              tv.manifest, t.slug AS tslug, t.status AS tstatus, tv.version AS tversion
       FROM orders o JOIN template_versions tv ON tv.id = o.template_version_id JOIN templates t ON t.id = tv.template_id WHERE o.id = ?`,
    )
    .bind(input.orderId)
    .first<{
      id: string;
      status: OrderStatus;
      version: number;
      data: string;
      lang: "en" | "hi";
      created_at: string;
      lifetime_days: number;
      access_mode: "link" | "password";
      payment_status: string;
      tv_id: string;
      manifest: string;
      tslug: string;
      tstatus: string;
      tversion: string;
    }>();
  if (!o) return fail("not_found", "Order nahi mila.");
  if (o.version !== input.expectedVersion)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  if (o.status !== "approved")
    return fail("not_allowed", "Publish sirf Approved order ka hota hai.");
  if (o.tstatus !== "active") return fail("not_allowed", "Yeh template retire ho chuka hai.");

  // Payment rule (Design 7.5): paid, or an OWNER with a written reason of 10+ characters.
  const reason = (input.unpaidReason ?? "").trim();
  const unpaid = o.payment_status !== "paid";
  if (unpaid) {
    if (!can(staff.role, "publish.unpaid"))
      return fail(
        "not_allowed",
        "Payment confirm nahi hai. Sirf Owner reason likhkar unpaid publish kar sakta hai.",
      );
    if (reason.length < 10 || reason.length > 500)
      return fail("validation", "Unpaid publish ka reason 10 se 500 akshar ka likhein.");
  }

  const appr = await approvedHash(db, o.id);
  const latest = await db
    .prepare(
      `SELECT s.id FROM snapshots s JOIN site_addresses a ON a.snapshot_id = s.id
       WHERE s.order_id = ? AND s.kind='preview' AND a.state='active' AND s.deleted_at IS NULL ORDER BY s.created_at DESC, s.rowid DESC LIMIT 1`,
    )
    .bind(o.id)
    .first<{ id: string }>();
  if (!appr || !latest || latest.id !== appr.snapshot_id)
    return fail(
      "not_allowed",
      "Approval ke baad preview badal gaya. Naya preview aur approval chahiye.",
    );

  const prep = await prepareRender(db, o, deps.render);
  if (!prep.ok) return prep;
  const { manifest, ids, byId, files, hash } = prep.value;
  if (hash !== appr.content_hash)
    return fail(
      "conflict",
      "hash_mismatch: jo approve hua aur jo publish hoga woh alag hai. Naya preview banayein.",
    );
  if (o.access_mode === "password" && !manifest.features.passwordAllowed)
    return fail("validation", "Is template mein password mode allowed nahi hai.");

  const now = deps.now();
  const nowIso = isoUtc(now);
  const expires = endMomentIst(now, o.lifetime_days);

  // Lock: one publish at a time (a stuck one older than 15 minutes may be retaken).
  const lock = await db
    .prepare(
      `INSERT INTO sites (order_id, access_mode, auth_version, expires_at, publish_state, publish_started_at)
       VALUES (?, ?, 0, ?, 'publishing', ?)
       ON CONFLICT(order_id) DO UPDATE SET publish_state='publishing', publish_started_at=excluded.publish_started_at, publish_error=NULL
       WHERE sites.publish_state <> 'publishing' OR sites.publish_started_at < ?`,
    )
    .bind(o.id, o.access_mode, expires, nowIso, isoUtc(new Date(now.getTime() - 15 * 60_000)))
    .run();
  if (!lock.meta.changes)
    return fail("conflict", "Is order ka publish pehle se chal raha hai. Thodi der baad dekhein.");

  const snapshotId = deps.uuid();
  const addressId = deps.uuid();
  const slug = (deps.slug ?? randomSlug)();
  const written: string[] = [];
  const release = async (state: "idle" | "failed", err: string | null) => {
    await db
      .prepare(
        "UPDATE sites SET publish_state=?, publish_started_at=NULL, publish_error=? WHERE order_id=?",
      )
      .bind(state, err, o.id)
      .run();
    await Promise.all(written.map((k) => env.PUBLISHED.delete(k)));
  };

  try {
    const fileList: Pointer["files"] = {};
    const enc = new TextEncoder();
    for (const [path, text] of Object.entries(files)) {
      const bytes = enc.encode(text);
      const key = `snapshots/${snapshotId}/${path}`;
      await env.PUBLISHED.put(key, bytes);
      written.push(key);
      fileList[path] = { key, ct: ctOf(path), bytes: bytes.length };
    }
    for (const id of ids) {
      const m = byId.get(id) as NonNullable<ReturnType<typeof byId.get>>;
      for (const [kind, src] of [
        ["display", m.display_key],
        ["thumb", m.thumb_key],
      ] as const) {
        const obj = await env.PRIVATE.get(src);
        if (!obj) throw new Error("photo_missing");
        const buf = new Uint8Array(await obj.arrayBuffer());
        const path = `m/${id}-${kind}.webp`;
        const key = `snapshots/${snapshotId}/${path}`;
        await env.PUBLISHED.put(key, buf);
        written.push(key);
        fileList[path] = { key, ct: "image/webp", bytes: buf.length };
      }
    }

    let password: string | undefined;
    let pwObj: Pointer["access"]["pw"] | undefined;
    if (o.access_mode === "password") {
      password = (deps.password ?? generatePassword)();
      pwObj = await hashPassword(password);
    }

    const pointer: Pointer = {
      v: 1,
      siteAddressId: addressId,
      state: "live",
      snapshotId,
      templateRef: `${o.tslug}@${o.tversion}`,
      lang: o.lang,
      expiresAt: expires,
      access:
        o.access_mode === "password"
          ? { mode: "password", authVersion: 0, pw: pwObj }
          : { mode: "link", authVersion: 0 },
      files: fileList,
      hosts: [],
      seq: 1,
      updatedAt: nowIso,
      googleVisible: false,
    };
    const put = await writePointer(env.PUBLISHED, slug, pointer, null); // pointer LAST
    if (!put) {
      await release("failed", "pointer_write_failed");
      return fail("conflict", "Link ban nahi paya. Dobara try karein.");
    }
    written.push(pointerKey(slug));

    const out: PublishOut = { slug, version: o.version + 1 };
    const stmts = [
      db
        .prepare(
          `UPDATE orders SET status='live', status_changed_at=?, updated_at=?, version=version+1, revision_open=0, erase_due_at=NULL
           WHERE id=? AND status='approved' AND version=?`,
        )
        .bind(nowIso, nowIso, o.id, o.version),
      db
        .prepare(
          `INSERT INTO snapshots (id, order_id, kind, template_version_id, content_hash, files, created_by, created_at)
           SELECT ?,?,'live',?,?,?,?,? WHERE changes() > 0`,
        )
        .bind(snapshotId, o.id, o.tv_id, hash, JSON.stringify(fileList), staff.id, nowIso),
      db
        .prepare(
          `INSERT INTO site_addresses (id, order_id, kind, slug, state, snapshot_id, expires_at, pointer_seq, pointer_etag, created_at, state_changed_at)
           SELECT ?,?,'live',?,'active',?,?,1,?,?,? WHERE changes() > 0`,
        )
        .bind(addressId, o.id, slug, snapshotId, expires, put.etag, nowIso, nowIso),
      db
        .prepare(
          `UPDATE sites SET access_mode=?, auth_version=0, password_set_at=?, pw_hash=?, expires_at=?, current_address_id=?, publish_state='idle',
             publish_started_at=NULL, publish_error=NULL, unpaid_publish_reason=?, unpaid_publish_by=?
           WHERE order_id=? AND changes() > 0`,
        )
        .bind(
          o.access_mode,
          pwObj ? nowIso : null,
          pwObj ? JSON.stringify(pwObj) : null,
          expires,
          addressId,
          unpaid ? reason : null,
          unpaid ? staff.id : null,
          o.id,
        ),
      db
        .prepare(
          "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,'approved','live',?,?,NULL WHERE changes() > 0",
        )
        .bind(deps.uuid(), o.id, nowIso, staff.id),
      auditStmt(db, {
        id: deps.uuid(),
        at: nowIso,
        staffId: staff.id,
        action: unpaid ? "publish_unpaid" : "publish",
        entityType: "order",
        entityId: o.id,
        detail: unpaid ? { unpaid: true, reason_len: reason.length } : {},
        requestId,
      }),
      // The stored result never holds the password.
      idemStmt(db, scope, input.idempotencyKey, out, nowIso),
    ];
    let res: Changes;
    try {
      res = (await db.batch(stmts)) as Changes;
    } catch {
      const again = await readIdem<PublishOut>(db, scope, input.idempotencyKey);
      if (again) return { ok: true, value: again, replay: true };
      await release("failed", "db_batch_failed");
      return fail("conflict", "Publish poora nahi hua. Dobara try karein.");
    }
    if (!res[0]?.meta?.changes) {
      await release("idle", null);
      return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
    }

    // Best effort: the old preview links stop working now that the real site is live.
    const olds = (
      await db
        .prepare(
          "SELECT id, slug FROM site_addresses WHERE order_id=? AND kind='preview' AND state='active'",
        )
        .bind(o.id)
        .all<{ id: string; slug: string }>()
    ).results;
    for (const old of olds)
      await revokePointer(env.PUBLISHED, old.slug, old.id, nowIso).catch(() => undefined);
    await db
      .prepare(
        "UPDATE site_addresses SET state='revoked', state_changed_at=? WHERE order_id=? AND kind='preview' AND state='active'",
      )
      .bind(nowIso, o.id)
      .run();
    await env.INTAKE_DB.prepare(
      "UPDATE approval_tokens SET revoked_at=? WHERE order_id=? AND revoked_at IS NULL",
    )
      .bind(nowIso, o.id)
      .run()
      .catch(() => undefined);

    return { ok: true, value: { ...out, password } };
  } catch {
    await release("failed", "publish_error").catch(() => undefined);
    return fail(
      "conflict",
      "Publish beech mein ruk gaya. Dobara Publish dabayein, kuch kharab nahi hua.",
    );
  }
}

// ------------------------------------------------------------------ withdraw

export async function withdrawSite(
  env: Pick<Env, "CORE_DB" | "PUBLISHED">,
  staff: Staff,
  input: { orderId: string; expectedVersion: number; note: string; idempotencyKey: string },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ version: number }>> {
  const db = env.CORE_DB;
  const scope = `site.withdraw:${input.orderId}`;
  const prev = await readIdem<{ version: number }>(db, scope, input.idempotencyKey);
  if (prev) return { ok: true, value: prev, replay: true };

  const note = input.note.trim();
  if (!note || note.length > 500)
    return fail("validation", "Withdraw ke liye 1 se 500 akshar ka note likhein.");
  const r = await loadSite(db, input.orderId);
  if (!r) return fail("not_found", "Site nahi mili.");
  if (r.version !== input.expectedVersion)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  if (r.status !== "live" || !r.address_id || !r.slug) return fail("not_allowed", NOT_LIVE_MSG);

  // Pointer FIRST. The database is updated only after the pointer really says "withdrawn".
  const nowIso = isoUtc(deps.now());
  const cur = await readPointer(env.PUBLISHED, r.slug);
  let seq = cur?.pointer?.seq ?? 0;
  let etag = cur?.etag ?? "";
  if (cur?.pointer?.state !== "withdrawn" && cur) {
    const w = await writePointer(
      env.PUBLISHED,
      r.slug,
      minimalPointer({ siteAddressId: r.address_id, seq }, "withdrawn", nowIso, r.expires_at),
      cur.etag,
    );
    if (!w) return fail("conflict", "NOT WITHDRAWN: site abhi bhi chalu hai. Retry dabayein.");
    seq += 1;
    etag = w.etag;
  }

  const out = { version: r.version + 1 };
  const res = (await db
    .batch([
      db
        .prepare(
          "UPDATE orders SET status='withdrawn', status_changed_at=?, updated_at=?, version=version+1, erase_due_at=? WHERE id=? AND status='live' AND version=?",
        )
        .bind(nowIso, nowIso, isoUtc(addDays(new Date(r.expires_at), 30)), r.order_id, r.version),
      db
        .prepare(
          "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,'live','withdrawn',?,?,? WHERE changes() > 0",
        )
        .bind(deps.uuid(), r.order_id, nowIso, staff.id, note),
      db
        .prepare(
          "UPDATE site_addresses SET state='withdrawn', state_changed_at=?, pointer_seq=?, pointer_etag=? WHERE id=? AND changes() > 0",
        )
        .bind(nowIso, seq, etag, r.address_id),
      db
        .prepare("UPDATE sites SET google_visible=0 WHERE order_id=? AND changes() > 0")
        .bind(r.order_id),
      auditStmt(db, {
        id: deps.uuid(),
        at: nowIso,
        staffId: staff.id,
        action: "site.withdraw",
        entityType: "order",
        entityId: r.order_id,
        detail: {},
        requestId,
      }),
      idemStmt(db, scope, input.idempotencyKey, out, nowIso),
    ])
    .catch(() => null)) as Changes | null;
  if (!res || !res[0]?.meta?.changes)
    return fail(
      "conflict",
      "Pointer band ho gaya par database save nahi hua. Retry dabayein (kuch kharab nahi hoga).",
    );
  return { ok: true, value: out };
}

// ------------------------------------------------------------------ reactivate

export async function reactivateSite(
  env: Pick<Env, "CORE_DB" | "PUBLISHED">,
  staff: Staff,
  input: {
    orderId: string;
    expectedVersion: number;
    note: string;
    unpaidReason?: string;
    idempotencyKey: string;
  },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ version: number }>> {
  const db = env.CORE_DB;
  const scope = `site.reactivate:${input.orderId}`;
  const prev = await readIdem<{ version: number }>(db, scope, input.idempotencyKey);
  if (prev) return { ok: true, value: prev, replay: true };
  if (!can(staff.role, "site.reactivate"))
    return fail("not_allowed", "Sirf Owner reactivate kar sakta hai.");

  const note = input.note.trim();
  if (!note || note.length > 500)
    return fail("validation", "Reactivate ke liye 1 se 500 akshar ka note likhein.");
  const r = await loadSite(db, input.orderId);
  if (!r) return fail("not_found", "Site nahi mili.");
  if (r.version !== input.expectedVersion)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  if (r.status !== "withdrawn" || !r.address_id || !r.slug)
    return fail("not_allowed", "Sirf withdrawn site reactivate hoti hai.");

  const now = deps.now();
  const nowIso = isoUtc(now);
  if (r.expires_at <= nowIso)
    return fail("conflict", "Site ki end date nikal chuki hai. Renew karein.");
  const appr = await approvedHash(db, r.order_id);
  if (!appr || !r.snap_hash || r.snap_deleted || r.snap_hash !== appr.content_hash)
    return fail(
      "conflict",
      "Approved snapshot nahi mila ya badal gaya hai. Reactivate nahi ho sakta.",
    );
  const reason = (input.unpaidReason ?? "").trim();
  const unpaid = r.payment_status !== "paid";
  if (unpaid && (reason.length < 10 || reason.length > 500))
    return fail("validation", "Payment paid nahi hai: 10 se 500 akshar ka reason likhein.");

  const cur = await readPointer(env.PUBLISHED, r.slug);
  const seq = (cur?.pointer?.seq ?? 0) + 1;
  const w = await writePointer(
    env.PUBLISHED,
    r.slug,
    livePointer(r, r.address_id, seq, r.expires_at, nowIso, { googleVisible: false }),
    cur ? cur.etag : null,
  );
  if (!w) return fail("conflict", "Reactivate nahi ho paya. Retry dabayein.");

  const out = { version: r.version + 1 };
  const res = (await db
    .batch([
      db
        .prepare(
          "UPDATE orders SET status='live', status_changed_at=?, updated_at=?, version=version+1, erase_due_at=NULL WHERE id=? AND status='withdrawn' AND version=?",
        )
        .bind(nowIso, nowIso, r.order_id, r.version),
      db
        .prepare(
          "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,'withdrawn','live',?,?,? WHERE changes() > 0",
        )
        .bind(deps.uuid(), r.order_id, nowIso, staff.id, note),
      db
        .prepare(
          "UPDATE site_addresses SET state='active', state_changed_at=?, pointer_seq=?, pointer_etag=? WHERE id=? AND changes() > 0",
        )
        .bind(nowIso, seq, w.etag, r.address_id),
      unpaid
        ? db
            .prepare(
              "UPDATE sites SET unpaid_publish_reason=?, unpaid_publish_by=? WHERE order_id=? AND changes() > 0",
            )
            .bind(reason, staff.id, r.order_id)
        : db
            .prepare("UPDATE sites SET google_visible=0 WHERE order_id=? AND changes() > 0")
            .bind(r.order_id),
      auditStmt(db, {
        id: deps.uuid(),
        at: nowIso,
        staffId: staff.id,
        action: unpaid ? "site.reactivate_unpaid" : "site.reactivate",
        entityType: "order",
        entityId: r.order_id,
        detail: {},
        requestId,
      }),
      idemStmt(db, scope, input.idempotencyKey, out, nowIso),
    ])
    .catch(() => null)) as Changes | null;
  if (!res || !res[0]?.meta?.changes)
    return fail("conflict", "Pointer chalu ho gaya par database save nahi hua. Retry dabayein.");
  return { ok: true, value: out };
}

// ------------------------------------------------------------------ renew / extend

export const REASON_CODES = ["paid_renewal", "goodwill", "correction"] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

export async function renewSite(
  env: Pick<Env, "CORE_DB" | "PUBLISHED">,
  staff: Staff,
  input: {
    orderId: string;
    expectedVersion: number;
    days: number;
    reasonCode: ReasonCode;
    priceAmountInr?: number | null;
    note?: string;
    idempotencyKey: string;
  },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ expiresAt: string; version: number }>> {
  const db = env.CORE_DB;
  const scope = `site.renew:${input.orderId}`;
  const prev = await readIdem<{ expiresAt: string; version: number }>(
    db,
    scope,
    input.idempotencyKey,
  );
  if (prev) return { ok: true, value: prev, replay: true };

  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 3650)
    return fail("validation", "Din 1 se 3650 ke beech hone chahiye.");
  if (!REASON_CODES.includes(input.reasonCode)) return fail("validation", "Reason code chuniye.");
  const price = input.priceAmountInr ?? null;
  if (
    input.reasonCode === "paid_renewal" &&
    (price === null || !Number.isInteger(price) || price < 0)
  )
    return fail("validation", "Paid renewal ke liye price likhein.");
  const note = (input.note ?? "").trim();
  if (note.length > 500) return fail("validation", "Note 500 akshar se chhota rakhein.");

  const r = await loadSite(db, input.orderId);
  if (!r) return fail("not_found", "Site nahi mili.");
  if (r.version !== input.expectedVersion)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  if ((r.status !== "live" && r.status !== "expired") || !r.address_id || !r.slug)
    return fail("not_allowed", "Sirf live ya expired site renew hoti hai.");

  const now = deps.now();
  const nowIso = isoUtc(now);
  const end = new Date(r.expires_at);
  const afterEnd = r.status === "expired" || now.getTime() >= end.getTime();
  if (afterEnd && now.getTime() > end.getTime() + 30 * DAY)
    return fail("conflict", "30 din nikal chuke hain. Data hat chuka hai: naya order banayein.");
  if ((afterEnd || input.reasonCode !== "paid_renewal") && !note)
    return fail("validation", "Is renew ke liye note likhna zaroori hai.");

  const newEnd = endMomentIst(new Date(Math.max(now.getTime(), end.getTime())), input.days);
  const cur = await readPointer(env.PUBLISHED, r.slug);
  const seq = (cur?.pointer?.seq ?? 0) + 1;
  const w = await writePointer(
    env.PUBLISHED,
    r.slug,
    livePointer(r, r.address_id, seq, newEnd, nowIso),
    cur ? cur.etag : null,
  );
  if (!w) return fail("conflict", "Renew nahi ho paya. Retry dabayein.");

  const out = { expiresAt: newEnd, version: r.version + 1 };
  const wasExpired = r.status === "expired";
  const res = (await db
    .batch([
      db
        .prepare(
          `UPDATE orders SET status='live', status_changed_at=CASE WHEN status='live' THEN status_changed_at ELSE ? END, updated_at=?, version=version+1, erase_due_at=NULL
           WHERE id=? AND status IN ('live','expired') AND version=?`,
        )
        .bind(nowIso, nowIso, r.order_id, r.version),
      db
        .prepare(
          "UPDATE sites SET expires_at=?, renewals=renewals+1 WHERE order_id=? AND changes() > 0",
        )
        .bind(newEnd, r.order_id),
      db
        .prepare(
          "UPDATE site_addresses SET state='active', expires_at=?, state_changed_at=?, pointer_seq=?, pointer_etag=? WHERE id=? AND changes() > 0",
        )
        .bind(newEnd, nowIso, seq, w.etag, r.address_id),
      db
        .prepare(
          `INSERT INTO site_extensions (id, order_id, kind, days_added, old_expires_at, new_expires_at, reason_code, price_amount_inr, note, staff_id, at)
           SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE changes() > 0`,
        )
        .bind(
          deps.uuid(),
          r.order_id,
          afterEnd ? "renewal_after_expiry" : "extension",
          input.days,
          r.expires_at,
          newEnd,
          input.reasonCode,
          input.reasonCode === "paid_renewal" ? price : null,
          note || null,
          staff.id,
          nowIso,
        ),
      wasExpired
        ? db
            .prepare(
              "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,'expired','live',?,?,? WHERE changes() > 0",
            )
            .bind(deps.uuid(), r.order_id, nowIso, staff.id, note || null)
        : db.prepare("SELECT 1 WHERE changes() > 0"),
      auditStmt(db, {
        id: deps.uuid(),
        at: nowIso,
        staffId: staff.id,
        action: "site.renew",
        entityType: "order",
        entityId: r.order_id,
        detail: { reason_code: input.reasonCode, days: input.days },
        requestId,
      }),
      idemStmt(db, scope, input.idempotencyKey, out, nowIso),
    ])
    .catch(() => null)) as Changes | null;
  if (!res || !res[0]?.meta?.changes)
    return fail("conflict", "Pointer badal gaya par database save nahi hua. Retry dabayein.");
  return { ok: true, value: out };
}

// ------------------------------------------------------------------ revoke link

export async function revokeLink(
  env: Pick<Env, "CORE_DB" | "PUBLISHED">,
  staff: Staff,
  input: { orderId: string; idempotencyKey: string },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid" | "slug">,
): Promise<Result<{ slug: string }>> {
  const db = env.CORE_DB;
  const scope = `site.revoke:${input.orderId}`;
  const prev = await readIdem<{ slug: string }>(db, scope, input.idempotencyKey);
  if (prev) return { ok: true, value: prev, replay: true };
  const r = await loadSite(db, input.orderId);
  if (!r) return fail("not_found", "Site nahi mili.");
  if (r.status !== "live" || !r.address_id || !r.slug || !r.snapshot_id)
    return fail("not_allowed", NOT_LIVE_MSG);

  const nowIso = isoUtc(deps.now());
  const newSlug = (deps.slug ?? randomSlug)();
  const newAddr = deps.uuid();
  // (1) new pointer for the new slug
  const created = await writePointer(
    env.PUBLISHED,
    newSlug,
    livePointer(r, newAddr, 1, r.expires_at, nowIso),
    null,
  );
  if (!created) return fail("conflict", "Naya link ban nahi paya. Retry dabayein.");
  // (2) old pointer overwritten as revoked
  const old = await readPointer(env.PUBLISHED, r.slug);
  if (old) {
    const w = await writePointer(
      env.PUBLISHED,
      r.slug,
      minimalPointer(
        { siteAddressId: r.address_id, seq: old.pointer?.seq ?? 0 },
        "revoked",
        nowIso,
        r.expires_at,
      ),
      old.etag,
    );
    if (!w) return fail("conflict", "PURANA LINK ABHI BHI CHALU HAI. Retry dabayein.");
  }
  // (3) database
  const out = { slug: newSlug };
  const res = (await db
    .batch([
      db
        .prepare(
          `INSERT INTO site_addresses (id, order_id, kind, slug, state, snapshot_id, expires_at, pointer_seq, pointer_etag, created_at, state_changed_at)
           SELECT ?,?,'live',?,'active',?,?,1,?,?,? WHERE EXISTS (SELECT 1 FROM sites WHERE order_id=? AND current_address_id=?)`,
        )
        .bind(
          newAddr,
          r.order_id,
          newSlug,
          r.snapshot_id,
          r.expires_at,
          created.etag,
          nowIso,
          nowIso,
          r.order_id,
          r.address_id,
        ),
      db
        .prepare(
          "UPDATE sites SET current_address_id=? WHERE order_id=? AND current_address_id=? AND changes() > 0",
        )
        .bind(newAddr, r.order_id, r.address_id),
      db
        .prepare(
          "UPDATE site_addresses SET state='revoked', state_changed_at=? WHERE id=? AND changes() > 0",
        )
        .bind(nowIso, r.address_id),
      auditStmt(db, {
        id: deps.uuid(),
        at: nowIso,
        staffId: staff.id,
        action: "site.revoke_link",
        entityType: "order",
        entityId: r.order_id,
        detail: {},
        requestId,
      }),
      idemStmt(db, scope, input.idempotencyKey, out, nowIso),
    ])
    .catch(() => null)) as Changes | null;
  if (!res || !res[0]?.meta?.changes)
    return fail("conflict", "Database save nahi hua. Retry dabayein.");
  return { ok: true, value: out };
}

// ------------------------------------------------------------------ reset password

export async function resetPassword(
  env: Pick<Env, "CORE_DB" | "PUBLISHED">,
  staff: Staff,
  input: { orderId: string; idempotencyKey: string },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid" | "password">,
): Promise<Result<{ password: string; authVersion: number }>> {
  const db = env.CORE_DB;
  const r = await loadSite(db, input.orderId);
  if (!r) return fail("not_found", "Site nahi mili.");
  if (r.status !== "live" || !r.address_id || !r.slug) return fail("not_allowed", NOT_LIVE_MSG);
  if (r.access_mode !== "password") return fail("validation", "Yeh site password wali nahi hai.");

  // A repeated click with the same key must not create a second password.
  const scope = `site.reset_password:${input.orderId}`;
  const done = await db
    .prepare("SELECT 1 AS x FROM idempotency_keys WHERE scope=? AND key=?")
    .bind(scope, input.idempotencyKey)
    .first();
  if (done)
    return fail(
      "conflict",
      "Yeh reset ho chuka hai. Password sirf ek baar dikhta hai; naya reset karein.",
    );

  const nowIso = isoUtc(deps.now());
  const password = (deps.password ?? generatePassword)();
  const pw = await hashPassword(password);
  const authVersion = r.auth_version + 1;
  const cur = await readPointer(env.PUBLISHED, r.slug);
  const seq = (cur?.pointer?.seq ?? 0) + 1;
  const w = await writePointer(
    env.PUBLISHED,
    r.slug,
    livePointer(r, r.address_id, seq, r.expires_at, nowIso, { authVersion, pw }),
    cur ? cur.etag : null,
  );
  if (!w) return fail("conflict", "Reset nahi ho paya. Retry dabayein.");

  const res = (await db
    .batch([
      db
        .prepare(
          "UPDATE sites SET auth_version=?, pw_hash=?, password_set_at=? WHERE order_id=? AND auth_version=?",
        )
        .bind(authVersion, JSON.stringify(pw), nowIso, r.order_id, r.auth_version),
      db
        .prepare(
          "UPDATE site_addresses SET pointer_seq=?, pointer_etag=? WHERE id=? AND changes() > 0",
        )
        .bind(seq, w.etag, r.address_id),
      auditStmt(db, {
        id: deps.uuid(),
        at: nowIso,
        staffId: staff.id,
        action: "site.reset_password",
        entityType: "order",
        entityId: r.order_id,
        detail: {},
        requestId,
      }),
      idemStmt(db, scope, input.idempotencyKey, { authVersion }, nowIso),
    ])
    .catch(() => null)) as Changes | null;
  if (!res || !res[0]?.meta?.changes)
    return fail("conflict", "Pointer badal gaya par database save nahi hua. Dobara reset karein.");
  return { ok: true, value: { password, authVersion } };
}

// ------------------------------------------------------------------ Google visibility (ADR-A11)

export const CONSENT_HOW = ["whatsapp", "written", "other"] as const;

export async function setGoogleVisibility(
  env: Pick<Env, "CORE_DB" | "PUBLISHED">,
  staff: Staff,
  input: {
    orderId: string;
    on: boolean;
    note?: string;
    consentOn?: string;
    consentHow?: string;
    idempotencyKey: string;
  },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ on: boolean }>> {
  const db = env.CORE_DB;
  const scope = `site.google:${input.orderId}`;
  const prev = await readIdem<{ on: boolean }>(db, scope, input.idempotencyKey);
  if (prev) return { ok: true, value: prev, replay: true };
  if (!can(staff.role, "site.googleVisibility"))
    return fail("not_allowed", "Sirf Owner Google visibility badal sakta hai.");

  const r = await loadSite(db, input.orderId);
  if (!r) return fail("not_found", "Site nahi mili.");
  if (r.status !== "live" || !r.address_id || !r.slug) return fail("not_allowed", NOT_LIVE_MSG);

  const now = deps.now();
  const nowIso = isoUtc(now);
  const note = (input.note ?? "").trim();
  if (input.on) {
    if (r.access_mode === "password")
      return fail("validation", "Password wali site Google par nahi dikh sakti.");
    if (note.length < 10 || note.length > 500)
      return fail(
        "validation",
        "Note 10 se 500 akshar ka likhein: customer ne kahan aur kab haan kaha.",
      );
    if (!input.consentHow || !(CONSENT_HOW as readonly string[]).includes(input.consentHow))
      return fail("validation", "Customer ne kaise haan kaha, chuniye.");
    const d = input.consentOn ?? "";
    const real =
      /^\d{4}-\d{2}-\d{2}$/.test(d) &&
      !Number.isNaN(new Date(`${d}T00:00:00Z`).getTime()) &&
      new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
    const todayIst = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
    if (!real) return fail("validation", "Consent ki date sahi nahi hai.");
    if (d > todayIst) return fail("validation", "Consent ki date aane wale din ki nahi ho sakti.");
  }

  const cur = await readPointer(env.PUBLISHED, r.slug);
  const seq = (cur?.pointer?.seq ?? 0) + 1;
  const w = await writePointer(
    env.PUBLISHED,
    r.slug,
    livePointer(r, r.address_id, seq, r.expires_at, nowIso, { googleVisible: input.on }),
    cur ? cur.etag : null,
  );
  if (!w) return fail("conflict", "Badlav nahi ho paya. Retry dabayein.");

  const out = { on: input.on };
  const res = (await db
    .batch([
      input.on
        ? db
            .prepare(
              `UPDATE sites SET google_visible=1, google_visible_note=?, google_visible_at=?, google_visible_by=?, google_consent_on=?, google_consent_how=?
               WHERE order_id=? AND current_address_id=?`,
            )
            .bind(
              note,
              nowIso,
              staff.id,
              input.consentOn ?? null,
              input.consentHow ?? null,
              r.order_id,
              r.address_id,
            )
        : db
            .prepare(
              "UPDATE sites SET google_visible=0, google_visible_at=?, google_visible_by=? WHERE order_id=? AND current_address_id=?",
            )
            .bind(nowIso, staff.id, r.order_id, r.address_id),
      db
        .prepare(
          "UPDATE site_addresses SET pointer_seq=?, pointer_etag=? WHERE id=? AND changes() > 0",
        )
        .bind(seq, w.etag, r.address_id),
      auditStmt(db, {
        id: deps.uuid(),
        at: nowIso,
        staffId: staff.id,
        action: input.on ? "site.google_on" : "site.google_off",
        entityType: "order",
        entityId: r.order_id,
        detail: input.on ? { how: input.consentHow ?? "", on: input.consentOn ?? "" } : {},
        requestId,
      }),
      idemStmt(db, scope, input.idempotencyKey, out, nowIso),
    ])
    .catch(() => null)) as Changes | null;
  if (!res || !res[0]?.meta?.changes)
    return fail("conflict", "Pointer badal gaya par database save nahi hua. Retry dabayein.");
  return { ok: true, value: out };
}

export type { PointerParsed };
