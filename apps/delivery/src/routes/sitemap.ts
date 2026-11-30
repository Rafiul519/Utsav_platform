import type { ReadBucket } from "../env";

const EMPTY = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n`;

/**
 * GET /sitemap.xml. Delivery may not LIST the bucket (build-failing test), so it only reads one ready-made
 * file, _meta/sitemap.xml, which Admin rewrites whenever Google visibility changes (ADR-A11).
 * It lists only live sites with visibility on. Missing file = an empty, valid sitemap.
 * NOTE: this file is not in the Architecture's bucket layout; it needs a one-line amendment.
 */
export async function sitemapResponse(bucket: ReadBucket): Promise<Response> {
  const obj = await bucket.get("_meta/sitemap.xml");
  const body = obj ? await obj.text() : EMPTY;
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
