import type { Role } from "@utsav/shared";
import { base64UrlToBytes } from "@utsav/shared";
import type { Deps, Env, JwkWithKid, Staff } from "../env";

export interface AccessClaims {
  email: string;
  iss: string;
  aud: string | string[];
  exp: number;
  nbf?: number;
}

const dec = new TextDecoder();
const enc = new TextEncoder();

function parseJson<T>(b64url: string): T | null {
  try {
    return JSON.parse(dec.decode(base64UrlToBytes(b64url))) as T;
  } catch {
    return null;
  }
}

/**
 * Architecture 15 / Design 9.1 step 2: the Worker verifies the Access token itself
 * (RS256 signature, issuer, audience, expiry). It never trusts a header a client could send.
 * Returns null for anything wrong, including alg "none" and HS256 "key confusion" tokens.
 */
export async function verifyAccessJwt(
  token: string,
  cfg: { teamDomain: string; aud: string },
  deps: Pick<Deps, "now" | "jwks">,
): Promise<AccessClaims | null> {
  if (!token || token.length > 4096) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];

  const header = parseJson<{ alg?: string; kid?: string; typ?: string }>(h);
  if (!header || header.alg !== "RS256" || typeof header.kid !== "string") return null;

  const findKey = async (force: boolean): Promise<JwkWithKid | undefined> =>
    (await deps.jwks(cfg.teamDomain, force)).find((k) => k.kid === header.kid);
  let jwk = await findKey(false);
  if (!jwk) jwk = await findKey(true); // keys rotate: one refetch for an unknown kid
  if (!jwk || jwk.kty !== "RSA") return null;

  let ok = false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      base64UrlToBytes(s),
      enc.encode(`${h}.${p}`),
    );
  } catch {
    return null;
  }
  if (!ok) return null;

  const c = parseJson<AccessClaims>(p);
  if (!c || typeof c.email !== "string" || typeof c.exp !== "number") return null;
  const nowSec = Math.floor(deps.now().getTime() / 1000);
  if (c.exp <= nowSec) return null;
  if (typeof c.nbf === "number" && c.nbf > nowSec) return null;
  if (c.iss !== `https://${cfg.teamDomain}`) return null;
  const auds = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!auds.includes(cfg.aud)) return null;
  return c;
}

export type AuthResult = { ok: true; staff: Staff } | { ok: false; status: 401 | 403 };

/** Steps 1 to 3 of Design 9.1: Access token, then the staff allow-list. Unknown or disabled people get 403. */
export async function authenticate(req: Request, env: Env, deps: Deps): Promise<AuthResult> {
  const token = req.headers.get("Cf-Access-Jwt-Assertion") ?? "";
  const claims = await verifyAccessJwt(
    token,
    { teamDomain: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD },
    deps,
  ).catch(() => null);
  if (!claims) return { ok: false, status: 401 };

  const row = await env.CORE_DB.prepare(
    "SELECT id, email, name, role, status FROM staff_users WHERE email = ?",
  )
    .bind(claims.email.toLowerCase())
    .first<{ id: string; email: string; name: string; role: Role; status: string }>();
  if (!row || row.status !== "active") return { ok: false, status: 403 };
  return { ok: true, staff: { id: row.id, email: row.email, name: row.name, role: row.role } };
}
