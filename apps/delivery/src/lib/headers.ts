import type { PointerParsed } from "@utsav/shared";

/** Architecture 7.3. connect-src and form-action allow only the intake host. */
export function csp(apiOrigin: string): string {
  return [
    "default-src 'none'",
    "img-src 'self'",
    "style-src 'self'",
    "script-src 'self'",
    "font-src 'self'",
    "media-src 'self'",
    `connect-src ${apiOrigin}`,
    `form-action 'self' ${apiOrigin}`,
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Google visibility counts only for a LIVE link site (never a preview, never a password site). ADR-A11 */
export function isIndexable(p: PointerParsed | null): boolean {
  return !!p && p.state === "live" && p.access.mode === "link" && p.googleVisible === true;
}

export function customerHeaders(
  p: PointerParsed | null,
  apiOrigin: string,
  requestId: string,
  opts: { noStore?: boolean } = {},
): Headers {
  const h = new Headers();
  h.set("X-Robots-Tag", isIndexable(p) ? "index, follow" : "noindex, nofollow");
  h.set("Referrer-Policy", "no-referrer");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Content-Security-Policy", csp(apiOrigin));
  h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  const noStore = opts.noStore || p?.access.mode === "password";
  h.set("Cache-Control", noStore ? "no-store" : "private, no-cache");
  h.set("X-Request-Id", requestId);
  return h;
}
