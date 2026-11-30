import { type PointerParsed, verifyPassword } from "@utsav/shared";
import type { Env } from "../env";
import { customerHeaders } from "../lib/headers";
import { makeSetCookie, parseKeys } from "../lib/session-cookie";
import { gatePage } from "../views/gate-page";

async function readPassword(req: Request): Promise<string> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > 4096) return "";
  const text = (await req.text()).slice(0, 4096);
  return new URLSearchParams(text).get("password") ?? "";
}

/**
 * POST /<slug>/unlock (Architecture 7.3, 13.2). Order: rate limit, then password.
 * Right: 303 back to /<slug>/ with the signed cookie. Wrong: gate page, 401. Too many: 429.
 */
export async function unlockResponse(
  req: Request,
  env: Env,
  slug: string,
  pointer: PointerParsed,
  now: Date,
  requestId: string,
): Promise<Response> {
  const ip = req.headers.get("CF-Connecting-IP") ?? "unknown";
  let allowed = true;
  try {
    allowed = (await env.RL_UNLOCK.limit({ key: `unlock:${slug}:${ip}` })).success;
  } catch {
    allowed = false; // for passwords, fail CLOSED
  }
  const headers = customerHeaders(pointer, env.API_ORIGIN, requestId, { noStore: true });
  headers.set("Content-Type", "text/html; charset=utf-8");

  if (!allowed) {
    return new Response(gatePage(slug, pointer.lang, true), { status: 429, headers });
  }
  const pw = pointer.access.pw;
  const password = await readPassword(req);
  const ok =
    pointer.access.mode === "password" &&
    !!pw &&
    password.length > 0 &&
    (await verifyPassword(password, pw));
  if (!ok) {
    return new Response(gatePage(slug, pointer.lang, true), { status: 401, headers });
  }
  const cookie = await makeSetCookie(slug, pointer, parseKeys(env.COOKIE_KEYS), now);
  const h = customerHeaders(pointer, env.API_ORIGIN, requestId, { noStore: true });
  h.set("Location", `/${slug}/`);
  h.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers: h });
}
