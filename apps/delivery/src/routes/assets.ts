import type { ReadBucket } from "../env";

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

const TEMPLATE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const FILE_RE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

/** Returns the R2 key for /_t/<template>/<version>/<file>, or null if the shape is wrong (no ".." ever). */
export function templateKey(path: string): string | null {
  const parts = path.split("/"); // ["", "_t", template, version, ...file]
  const template = parts[2];
  const version = parts[3];
  const file = parts.slice(4).join("/");
  if (!template || !version || !file) return null;
  if (!TEMPLATE_RE.test(template) || !VERSION_RE.test(version) || !FILE_RE.test(file)) return null;
  if (file.split("/").some((s) => s === "." || s === "..")) return null;
  return `_t/${template}/${version}/${file}`;
}

/** GET /_t/<template>/<version>/<file>: the same for everyone, so cached for a year (files never change per version). */
export async function assetResponse(bucket: ReadBucket, path: string): Promise<Response | null> {
  const key = templateKey(path);
  if (!key) return null;
  const obj = await bucket.get(key);
  if (!obj) return null;
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return new Response(obj.body, {
    headers: {
      "Content-Type": TYPES[ext] ?? obj.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
