import {
  checkTransition,
  manifestToZod,
  needsNote,
  normalizeIndiaPhone,
  type OrderStatus,
  type Role,
  type TemplateManifest,
} from "@utsav/shared";
import type { Deps, Staff } from "../env";
import { auditStmt, idemStmt, readIdem } from "../lib/audit";
import { addDays, isoUtc } from "../lib/time";
import { withMedia } from "./order-media";

export type Result<T> =
  | { ok: true; value: T; replay?: boolean }
  | {
      ok: false;
      code: "validation" | "not_found" | "conflict" | "not_allowed" | "duplicate_warning";
      message: string;
    };

const fail = (
  code: Extract<Result<never>, { ok: false }>["code"],
  message: string,
): Result<never> => ({
  ok: false,
  code,
  message,
});

const CONSENT_TEXT_VERSION = "staff-note-1";

async function resolveTemplateVersion(db: D1Database, slug: string) {
  return db
    .prepare(
      `SELECT tv.id AS id FROM template_versions tv JOIN templates t ON t.id = tv.template_id
       WHERE t.slug = ? AND t.status = 'active' AND tv.status = 'released'
       ORDER BY tv.released_at DESC, tv.version DESC LIMIT 1`,
    )
    .bind(slug)
    .first<{ id: string }>();
}

export interface NewOrderInput {
  name: string;
  phone: string;
  templateSlug: string;
  lang: "en" | "hi";
  lifetimeDays: number;
  priceAmountInr: number | null;
  source: "web_form" | "whatsapp" | "phone";
  /** Only for source "web_form" imports. */
  sourceRef?: string;
  /** Staff note that proves consent (WhatsApp/phone). Required unless imported from the web form. */
  consentNote?: string;
  consentChannel: "web_form" | "whatsapp_note" | "phone_note";
  consentGivenAt?: string;
  ackDuplicate?: boolean;
  idempotencyKey: string;
}

function validateNew(i: NewOrderInput): string | null {
  if (!i.name.trim() || i.name.trim().length > 80) return "Name 1 se 80 akshar ka hona chahiye.";
  if (!normalizeIndiaPhone(i.phone)) return "Phone number sahi nahi hai.";
  if (!Number.isInteger(i.lifetimeDays) || i.lifetimeDays < 1 || i.lifetimeDays > 3650)
    return "Din 1 se 3650 ke beech hone chahiye.";
  if (i.priceAmountInr !== null && (!Number.isInteger(i.priceAmountInr) || i.priceAmountInr < 0))
    return "Price sahi nahi hai.";
  if (i.consentChannel !== "web_form" && !(i.consentNote && i.consentNote.trim().length > 0))
    return "Consent ka note likhna zaroori hai (customer ne kab/kaise haan kaha).";
  if (i.consentNote && i.consentNote.length > 500) return "Note 500 akshar se chhota rakhein.";
  return null;
}

