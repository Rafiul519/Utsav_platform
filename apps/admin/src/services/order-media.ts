import type { TemplateManifest } from "@utsav/shared";

/**
 * Photos live in the `media` table (field, position, status), not inside `orders.data`.
 * The template and the checks need them as part of the data (hero = one id, gallery = a list of ids),
 * so this puts the READY photos of each photo field into a copy of the data, in the staff's order.
 * A field that has no ready photos, or that already has a value in the data, is left as it was.
 */
export async function withMedia(
  db: D1Database,
  orderId: string,
  manifest: TemplateManifest,
  data: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const rows = (
    await db
      .prepare(
        "SELECT id, field_key FROM media WHERE order_id = ? AND status = 'ready' ORDER BY field_key, position",
      )
      .bind(orderId)
      .all<{ id: string; field_key: string }>()
  ).results;
  const byField = new Map<string, string[]>();
  for (const r of rows) byField.set(r.field_key, [...(byField.get(r.field_key) ?? []), r.id]);
  const out: Record<string, unknown> = { ...data };
  for (const f of manifest.fields) {
    const ids = byField.get(f.key);
    if (!ids?.length || out[f.key] !== undefined) continue;
    if (f.type === "photo") out[f.key] = ids[0];
    else if (f.type === "photos") out[f.key] = ids;
  }
  return out;
}
