import { logLine, type OrderStatus, sha256Hex, type TemplateManifest } from "@utsav/shared";
import type { Deps, Env, Staff } from "../env";
import { auditStmt } from "../lib/audit";
import { inspectImage, isWebp, type RejectReason } from "../lib/image";
import { isoUtc } from "../lib/time";
import type { Result } from "./order.service";

const fail = (
  code: Extract<Result<never>, { ok: false }>["code"],
  message: string,
): Result<never> => ({ ok: false, code, message });

/** Media may change only while the order is still being built (Architecture 11.3: other states must go back to Building first). */
const EDITABLE: OrderStatus[] = ["new", "collecting", "building"];
const MAX_ORDER_BYTES = 300 * 1024 * 1024;
const REASON_TEXT: Record<RejectReason, string> = {
  bad_type: "Sirf JPEG, PNG ya WebP photo chalegi.",
  too_small: "Photo bahut chhoti hai (kam se kam 200 px).",
  too_many_pixels: "Photo bahut badi hai (40 megapixel se zyada).",
  too_large: "Photo 15 MB se badi hai.",
  could_not_process: "Photo process nahi ho paayi. Dobara try karein.",
};

type Needs = Pick<Env, "CORE_DB" | "PRIVATE">;

export async function uploadMedia(
  env: Needs,
  staff: Staff,
  input: { orderId: string; fieldKey: string; bytes: Uint8Array },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid" | "image">,
): Promise<Result<{ mediaId: string }>> {
  const db = env.CORE_DB;
  if (!deps.image) return fail("not_allowed", "Image processing is not set up.");

  // 1. Authorise
  const order = await db
    .prepare(
      "SELECT o.id, o.status, tv.manifest FROM orders o JOIN template_versions tv ON tv.id = o.template_version_id WHERE o.id = ?",
    )
    .bind(input.orderId)
    .first<{ id: string; status: OrderStatus; manifest: string }>();
  if (!order) return fail("not_found", "Order nahi mila.");
  if (!EDITABLE.includes(order.status))
    return fail("not_allowed", "Photo badalne ke liye order ko pehle Building mein laayein.");
  const manifest = JSON.parse(order.manifest) as TemplateManifest;
  const field = manifest.fields.find((f) => f.key === input.fieldKey);
  if (!field || (field.type !== "photo" && field.type !== "photos"))
    return fail("validation", "Yeh photo field nahi hai.");

  const live = await db
    .prepare(
      "SELECT COUNT(*) AS n, COALESCE(SUM(bytes_master),0) AS bytes FROM media WHERE order_id = ? AND status NOT IN ('deleted','rejected')",
    )
    .bind(order.id)
    .first<{ n: number; bytes: number }>();
  const inField = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM media WHERE order_id = ? AND field_key = ? AND status NOT IN ('deleted','rejected')",
    )
    .bind(order.id, input.fieldKey)
    .first<{ n: number }>();
  const cap =
    field.type === "photo"
      ? 1
      : Math.min(
          typeof field.max === "number" ? field.max : manifest.media.photoMax,
          manifest.media.photoMax,
          30,
        );
  if ((inField?.n ?? 0) >= cap)
    return fail("validation", `Is field mein sirf ${cap} photo ho sakti hain.`);
  if ((live?.bytes ?? 0) + input.bytes.length > MAX_ORDER_BYTES)
    return fail("validation", "Is order ki photos ka total 300 MB se zyada ho jayega.");

  const now = isoUtc(deps.now());
  const id = deps.uuid();
  // Row first (pending), position chosen inside the same statement so two uploads at once get different positions.
  await db.batch([
    db
      .prepare(
        `INSERT INTO media (id, order_id, field_key, position, status, created_by, created_at)
         SELECT ?, ?, ?, (SELECT COALESCE(MAX(position) + 1, 0) FROM media WHERE order_id = ? AND field_key = ?), 'pending', ?, ?`,
      )
      .bind(id, order.id, input.fieldKey, order.id, input.fieldKey, staff.id, now),
  ]);

  const reject = async (reason: RejectReason): Promise<Result<never>> => {
    await env.PRIVATE.delete(`quarantine/${id}`);
    await db
      .prepare("UPDATE media SET status='rejected', reject_reason=? WHERE id=?")
      .bind(reason, id)
      .run();
    return fail("validation", REASON_TEXT[reason]);
  };

  // 2. Quarantine
  if (input.bytes.length === 0) return reject("bad_type");
  try {
    await env.PRIVATE.put(`quarantine/${id}`, input.bytes);
  } catch (err) {
    // Storage (Tigris) refused the write: wrong bucket name, wrong key, or the key may not write.
    logLine("error", "media_storage_put_failed", {
      requestId,
      reason: err instanceof Error ? err.message.slice(0, 80) : "unknown",
    });
    await db.prepare("UPDATE media SET status='rejected', reject_reason='could_not_process' WHERE id=?").bind(id).run();
    return fail(
      "conflict",
      "Photo storage (Tigris) mein save nahi ho payi. Bucket ka naam aur key ki write permission check karo.",
    );
  }
  await db.prepare("UPDATE media SET status='quarantined' WHERE id=?").bind(id).run();

  // 3. Inspect (headers only)
  const info = inspectImage(input.bytes);
  if (!info.ok) return reject(info.reason);

  // 4 and 5. Re-encode three sizes and check the output
  await db.prepare("UPDATE media SET status='processing' WHERE id=?").bind(id).run();
  const sizes = [
    ["master", 2400],
    ["display", 1200],
    ["thumb", 400],
  ] as const;
  const out: Record<string, { bytes: Uint8Array; width: number; height: number }> = {};
  for (const [name, edge] of sizes) {
    let r = null;
    try {
      r = await deps.image.encode(input.bytes, edge);
      if (!r) r = await deps.image.encode(input.bytes, edge); // retry once
    } catch {
      r = null;
    }
    if (!r || !isWebp(r.bytes)) return reject("could_not_process");
    out[name] = r;
  }
  const master = out.master as { bytes: Uint8Array; width: number; height: number };
  const sha = await sha256Hex(master.bytes as Uint8Array<ArrayBuffer>);

  // 6. Store
  const base = `masters/${id}`;
  try {
    await env.PRIVATE.put(`${base}/master.webp`, master.bytes);
    await env.PRIVATE.put(`${base}/display.webp`, (out.display as { bytes: Uint8Array }).bytes);
    await env.PRIVATE.put(`${base}/thumb.webp`, (out.thumb as { bytes: Uint8Array }).bytes);
  } catch {
    await Promise.all(
      ["master", "display", "thumb"].map((n) => env.PRIVATE.delete(`${base}/${n}.webp`)),
    );
    return reject("could_not_process");
  }
  await db.batch([
    db
      .prepare(
        `UPDATE media SET status='ready', master_key=?, display_key=?, thumb_key=?, width=?, height=?, bytes_master=?, sha256=?
         WHERE id=? AND status='processing'`,
      )
      .bind(
        `${base}/master.webp`,
        `${base}/display.webp`,
        `${base}/thumb.webp`,
        master.width,
        master.height,
        master.bytes.length,
        sha,
        id,
      ),
    auditStmt(db, {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "media.upload",
      entityType: "media",
      entityId: id,
      detail: { order: order.id },
      requestId,
    }),
  ]);

  // 7. Delete the upload at once
  await env.PRIVATE.delete(`quarantine/${id}`);
  return { ok: true, value: { mediaId: id } };
}

