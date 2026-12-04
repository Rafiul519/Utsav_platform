import { readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { listTemplateDirs, templateFiles } from "./registry-build";

/** Content types Delivery serves from /_t/. Anything else is not uploaded. */
const TYPES: Record<string, string> = {
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  woff2: "font/woff2",
  mp3: "audio/mpeg",
  json: "application/json; charset=utf-8",
};

export interface UploadItem {
  key: string;
  file: string;
  contentType: string;
}

/**
 * What goes to the published bucket for Delivery's /_t/<template>/<version>/<file> route:
 * template.css, template.js and assets/**. Never render.ts, manifest, fixtures or pricing.
 */
export function planUploads(
  root: string,
  versionOf: (slug: string) => string,
): { items: UploadItem[]; skipped: string[] } {
  const items: UploadItem[] = [];
  const skipped: string[] = [];
  for (const slug of listTemplateDirs(root)) {
    const base = join(root, "templates", slug);
    const version = versionOf(slug);
    for (const f of templateFiles(root, slug)) {
      const rel = relative(base, f).split("\\").join("/");
      if (rel === "manifest.json" || rel === "render.ts") continue;
      const ext = rel.split(".").pop()?.toLowerCase() ?? "";
      const ct = TYPES[ext];
      if (!ct || !statSync(f).isFile()) {
        skipped.push(`${slug}/${rel}`);
        continue;
      }
      items.push({ key: `_t/${slug}/${version}/${rel}`, file: f, contentType: ct });
    }
  }
  return { items, skipped };
}


/**
 * The same files as planUploads, but as "path inside apps/delivery/public" -> bytes.
 * Delivery serves them straight from its own deploy (Workers static assets), so nothing has to be uploaded by hand.
 * Path: _t/<template>/<version>/<file>, the same address Delivery already uses.
 */
export function deliveryAssetFiles(
  root: string,
  versionOf: (slug: string) => string,
): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (const it of planUploads(root, versionOf).items) out.set(it.key, readFileSync(it.file));
  return out;
}

/** Cache and safety headers for those files (a version's files never change, so one year). */
export const DELIVERY_ASSET_HEADERS = `/_t/*
  Cache-Control: public, max-age=31536000, immutable
  X-Content-Type-Options: nosniff
`;
