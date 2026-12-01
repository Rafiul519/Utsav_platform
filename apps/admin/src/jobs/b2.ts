import type { Deps, Env } from "../env";
import { sha256Hex } from "./crypto";

/** Minimal S3 (SigV4) client for Backblaze B2: put, get, list. Upload key should be write-only for backups (Architecture 17.3). */

export interface B2Config {
  endpoint: string;
  bucket: string;
  keyId: string;
  appKey: string;
}
type Fetch = NonNullable<Deps["fetch"]>;
const enc = new TextEncoder();

export function b2Config(
  env: Pick<Env, "B2_ENDPOINT" | "B2_BUCKET" | "B2_KEY_ID" | "B2_APP_KEY">,
): B2Config | null {
  if (!env.B2_ENDPOINT || !env.B2_BUCKET || !env.B2_KEY_ID || !env.B2_APP_KEY) return null;
  return {
    endpoint: env.B2_ENDPOINT.replace(/\/$/, ""),
    bucket: env.B2_BUCKET,
    keyId: env.B2_KEY_ID,
    appKey: env.B2_APP_KEY,
  };
}

async function hmac(key: BufferSource, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const awsEncode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** Generic SigV4 signer. Verified against the AWS "get-vanilla" test vector in the tests. */
export async function sigV4(o: {
  method: string;
  canonicalUri: string;
  query: Record<string, string>;
  headers: Record<string, string>; // lower-case names, all of them are signed
  payloadHash: string;
  region: string;
  service: string;
  keyId: string;
  secret: string;
  amzDate: string; // 20150830T123600Z
}): Promise<{ authorization: string; signedHeaders: string }> {
  const date = o.amzDate.slice(0, 8);
  const names = Object.keys(o.headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${(o.headers[n] ?? "").trim()}\n`).join("");
  const signedHeaders = names.join(";");
  const canonicalQuery = Object.keys(o.query)
    .sort()
    .map((k) => `${awsEncode(k)}=${awsEncode(o.query[k] ?? "")}`)
    .join("&");
  const canonicalRequest = [
    o.method,
    o.canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    o.payloadHash,
  ].join("\n");
  const scope = `${date}/${o.region}/${o.service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", o.amzDate, scope, await sha256Hex(canonicalRequest)].join(
    "\n",
  );
  let k = await hmac(enc.encode(`AWS4${o.secret}`), date);
  k = await hmac(k as BufferSource, o.region);
  k = await hmac(k as BufferSource, o.service);
  k = await hmac(k as BufferSource, "aws4_request");
  const sig = hex(await hmac(k as BufferSource, toSign));
  return {
    authorization: `AWS4-HMAC-SHA256 Credential=${o.keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
    signedHeaders,
  };
}

const regionOf = (endpoint: string) =>
  /s3\.([a-z0-9-]+)\.backblazeb2\.com/.exec(endpoint)?.[1] ?? "us-west-004";

async function call(
  cfg: B2Config,
  method: "GET" | "PUT",
  key: string,
  query: Record<string, string>,
  body: Uint8Array | null,
  now: Date,
  f: Fetch,
): Promise<Response> {
  const host = new URL(cfg.endpoint).host;
  const path = `/${cfg.bucket}${key ? `/${key.split("/").map(awsEncode).join("/")}` : ""}`;
  const payloadHash = await sha256Hex(body ?? new Uint8Array());
  const amzDate = `${now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z")}`;
  const headers = { host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
  const s = await sigV4({
    method,
    canonicalUri: path,
    query,
    headers,
    payloadHash,
    region: regionOf(cfg.endpoint),
    service: "s3",
    keyId: cfg.keyId,
    secret: cfg.appKey,
    amzDate,
  });
  const qs = Object.keys(query)
    .sort()
    .map((k) => `${awsEncode(k)}=${awsEncode(query[k] ?? "")}`)
    .join("&");
  return f(`${cfg.endpoint}${path}${qs ? `?${qs}` : ""}`, {
    method,
    headers: {
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: s.authorization,
    },
    body: body ? (body as BodyInit) : undefined,
  });
}

export async function b2Put(
  cfg: B2Config,
  key: string,
  bytes: Uint8Array,
  now: Date,
  f: Fetch,
): Promise<void> {
  const r = await call(cfg, "PUT", key, {}, bytes, now, f);
  if (!r.ok) throw new Error(`b2 put ${r.status}`);
}
export async function b2Get(cfg: B2Config, key: string, now: Date, f: Fetch): Promise<Uint8Array> {
  const r = await call(cfg, "GET", key, {}, null, now, f);
  if (!r.ok) throw new Error(`b2 get ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
/** All keys under a prefix, with their last-modified time (ListObjectsV2, paged). */
export async function b2List(
  cfg: B2Config,
  prefix: string,
  now: Date,
  f: Fetch,
): Promise<Array<{ key: string; modified: string }>> {
  const out: Array<{ key: string; modified: string }> = [];
  let token: string | null = null;
  for (let i = 0; i < 200; i++) {
    const q: Record<string, string> = { "list-type": "2", prefix };
    if (token) q["continuation-token"] = token;
    const r = await call(cfg, "GET", "", q, null, now, f);
    if (!r.ok) throw new Error(`b2 list ${r.status}`);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(m[1] ?? "")?.[1];
      const mod = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(m[1] ?? "")?.[1] ?? "";
      if (key) out.push({ key: key.replace(/&amp;/g, "&"), modified: mod });
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
      ? (/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1] ?? null)
      : null;
    if (!token) break;
  }
  return out;
}

/** Erasure ledger (ADR-A10): kept OUTSIDE the database so a restore can replay it. Holds only ids and dates, no personal data. */
export interface LedgerEntry {
  orderId: string;
  ref: string;
  erasedAt: string;
}
export const ledgerKey = (orderId: string) => `ledger/erased/${orderId}.json`;
export async function writeLedger(
  cfg: B2Config,
  e: LedgerEntry,
  now: Date,
  f: Fetch,
): Promise<void> {
  await b2Put(cfg, ledgerKey(e.orderId), enc.encode(JSON.stringify(e)), now, f);
}
export async function readLedger(cfg: B2Config, now: Date, f: Fetch): Promise<LedgerEntry[]> {
  const out: LedgerEntry[] = [];
  for (const o of await b2List(cfg, "ledger/erased/", now, f)) {
    try {
      const j = JSON.parse(
        new TextDecoder().decode(await b2Get(cfg, o.key, now, f)),
      ) as LedgerEntry;
      if (typeof j.orderId === "string" && typeof j.ref === "string") out.push(j);
    } catch {
      // an unreadable ledger line is reported by the caller as a count mismatch, never silently trusted
    }
  }
  return out;
}
