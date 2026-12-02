import { bytesToBase64Url, timingSafeEqualStr } from "@utsav/shared";

const enc = new TextEncoder();
export const FORM_TOKEN_TTL_SECONDS = 4 * 60 * 60;

/** Same-origin check for every POST (Design 7.4). Denies when it cannot tell. */
export function isSameOrigin(req: Request, adminOrigin: string): boolean {
  const expected = adminOrigin.replace(/\/+$/, "");
  const site = req.headers.get("Sec-Fetch-Site");
  if (site !== null && site !== "same-origin") return false;
  const origin = req.headers.get("Origin");
  if (origin !== null && origin !== "null") {
    return origin === expected;
  }
  const referer = req.headers.get("Referer");
  if (referer) {
    try {
      return new URL(referer).origin === expected;
    } catch {
      return false;
    }
  }
  return site === "same-origin";
}

async function mac(key: string, data: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return bytesToBase64Url(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data))));
}

/** A signed token tied to ONE staff member and an expiry. Put in a hidden field of every form. */
export async function issueFormToken(key: string, staffId: string, now: Date): Promise<string> {
  const exp = Math.floor(now.getTime() / 1000) + FORM_TOKEN_TTL_SECONDS;
  return `${exp}.${await mac(key, `${staffId}.${exp}`)}`;
}

export async function verifyFormToken(
  key: string,
  staffId: string,
  token: string,
  now: Date,
): Promise<boolean> {
  const dot = token.indexOf(".");
  if (dot < 1) return false;
  const exp = Number(token.slice(0, dot));
  if (!Number.isInteger(exp) || exp <= Math.floor(now.getTime() / 1000)) return false;
  return timingSafeEqualStr(await mac(key, `${staffId}.${exp}`), token.slice(dot + 1));
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
