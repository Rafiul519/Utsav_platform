import { isValidSlug, type PointerParsed, parsePointer } from "@utsav/shared";
import type { ReadBucket } from "../env";

/**
 * Architecture 13.2 steps 1 to 3. NO caching (D-15): every request reads the pointer fresh,
 * so a withdrawal is seen on the very next request.
 * Returns null for: bad slug shape (storage is not even read), missing, invalid, not live/preview, or ended.
 */
export async function readServingPointer(
  bucket: ReadBucket,
  slug: string,
  now: Date,
): Promise<PointerParsed | null> {
  if (!isValidSlug(slug)) return null;
  const obj = await bucket.get(`sites/${slug}/pointer.json`);
  if (!obj) return null;
  const p = parsePointer(await obj.text());
  if (!p) return null;
  if (p.state !== "live" && p.state !== "preview") return null;
  if (now.getTime() >= Date.parse(p.expiresAt)) return null;
  return p;
}