/** Creates customer (if new) + order + history + consent + audit + idempotency in ONE batch. */
export async function createOrder(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: NewOrderInput,
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ orderId: string; refCode: string }>> {
  const db = env.CORE_DB;
  const scope = `order.create:${staff.id}`;

  const prev = await readIdem<{ orderId: string; refCode: string }>(
    db,
    scope,
    input.idempotencyKey,
  );
  if (prev) return { ok: true, value: prev, replay: true };

  const bad = validateNew(input);
  if (bad) return fail("validation", bad);
  const phone = normalizeIndiaPhone(input.phone) as string;

  if (input.sourceRef) {
    const existing = await db
      .prepare("SELECT id, ref_code FROM orders WHERE source_ref = ?")
      .bind(input.sourceRef)
      .first<{ id: string; ref_code: string }>();
    if (existing)
      return {
        ok: true,
        value: { orderId: existing.id, refCode: existing.ref_code },
        replay: true,
      };
  }

  const tv = await resolveTemplateVersion(db, input.templateSlug);
  if (!tv) return fail("validation", "Template chuniye (active template nahi mila).");

  const cust = await db
    .prepare("SELECT id FROM customers WHERE phone_e164 = ? AND erased_at IS NULL LIMIT 1")
    .bind(phone)
    .first<{ id: string }>();

  if (cust && !input.ackDuplicate) {
    const open = await db
      .prepare(
        `SELECT ref_code FROM orders WHERE customer_id = ?
         AND status IN ('new','collecting','building','in_preview','approved','live') LIMIT 1`,
      )
      .bind(cust.id)
      .first<{ ref_code: string }>();
    if (open)
      return fail(
        "duplicate_warning",
        `Is number ka order ${open.ref_code} pehle se khula hai. Phir bhi naya banana hai to tick karein.`,
      );
  }

  const now = isoUtc(deps.now());
  const orderId = deps.uuid();
  const customerId = cust?.id ?? deps.uuid();
  const result = { orderId, refCode: "" };
  const stmts = [];

  if (!cust) {
    stmts.push(
      db
        .prepare(
          "INSERT INTO customers (id, name, phone_e164, created_at, updated_at) VALUES (?,?,?,?,?)",
        )
        .bind(customerId, input.name.trim(), phone, now, now),
    );
  }
  stmts.push(db.prepare("INSERT OR IGNORE INTO counters (name, value) VALUES ('order', 1040)"));
  stmts.push(db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'order'"));
  stmts.push(
    db
      .prepare(
        `INSERT INTO orders (id, ref_code, customer_id, source, source_ref, template_version_id, lang, status,
           status_changed_at, lifetime_days, price_amount_inr, created_by, created_at, updated_at)
         SELECT ?, 'DC-' || (SELECT value FROM counters WHERE name = 'order'), ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, ?
         WHERE changes() > 0`,
      )
      .bind(
        orderId,
        customerId,
        input.source,
        input.sourceRef ?? null,
        tv.id,
        input.lang,
        now,
        input.lifetimeDays,
        input.priceAmountInr,
        staff.id,
        now,
        now,
      ),
  );
  stmts.push(
    db
      .prepare(
        `INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note)
         SELECT ?, ?, NULL, 'new', ?, ?, NULL WHERE changes() > 0`,
      )
      .bind(deps.uuid(), orderId, now, staff.id),
  );
  stmts.push(
    db
      .prepare(
        `INSERT INTO consents (id, subject_type, subject_id, text_version, channel, evidence_note, given_at)
         SELECT ?, 'order', ?, ?, ?, ?, ? WHERE changes() > 0`,
      )
      .bind(
        deps.uuid(),
        orderId,
        CONSENT_TEXT_VERSION,
        input.consentChannel,
        input.consentNote?.trim() ?? null,
        input.consentGivenAt ?? now,
      ),
  );
  stmts.push(
    auditStmt(db, {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "order.create",
      entityType: "order",
      entityId: orderId,
      detail: { source: input.source },
      requestId,
    }),
  );
  // The result (with the real ref code) is stored by a final statement that reads it back.
  stmts.push(
    db
      .prepare(
        `INSERT INTO idempotency_keys (scope, key, result, created_at)
         SELECT ?, ?, json_object('orderId', id, 'refCode', ref_code), ? FROM orders WHERE id = ? AND changes() > 0`,
      )
      .bind(scope, input.idempotencyKey, now, orderId),
  );

  try {
    await db.batch(stmts);
  } catch {
    // Double click or a race: the idempotency key or source_ref already exists.
    const again = await readIdem<{ orderId: string; refCode: string }>(
      db,
      scope,
      input.idempotencyKey,
    );
    if (again) return { ok: true, value: again, replay: true };
    if (input.sourceRef) {
      const ex = await db
        .prepare("SELECT id, ref_code FROM orders WHERE source_ref = ?")
        .bind(input.sourceRef)
        .first<{ id: string; ref_code: string }>();
      if (ex) return { ok: true, value: { orderId: ex.id, refCode: ex.ref_code }, replay: true };
    }
    return fail("conflict", "Order nahi ban paya. Dobara try karein.");
  }
  const row = await db
    .prepare("SELECT ref_code FROM orders WHERE id = ?")
    .bind(orderId)
    .first<{ ref_code: string }>();
  result.refCode = row?.ref_code ?? "";
  return { ok: true, value: result };
}

/** Imports one web-form enquiry. Safe to click twice: orders.source_ref is UNIQUE. */
export async function importEnquiry(
  env: { CORE_DB: D1Database; INTAKE_DB: D1Database },
  staff: Staff,
  input: {
    enquiryId: string;
    templateSlug?: string;
    lang: "en" | "hi";
    lifetimeDays: number;
    priceAmountInr: number | null;
    idempotencyKey: string;
    ackDuplicate?: boolean;
  },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ orderId: string; refCode: string }>> {
  const enq = await env.INTAKE_DB.prepare(
    "SELECT id, ref_code, name, phone_e164, template_slug, consent_at, status FROM enquiries WHERE id = ?",
  )
    .bind(input.enquiryId)
    .first<{
      id: string;
      ref_code: string;
      name: string;
      phone_e164: string;
      template_slug: string;
      consent_at: string;
      status: string;
    }>();
  if (!enq) return fail("not_found", "Enquiry nahi mili.");
  if (enq.status === "dismissed") return fail("validation", "Yeh enquiry dismiss ho chuki hai.");
  if (enq.status === "imported") {
    // Already imported (double click, or a second tab): return the SAME order. The enquiry is blanked now,
    // so we must not try to build a new order from it.
    const done = await env.CORE_DB.prepare("SELECT id, ref_code FROM orders WHERE source_ref = ?")
      .bind(enq.id)
      .first<{ id: string; ref_code: string }>();
    if (done)
      return { ok: true, value: { orderId: done.id, refCode: done.ref_code }, replay: true };
  }

  const slug = enq.template_slug === "general" ? input.templateSlug : enq.template_slug;
  if (!slug || slug === "general")
    return fail("validation", "Is enquiry ke liye template chuniye.");

  const res = await createOrder(
    env,
    staff,
    {
      name: enq.name,
      phone: enq.phone_e164,
      templateSlug: slug,
      lang: input.lang,
      lifetimeDays: input.lifetimeDays,
      priceAmountInr: input.priceAmountInr,
      source: "web_form",
      sourceRef: enq.id,
      consentChannel: "web_form",
      consentGivenAt: enq.consent_at,
      ackDuplicate: input.ackDuplicate,
      idempotencyKey: input.idempotencyKey,
    },
    requestId,
    deps,
  );
  if (!res.ok) return res;

  // Personal fields are blanked once they live in core_db (Design 4.5). Safe to repeat.
  await env.INTAKE_DB.prepare(
    "UPDATE enquiries SET status='imported', imported_order_ref=?, name='', phone_e164='', message=NULL WHERE id=?",
  )
    .bind(res.value.refCode, enq.id)
    .run();
  return res;
}

export async function dismissEnquiry(
  env: { CORE_DB: D1Database; INTAKE_DB: D1Database },
  staff: Staff,
  enquiryId: string,
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<null>> {
  const r = await env.INTAKE_DB.prepare(
    "UPDATE enquiries SET status='dismissed', name='', phone_e164='', message=NULL WHERE id=? AND status='new'",
  )
    .bind(enquiryId)
    .run();
  if (!r.meta.changes)
    return fail("not_found", "Enquiry nahi mili ya pehle hi handle ho chuki hai.");
  await env.CORE_DB.prepare(
    "INSERT INTO audit_log (id, at, staff_id, action, entity_type, entity_id, detail, request_id) VALUES (?,?,?,?,?,?,?,?)",
  )
    .bind(
      deps.uuid(),
      isoUtc(deps.now()),
      staff.id,
      "enquiry.dismiss",
      "enquiry",
      enquiryId,
      "{}",
      requestId,
    )
    .run();
  return { ok: true, value: null };
}

interface OrderRow {
  id: string;
  status: OrderStatus;
  version: number;
  data: string;
  template_version_id: string;
}

export async function transitionOrder(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: {
    orderId: string;
    to: OrderStatus;
    expectedVersion: number;
    note?: string;
    idempotencyKey: string;
  },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ status: OrderStatus; version: number }>> {
  const db = env.CORE_DB;
  const scope = `order.transition:${input.orderId}`;
  const prev = await readIdem<{ status: OrderStatus; version: number }>(
    db,
    scope,
    input.idempotencyKey,
  );
  if (prev) return { ok: true, value: prev, replay: true };

  const order = await db
    .prepare("SELECT id, status, version, data, template_version_id FROM orders WHERE id = ?")
    .bind(input.orderId)
    .first<OrderRow>();
  if (!order) return fail("not_found", "Order nahi mila.");
  if (order.version !== input.expectedVersion)
    return fail(
      "conflict",
      "Yeh order kisi aur ne badal diya hai. Page reload karke dobara dekhein.",
    );

  const chk = checkTransition(order.status, input.to, staff.role as Role);
  if (!chk.ok)
    return fail(
      "not_allowed",
      chk.reason === "role_not_allowed"
        ? "Is badlav ki permission aapko nahi hai."
        : "Yeh badlav allowed nahi hai.",
    );

  // Part A handles only these moves. The rest belong to Part B (preview, approval, publish, withdraw...).
  const partA: Array<[OrderStatus, OrderStatus]> = [
    ["new", "collecting"],
    ["collecting", "building"],
    ["in_preview", "building"],
    ["approved", "building"],
    ["new", "cancelled"],
    ["collecting", "cancelled"],
    ["building", "cancelled"],
    ["in_preview", "cancelled"],
    ["approved", "cancelled"],
  ];
  if (!partA.some(([f, t]) => f === order.status && t === input.to))
    return fail("not_allowed", "Yeh badlav is screen se nahi hota (agle bhag me aayega).");

  const note = input.note?.trim() ?? "";
  if (needsNote(order.status, input.to) && !note)
    return fail("validation", "Is badlav ke liye note likhna zaroori hai.");
  if (note.length > 500) return fail("validation", "Note 500 akshar se chhota rakhein.");

  const now = deps.now();
  const nowIso = isoUtc(now);
  let clockSql = "";
  const clockArgs: Array<string | null> = [];

  if (input.to === "building") {
    if (order.status === "collecting") {
      const tv = await db
        .prepare("SELECT manifest FROM template_versions WHERE id = ?")
        .bind(order.template_version_id)
        .first<{ manifest: string }>();
      if (!tv) return fail("validation", "Template version nahi mili.");
      const manifest = JSON.parse(tv.manifest) as TemplateManifest;
      const withPhotos = await withMedia(
        db,
        order.id,
        manifest,
        JSON.parse(order.data) as Record<string, unknown>,
      );
      const parsed = manifestToZod(manifest).safeParse(withPhotos);
      if (!parsed.success)
        return fail(
          "validation",
          describeProblems(
            manifest,
            withPhotos,
            parsed.error.issues,
            true,
          ),
        );
      const ready = await db
        .prepare("SELECT COUNT(*) AS n FROM media WHERE order_id = ? AND status = 'ready'")
        .bind(order.id)
        .first<{ n: number }>();
      if ((ready?.n ?? 0) < manifest.media.photoMin)
        return fail(
          "validation",
          `Kam se kam ${manifest.media.photoMin} photo ready honi chahiye.`,
        );
      clockSql = ", clock_started_at = ?, clock_kind = ?";
      clockArgs.push(nowIso, "first_delivery");
    } else {
      clockSql = ", clock_started_at = ?, clock_kind = ?";
      clockArgs.push(nowIso, "change");
    }
  }
  if (input.to === "cancelled") {
    clockSql += ", erase_due_at = ?";
    clockArgs.push(isoUtc(addDays(now, 30)));
  }

  const newVersion = order.version + 1;
  const out = { status: input.to, version: newVersion };
  const stmts = [
    db
      .prepare(
        `UPDATE orders SET status = ?, status_changed_at = ?, updated_at = ?, version = version + 1${clockSql}
         WHERE id = ? AND status = ? AND version = ?`,
      )
      .bind(input.to, nowIso, nowIso, ...clockArgs, order.id, order.status, order.version),
    db
      .prepare(
        `INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0`,
      )
      .bind(deps.uuid(), order.id, order.status, input.to, nowIso, staff.id, note || null),
    auditStmt(db, {
      id: deps.uuid(),
      at: nowIso,
      staffId: staff.id,
      action: "order.transition",
      entityType: "order",
      entityId: order.id,
      detail: { from: order.status, to: input.to },
      requestId,
    }),
    idemStmt(db, scope, input.idempotencyKey, out, nowIso),
  ];
  let res: Array<{ meta?: { changes?: number } }>;
  try {
    res = (await db.batch(stmts)) as typeof res;
  } catch {
    const again = await readIdem<{ status: OrderStatus; version: number }>(
      db,
      scope,
      input.idempotencyKey,
    );
    if (again) return { ok: true, value: again, replay: true };
    return fail("conflict", "Badlav nahi ho paya. Dobara try karein.");
  }
  if (!res[0]?.meta?.changes)
    return fail(
      "conflict",
      "Yeh order kisi aur ne badal diya hai. Page reload karke dobara dekhein.",
    );
  return { ok: true, value: out };
}

/** Saves the order details (the manifest fields). Version-checked. Partial data is allowed here; full check happens at collecting -> building. */
export async function saveDetails(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: {
    orderId: string;
    expectedVersion: number;
    data: Record<string, unknown>;
    clearKeys?: string[];
    lifetimeDays?: number;
    priceAmountInr?: number | null;
    idempotencyKey: string;
  },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ version: number }>> {
  const db = env.CORE_DB;
  const scope = `order.details:${input.orderId}`;
  const prev = await readIdem<{ version: number }>(db, scope, input.idempotencyKey);
  if (prev) return { ok: true, value: prev, replay: true };

  const order = await db
    .prepare("SELECT id, status, version, template_version_id, data FROM orders WHERE id = ?")
    .bind(input.orderId)
    .first<{
      id: string;
      status: OrderStatus;
      version: number;
      template_version_id: string;
      data: string;
    }>();
  if (!order) return fail("not_found", "Order nahi mila.");
  if (!["new", "collecting", "building", "in_preview"].includes(order.status))
    return fail("not_allowed", "Is status me details badli nahi ja sakti.");
  if (order.version !== input.expectedVersion)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");

  const tv = await db
    .prepare("SELECT manifest FROM template_versions WHERE id = ?")
    .bind(order.template_version_id)
    .first<{ manifest: string }>();
  if (!tv) return fail("validation", "Template version nahi mili.");
  const manifest = JSON.parse(tv.manifest) as TemplateManifest;
  // Partial check: every given key must be valid; missing required fields are allowed until the build step.
  // Merge over what is saved (photo fields are not on this form and must survive), then drop cleared keys.
  const merged: Record<string, unknown> = {
    ...(JSON.parse(order.data) as Record<string, unknown>),
    ...input.data,
  };
  for (const k of input.clearKeys ?? []) delete merged[k];
  const parsed = manifestToZod(manifest).partial().safeParse(merged);
  if (!parsed.success)
    return fail("validation", describeProblems(manifest, merged, parsed.error.issues, false));

  const lifetime = input.lifetimeDays;
  if (lifetime !== undefined && (!Number.isInteger(lifetime) || lifetime < 1 || lifetime > 3650))
    return fail("validation", "Din 1 se 3650 ke beech hone chahiye.");
  const price = input.priceAmountInr;
  if (price != null && (!Number.isInteger(price) || price < 0))
    return fail("validation", "Price sahi nahi hai.");

  const now = isoUtc(deps.now());
  const out = { version: order.version + 1 };
  const stmts = [
    db
      .prepare(
        `UPDATE orders SET data = ?, lifetime_days = COALESCE(?, lifetime_days),
           price_amount_inr = CASE WHEN ? = 1 THEN ? ELSE price_amount_inr END,
           updated_at = ?, version = version + 1
         WHERE id = ? AND status = ? AND version = ?`,
      )
      .bind(
        JSON.stringify(parsed.data),
        lifetime ?? null,
        price === undefined ? 0 : 1,
        price ?? null,
        now,
        order.id,
        order.status,
        order.version,
      ),
    auditStmt(db, {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "order.details",
      entityType: "order",
      entityId: order.id,
      detail: {},
      requestId,
    }),
    idemStmt(db, scope, input.idempotencyKey, out, now),
  ];
  let res: Array<{ meta?: { changes?: number } }>;
  try {
    res = (await db.batch(stmts)) as typeof res;
  } catch {
    const again = await readIdem<{ version: number }>(db, scope, input.idempotencyKey);
    if (again) return { ok: true, value: again, replay: true };
    return fail("conflict", "Save nahi ho paya. Dobara try karein.");
  }
  if (!res[0]?.meta?.changes)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  return { ok: true, value: out };
}

export const PAYMENT_VALUES = ["unpaid", "part", "paid", "refunded"] as const;

/** Staff confirm what the customer paid. Version-checked, audited. */
export async function setPayment(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: { orderId: string; expectedVersion: number; payment: string; idempotencyKey: string },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ version: number }>> {
  const db = env.CORE_DB;
  const scope = `order.payment:${input.orderId}`;
  const prev = await readIdem<{ version: number }>(db, scope, input.idempotencyKey);
  if (prev) return { ok: true, value: prev, replay: true };
  if (!(PAYMENT_VALUES as readonly string[]).includes(input.payment))
    return fail("validation", "Payment status sahi nahi hai.");
  const o = await db
    .prepare("SELECT status, version FROM orders WHERE id = ?")
    .bind(input.orderId)
    .first<{ status: OrderStatus; version: number }>();
  if (!o) return fail("not_found", "Order nahi mila.");
  if (o.status === "erased") return fail("not_allowed", "Erased order badla nahi ja sakta.");
  if (o.version !== input.expectedVersion)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  const now = isoUtc(deps.now());
  const out = { version: o.version + 1 };
  const res = (await db
    .batch([
      db
        .prepare(
          "UPDATE orders SET payment_status=?, updated_at=?, version=version+1 WHERE id=? AND version=?",
        )
        .bind(input.payment, now, input.orderId, o.version),
      auditStmt(db, {
        id: deps.uuid(),
        at: now,
        staffId: staff.id,
        action: "order.payment",
        entityType: "order",
        entityId: input.orderId,
        detail: { to: input.payment },
        requestId,
      }),
      idemStmt(db, scope, input.idempotencyKey, out, now),
    ])
    .catch(() => null)) as Array<{ meta?: { changes?: number } }> | null;
  if (!res || !res[0]?.meta?.changes) return fail("conflict", "Save nahi hua. Page reload karein.");
  return { ok: true, value: out };
}

/**
 * Plain-language list of which fields are missing or wrong, so the operator sees exactly what to fix.
 * `strict` is the building step (missing fields matter); the save step only complains about wrong values.
 */
function describeProblems(
  manifest: TemplateManifest,
  data: Record<string, unknown>,
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey> }>,
  strict: boolean,
): string {
  const keys = [...new Set(issues.map((i) => String(i.path[0] ?? "")))].filter(Boolean);
  const field = (k: string) => manifest.fields.find((f) => f.key === k);
  const label = (k: string) => field(k)?.label.en ?? k;
  const rule = (k: string) => {
    const f = field(k);
    if (!f) return "";
    if (f.type === "date") return " (tarikh YYYY-MM-DD, jaise 2027-03-14)";
    if (f.type === "time") return " (HH:MM, jaise 17:30)";
    if (f.type === "choice") return ` (inme se ek: ${(f.options ?? []).join(", ")})`;
    if (f.maxLength) return ` (1 se ${f.maxLength} akshar)`;
    return "";
  };
  const missing = keys.filter((k) => data[k] === undefined || data[k] === "");
  const wrong = keys.filter((k) => !missing.includes(k));
  const parts: string[] = [];
  if (strict && missing.length)
    parts.push(`Ye abhi baaki hain: ${missing.map(label).join(", ")}.`);
  if (wrong.length) parts.push(`Ye sahi nahi hain: ${wrong.map((k) => label(k) + rule(k)).join(", ")}.`);
  if (!parts.length) parts.push("Kuch fields sahi nahi hain. Dobara check karein.");
  return parts.join(" ");
}
