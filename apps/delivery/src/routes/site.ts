import type { PointerParsed } from "@utsav/shared";
import type { Env } from "../env";
import { customerHeaders } from "../lib/headers";
import { hasValidSession, parseKeys } from "../lib/session-cookie";
import { gatePage } from "../views/gate-page";

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * GET /<slug>/ and /<slug>/<path>  (Architecture 13.2 steps 4 to 6).
 * Returns null when the caller must show the neutral unavailable page.
 */
export async function siteResponse(
  req: Request,
  env: Env,
  slug: string,
  rest: string,
  pointer: PointerParsed,
  now: Date,
  requestId: string,
): Promise<Response | null> {
  const isPage = rest === "" || rest === "index.html";

  if (pointer.access.mode === "password") {
    const ok = await hasValidSession(req, pointer, parseKeys(env.COOKIE_KEYS), now);
    if (!ok) {
      const h = customerHeaders(pointer, env.API_ORIGIN, requestId, { noStore: true });
      if (isPage) {
        h.set("Content-Type", "text/html; charset=utf-8");
        return new Response(gatePage(slug, pointer.lang, false), { status: 200, headers: h });
      }
      return new Response(null, { status: 401, headers: h });
    }
  }

  const path = rest === "" ? "index.html" : rest;
  // Only paths in the pointer's allow-list are served. hasOwnProperty stops "constructor" style tricks.
  if (!has(pointer.files, path)) return null;
  const file = pointer.files[path];
  if (!file) return null;

  const obj = await env.PUBLISHED.get(file.key);
  if (!obj) return null;

  const h = customerHeaders(pointer, env.API_ORIGIN, requestId);
  h.set("Content-Type", file.ct);
  return new Response(req.method === "HEAD" ? null : obj.body, { status: 200, headers: h });
}
