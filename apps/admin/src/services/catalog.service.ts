import type { Deps, Staff } from "../env";
import { auditStmt } from "../lib/audit";
import type { RegistryEntry } from "../lib/registry";
import { isoUtc } from "../lib/time";
import type { D1PreparedStatement } from "../lib/types";
import { fail, guardedChange, isRupees, type Result } from "./common";

type Pick2 = Pick<Deps, "now" | "uuid">;

export interface PresetInput {
  label: string;
  durationDays: number;
  priceAmountInr: number;
  sortOrder: number;
  /** Template slug, or empty for "all templates". */
  templateSlug?: string;
}

function checkPreset(i: PresetInput): string | null {
  const label = i.label.trim();
  if (label.length < 1 || label.length > 60) return "Label 1 se 60 akshar ka hona chahiye.";
  if (!Number.isInteger(i.durationDays) || i.durationDays < 1 || i.durationDays > 3650)
    return "Din 1 se 3650 ke beech hone chahiye.";
  if (!isRupees(i.priceAmountInr)) return "Price poore rupaye mein hona chahiye (0 ya zyada).";
  if (!Number.isInteger(i.sortOrder) || i.sortOrder < 0 || i.sortOrder > 9999)
    return "Order number 0 se 9999 ke beech hona chahiye.";
  return null;
}

/** Owner adds a price preset (ADR-A8). A preset only SUGGESTS a price: an order keeps its own price. */
export async function createPreset(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: PresetInput & { idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  const bad = checkPreset(input);
  if (bad) return fail("validation", bad);
  const db = env.CORE_DB;
  let templateId: string | null = null;
  if (input.templateSlug) {
    const t = await db
      .prepare("SELECT id FROM templates WHERE slug = ?")
      .bind(input.templateSlug)
      .first<{ id: string }>();
    if (!t) return fail("validation", "Yeh template nahi mila.");
    templateId = t.id;
  }
  const now = isoUtc(deps.now());
  const id = deps.uuid();
  return guardedChange(db, {
    scope: "pricing.create",
    key: input.idempotencyKey,
    value: { id },
    now,
    change: db
      .prepare(
        `INSERT INTO price_presets (id, template_id, label, duration_days, price_amount_inr, status, sort_order, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
      )
      .bind(
        id,
        templateId,
        input.label.trim(),
        input.durationDays,
        input.priceAmountInr,
        input.sortOrder,
        staff.id,
        now,
        now,
      ),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "pricing.create",
      entityType: "price_preset",
      entityId: id,
      detail: { days: input.durationDays, price: input.priceAmountInr },
      requestId,
    },
    conflictMessage: "Save nahi hua. Page reload karein.",
  });
}

export async function editPreset(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: PresetInput & { id: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  const bad = checkPreset(input);
  if (bad) return fail("validation", bad);
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  return guardedChange(db, {
    scope: `pricing.edit:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db
      .prepare(
        "UPDATE price_presets SET label=?, duration_days=?, price_amount_inr=?, sort_order=?, updated_at=? WHERE id=?",
      )
      .bind(
        input.label.trim(),
        input.durationDays,
        input.priceAmountInr,
        input.sortOrder,
        now,
        input.id,
      ),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "pricing.edit",
      entityType: "price_preset",
      entityId: input.id,
      detail: { days: input.durationDays, price: input.priceAmountInr },
      requestId,
    },
    conflictMessage: "Yeh preset nahi mila.",
  });
}

export async function setPresetStatus(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: { id: string; status: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  if (input.status !== "active" && input.status !== "retired")
    return fail("validation", "Status sahi nahi hai.");
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  return guardedChange(db, {
    scope: `pricing.status:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db
      .prepare("UPDATE price_presets SET status=?, updated_at=? WHERE id=? AND status<>?")
      .bind(input.status, now, input.id, input.status),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "pricing.status",
      entityType: "price_preset",
      entityId: input.id,
      detail: { to: input.status },
      requestId,
    },
    conflictMessage: "Preset nahi mila ya pehle se aisa hi hai.",
  });
}

/**
 * Owner turns a template on or off for NEW orders. Orders that already exist keep
 * the version they were created with, so retiring a template never breaks them.
 * A template can only be turned on while it has a released version.
 */
export async function setTemplateStatus(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: { id: string; status: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  if (input.status !== "active" && input.status !== "retired")
    return fail("validation", "Status sahi nahi hai.");
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  return guardedChange(db, {
    scope: `template.status:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db
      .prepare(
        `UPDATE templates SET status=? WHERE id=? AND status<>?
         AND (? = 'retired' OR EXISTS (SELECT 1 FROM template_versions WHERE template_id = templates.id AND status = 'released'))`,
      )
      .bind(input.status, input.id, input.status, input.status),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "template.status",
      entityType: "template",
      entityId: input.id,
      detail: { to: input.status },
      requestId,
    },
    conflictMessage: "Template nahi mila, pehle se aisa hi hai, ya uska koi released version nahi hai.",
  });
}

export type SyncEntry = Pick<
  RegistryEntry,
  "slug" | "version" | "name" | "category" | "manifest" | "contentHash"
>;

/**
 * "Sync" (Architecture 9.5): copies the templates bundled into this Worker into the database.
 * - A template seen for the first time is added as RETIRED: the owner turns it on by hand.
 * - A new version is added as released.
 * - A version that already exists is NEVER changed. If its files changed without a version
 *   bump it is reported ("changed") and left alone, because live sites were built from the old files.
 * Safe to repeat: running it twice adds nothing the second time.
 */
export async function syncTemplates(
  env: { CORE_DB: D1Database },
  staff: Staff,
  registry: readonly SyncEntry[],
  requestId: string,
  deps: Pick2,
): Promise<Result<{ added: number; unchanged: number; changed: number }> & { changedSlugs?: string[] }> {
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  let added = 0;
  let unchanged = 0;
  const changedSlugs: string[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (const e of registry) {
    const t = await db
      .prepare("SELECT id FROM templates WHERE slug = ?")
      .bind(e.slug)
      .first<{ id: string }>();
    const templateId = t?.id ?? deps.uuid();
    if (!t)
      stmts.push(
        db
          .prepare(
            "INSERT INTO templates (id, slug, name, category, status) VALUES (?, ?, ?, ?, 'retired')",
          )
          .bind(templateId, e.slug, e.name, e.category),
      );
    const v = t
      ? await db
          .prepare("SELECT content_hash h FROM template_versions WHERE template_id = ? AND version = ?")
          .bind(templateId, e.version)
          .first<{ h: string }>()
      : null;
    if (!v) {
      stmts.push(
        db
          .prepare(
            "INSERT INTO template_versions (id, template_id, version, manifest, content_hash, status, released_at) VALUES (?, ?, ?, ?, ?, 'released', ?)",
          )
          .bind(deps.uuid(), templateId, e.version, e.manifest, e.contentHash, now),
      );
      added++;
    } else if (v.h === e.contentHash) unchanged++;
    else changedSlugs.push(`${e.slug}@${e.version}`);
  }
  stmts.push(
    auditStmt(db, {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "template.sync",
      entityType: "template",
      entityId: "all",
      detail: { added, unchanged, changed: changedSlugs.length },
      requestId,
    }),
  );
  try {
    await db.batch(stmts);
  } catch {
    return fail("conflict", "Sync nahi hua. Dobara try karein.");
  }
  return {
    ok: true,
    value: { added, unchanged, changed: changedSlugs.length },
    changedSlugs,
  };
}