export async function deleteMedia(
  env: Needs,
  staff: Staff,
  mediaId: string,
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<{ orderId: string }>> {
  const db = env.CORE_DB;
  const m = await db
    .prepare(
      "SELECT m.id, m.order_id, m.status, o.status AS ostatus FROM media m JOIN orders o ON o.id = m.order_id WHERE m.id = ?",
    )
    .bind(mediaId)
    .first<{ id: string; order_id: string; status: string; ostatus: OrderStatus }>();
  if (!m || m.status === "deleted") return fail("not_found", "Photo nahi mili.");
  if (!EDITABLE.includes(m.ostatus))
    return fail("not_allowed", "Photo hatane ke liye order ko pehle Building mein laayein.");
  const now = isoUtc(deps.now());
  await db.batch([
    db
      .prepare(
        `UPDATE media SET status='deleted', deleted_at=?, master_key=NULL, display_key=NULL, thumb_key=NULL, alt_text=NULL, sha256=NULL
         WHERE id=? AND status <> 'deleted'`,
      )
      .bind(now, m.id),
    auditStmt(db, {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "media.delete",
      entityType: "media",
      entityId: m.id,
      detail: { order: m.order_id },
      requestId,
    }),
  ]);
  await Promise.all(
    [
      `masters/${m.id}/master.webp`,
      `masters/${m.id}/display.webp`,
      `masters/${m.id}/thumb.webp`,
      `quarantine/${m.id}`,
    ].map((k) => env.PRIVATE.delete(k)),
  );
  return { ok: true, value: { orderId: m.order_id } };
}

/** `orderedIds` must be exactly the live photos of that field, in the new order. */
export async function reorderMedia(
  env: Pick<Env, "CORE_DB">,
  staff: Staff,
  input: { orderId: string; fieldKey: string; orderedIds: string[] },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid">,
): Promise<Result<null>> {
  const db = env.CORE_DB;
  const o = await db
    .prepare("SELECT status FROM orders WHERE id = ?")
    .bind(input.orderId)
    .first<{ status: OrderStatus }>();
  if (!o) return fail("not_found", "Order nahi mila.");
  if (!EDITABLE.includes(o.status))
    return fail(
      "not_allowed",
      "Photo ka order badalne ke liye order ko pehle Building mein laayein.",
    );
  const rows = (
    await db
      .prepare(
        "SELECT id FROM media WHERE order_id = ? AND field_key = ? AND status NOT IN ('deleted','rejected')",
      )
      .bind(input.orderId, input.fieldKey)
      .all<{ id: string }>()
  ).results;
  const have = new Set(rows.map((r) => r.id));
  if (
    input.orderedIds.length !== have.size ||
    new Set(input.orderedIds).size !== have.size ||
    !input.orderedIds.every((i) => have.has(i))
  )
    return fail("validation", "Photos ki list sahi nahi hai.");
  const now = isoUtc(deps.now());
  await db.batch([
    ...input.orderedIds.map((id, pos) =>
      db
        .prepare("UPDATE media SET position = ? WHERE id = ? AND order_id = ?")
        .bind(pos, id, input.orderId),
    ),
    db
      .prepare(
        "INSERT INTO audit_log (id, at, staff_id, action, entity_type, entity_id, detail, request_id) VALUES (?,?,?,?,?,?,?,?)",
      )
      .bind(
        deps.uuid(),
        now,
        staff.id,
        "media.reorder",
        "order",
        input.orderId,
        JSON.stringify({ count: input.orderedIds.length }),
        requestId,
      ),
  ]);
  return { ok: true, value: null };
}
