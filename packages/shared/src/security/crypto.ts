// WebCrypto helpers that run unchanged in Cloudflare Workers, Node 22 and browsers.
// Source: Architecture 13.2 (cookie, password check), 15, and System and Database Design 9.1.

const enc = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 =
    b64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64url.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function sha256Hex(input: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const data = typeof input === "string" ? enc.encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

/** Constant-time comparison of two strings. Always walks the longer length. */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

const SLUG_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789"; // 36 chars

/** Random string from a-z0-9 with NO modulo bias (rejection sampling). 16 chars = about 82 bits. */
export function randomSlug(length = 16): string {
  const limit = 256 - (256 % SLUG_CHARS.length); // 252
  let out = "";
  while (out.length < length) {
    const buf = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const b of buf) {
      if (b < limit && out.length < length) out += SLUG_CHARS[b % SLUG_CHARS.length];
    }
  }
  return out;
}

/** A raw approval token (shown once in the preview bar). Only its SHA-256 is stored. */
export function randomToken(bytes = 32): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

// ---------- Password hashing: PBKDF2-SHA256, 16-byte salt, 32-byte result ----------

export interface PasswordHash {
  alg: "pbkdf2-sha256";
  iter: number;
  salt: string; // base64url
  hash: string; // base64url
}

async function pbkdf2(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iter: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: iter },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** Architecture 13.2: up to 100,000 iterations (Assumption: the platform may cap it; test in phase 4). */
export const DEFAULT_PBKDF2_ITER = 100_000;

export async function hashPassword(
  password: string,
  iter = DEFAULT_PBKDF2_ITER,
): Promise<PasswordHash> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iter);
  return { alg: "pbkdf2-sha256", iter, salt: bytesToBase64Url(salt), hash: bytesToBase64Url(hash) };
}

export async function verifyPassword(password: string, stored: PasswordHash): Promise<boolean> {
  if (stored.alg !== "pbkdf2-sha256") return false;
  const hash = await pbkdf2(password, base64UrlToBytes(stored.salt), stored.iter);
  return timingSafeEqualStr(bytesToBase64Url(hash), stored.hash);
}

// ---------- Session cookie: payload.signature, HMAC-SHA-256, key rotation ----------

export interface SessionPayload {
  sid: string; // siteAddressId
  av: number; // authVersion
  exp: number; // unix seconds
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/** Signs with the FIRST key of the list (the current one). */
export async function signSession(payload: SessionPayload, keys: string[]): Promise<string> {
  const current = keys[0];
  if (!current) throw new Error("no cookie key configured");
  const body = bytesToBase64Url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(current), enc.encode(body));
  return `${body}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

/** Accepts a signature made with ANY key in the list (current or previous). Returns null if invalid. */
export async function verifySession(token: string, keys: string[]): Promise<SessionPayload | null> {
  const dot = token.indexOf(".");
  if (dot < 1 || token.length > 1024) return null;
  const body = token.slice(0, dot);
  let sigBytes: Uint8Array<ArrayBuffer>;
  try {
    sigBytes = base64UrlToBytes(token.slice(dot + 1));
  } catch {
    return null;
  }
  let valid = false;
  for (const k of keys) {
    // crypto.subtle.verify is constant-time for the MAC comparison.
    if (await crypto.subtle.verify("HMAC", await hmacKey(k), sigBytes, enc.encode(body)))
      valid = true;
  }
  if (!valid) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(base64UrlToBytes(body))) as SessionPayload;
    if (typeof p.sid !== "string" || typeof p.av !== "number" || typeof p.exp !== "number")
      return null;
    return p;
  } catch {
    return null;
  }
}
