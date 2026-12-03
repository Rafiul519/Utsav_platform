import { manifestToZod, sha256Hex, type TemplateManifest } from "@utsav/shared";
import type { Deps } from "../env";
import { withMedia } from "./order-media";
import type { Result } from "./order.service";

const fail = (
  code: Extract<Result<never>, { ok: false }>["code"],
  message: string,
): Result<never> => ({ ok: false, code, message });
const MEDIA_FIELDS = new Set(["photo", "photos"]);

export interface MediaRow {
  id: string;
  display_key: string;
  thumb_key: string;
  alt_text: string | null;
  width: number;
  height: number;
}

export interface OrderForRender {
  id: string;
  data: string;
  lang: "en" | "hi";
  created_at: string;
  manifest: string;
  tslug: string;
  tversion: string;
}

/** Hash of the render output BEFORE any preview bar (Decision D-30). Path-sorted so key order never matters. */
export async function contentHash(files: Record<string, string>): Promise<string> {
  const canon = Object.keys(files)
    .sort()
    .map((p) => `${p}\n${files[p]}`)
    .join("\n--\n");
  return sha256Hex(canon);
}

/**
 * ONE place that turns an order into rendered files + hash. Preview and Publish both call it, so
 * "approved = published" cannot drift. The render context is built only from values that never change
 * between preview and publish (order id, order created time, template version), otherwise a template that
 * used them would produce a different hash at publish time.
 */
export async function prepareRender(
  db: D1Database,
  o: OrderForRender,
  lookup: Deps["render"],
): Promise<
  Result<{
    manifest: TemplateManifest;
    ids: Set<string>;
    byId: Map<string, MediaRow>;
    files: Record<string, string>;
    hash: string;
  }>
> {
  const manifest = JSON.parse(o.manifest) as TemplateManifest;
  const withPhotos = await withMedia(db, o.id, manifest, JSON.parse(o.data) as Record<string, unknown>);
  const data = manifestToZod(manifest).safeParse(withPhotos);
  if (!data.success) return fail("validation", "Order ki details poori ya sahi nahi hain.");
  const render = lookup?.(o.tslug, o.tversion);
  if (!render)
    return fail("not_allowed", "Is template version ka render code is Worker mein nahi hai.");

  const ids = new Set<string>();
  for (const f of manifest.fields) {
    if (!MEDIA_FIELDS.has(f.type)) continue;
    const v = (data.data as Record<string, unknown>)[f.key];
    for (const id of Array.isArray(v) ? v : typeof v === "string" ? [v] : []) ids.add(String(id));
  }
  const ready = (
    await db
      .prepare(
        "SELECT id, display_key, thumb_key, alt_text, width, height FROM media WHERE order_id = ? AND status = 'ready'",
      )
      .bind(o.id)
      .all<MediaRow>()
  ).results;
  const byId = new Map(ready.map((m) => [m.id, m]));
  for (const id of ids)
    if (!byId.has(id))
      return fail("validation", "Kuch photos ready nahi hain ya is order ki nahi hain.");
  if (ready.length < manifest.media.photoMin)
    return fail("validation", `Kam se kam ${manifest.media.photoMin} photo ready honi chahiye.`);

  const media: Record<
    string,
    { displayPath: string; thumbPath: string; alt: string; width: number; height: number }
  > = {};
  for (const id of ids) {
    const m = byId.get(id) as MediaRow;
    media[id] = {
      displayPath: `m/${id}-display.webp`,
      thumbPath: `m/${id}-thumb.webp`,
      alt: m.alt_text ?? "",
      width: m.width,
      height: m.height,
    };
  }
  const files = render({
    data: data.data as Record<string, unknown>,
    media,
    lang: o.lang,
    ctx: { siteId: o.id, buildTime: o.created_at, templateVersion: o.tversion },
  });
  return { ok: true, value: { manifest, ids, byId, files, hash: await contentHash(files) } };
}
