import { type PointerParsed, signSession, verifySession } from "@utsav/shared";

export const COOKIE_NAME = "dcs";
export const SESSION_SECONDS = 12 * 60 * 60; // within 12 hours (Architecture 13.2)

export function parseKeys(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** Valid only if signed by the current or previous key, for THIS address, with the CURRENT auth version, not expired. */
export async function hasValidSession(
  req: Request,
  pointer: PointerParsed,
  keys: string[],
  now: Date,
): Promise<boolean> {
  const tok = readCookie(req.headers.get("cookie"), COOKIE_NAME);
  if (!tok || keys.length === 0) return false;
  const p = await verifySession(tok, keys);
  if (!p) return false;
  return (
    p.sid === pointer.siteAddressId &&
    p.av === pointer.access.authVersion &&
    p.exp > Math.floor(now.getTime() / 1000)
  );
}

export async function makeSetCookie(
  slug: string,
  pointer: PointerParsed,
  keys: string[],
  now: Date,
): Promise<string> {
  const exp = Math.floor(now.getTime() / 1000) + SESSION_SECONDS;
  const tok = await signSession(
    { sid: pointer.siteAddressId, av: pointer.access.authVersion, exp },
    keys,
  );
  // Host-only (no Domain), path limited to this site.
  return `${COOKIE_NAME}=${tok}; Path=/${slug}/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`;
}
