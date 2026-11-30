import { ADMIN_CSP } from "../views/layout";

export function secureHeaders(h: Headers, requestId: string): Headers {
  h.set("Content-Security-Policy", ADMIN_CSP);
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Referrer-Policy", "no-referrer");
  h.set("Cache-Control", "no-store");
  h.set("X-Robots-Tag", "noindex, nofollow");
  h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  h.set("X-Request-Id", requestId);
  return h;
}

export function html(body: string, requestId: string, status = 200): Response {
  const h = secureHeaders(new Headers({ "Content-Type": "text/html; charset=utf-8" }), requestId);
  return new Response(body, { status, headers: h });
}

export function redirect(to: string, requestId: string): Response {
  const h = secureHeaders(new Headers({ Location: to }), requestId);
  return new Response(null, { status: 303, headers: h });
}

/** Plain text error. Never echoes input. */
export function plain(status: number, text: string, requestId: string): Response {
  return new Response(text, { status, headers: secureHeaders(new Headers({ "Content-Type": "text/plain; charset=utf-8" }), requestId) });
}

export async function readForm(req: Request): Promise<Record<string, string> | null> {
  const ct = req.headers.get("Content-Type") ?? "";
  if (!ct.startsWith("application/x-www-form-urlencoded")) return null;
  const text = await req.text();
  if (text.length > 64 * 1024) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(text)) out[k] = v;
  return out;
}
