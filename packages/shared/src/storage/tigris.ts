/**
 * Tigris (S3 compatible) object storage, used INSTEAD of a Cloudflare bucket binding.
 * It has the same small shape the Workers already use: get, put (with onlyIf), delete, list.
 * Every call is signed with AWS SigV4 (region "auto") and goes to https://<bucket>.<endpoint host>/<key>
 * (virtual-hosted style: Tigris recommends it and does not guarantee path style for new buckets).
 *
 * Nothing here reads a secret from anywhere: the caller passes the key pair in.
 */

export interface TigrisConfig {
  /** For example https://t3.storage.dev */
  endpoint: string;
  bucket: string;
  keyId: string;
  secret: string;
}

export interface TigrisEnvVars {
  TIGRIS_ENDPOINT?: string;
  TIGRIS_KEY_ID?: string;
  /** Secret. */
  TIGRIS_SECRET?: string;
  TIGRIS_PRIVATE_BUCKET?: string;
  TIGRIS_PUBLISHED_BUCKET?: string;
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface TigrisOptions {
  now?: () => Date;
  fetch?: FetchFn;
}

export interface StoredObject {
  body: ReadableStream;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
  size: number;
  /** Without quotes, like the Cloudflare binding returns it. */
  etag: string;
}

export interface PutOptions {
  onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string };
  httpMetadata?: { contentType?: string };
}

export interface ListResult {
  objects: Array<{ key: string; uploaded: Date }>;
  truncated: boolean;
  cursor?: string;
}

export interface TigrisBucket {
  get(key: string): Promise<StoredObject | null>;
  put(
    key: string,
    value: string | Uint8Array,
    options?: PutOptions,
  ): Promise<{ etag: string } | null>;
  delete(key: string): Promise<void>;
  /** This bucket's own name (a copy needs the name of the SOURCE bucket). */
  readonly bucketName: string;
  /**
   * Server-side copy: Tigris copies the object itself from another bucket of the same account into this one.
   * That is ONE request (get + put would be two) and the photo bytes never pass through the Worker.
   */
  copyFrom(sourceBucket: string, sourceKey: string, key: string): Promise<void>;
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<ListResult>;
}

/** Only the read method. Delivery gets this, so it cannot write even by mistake. */
export type TigrisReader = Pick<TigrisBucket, "get">;

const enc = new TextEncoder();
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const awsEncode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource)));
}

async function hmac(key: BufferSource, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}

const unquote = (s: string | null) => (s ?? "").replace(/^W\//, "").replace(/^"|"$/g, "");
const quote = (s: string) => `"${s.replace(/"/g, "")}"`;

function xmlText(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Returns null unless every setting for this bucket is present. */
export function tigrisConfig(
  env: TigrisEnvVars,
  which: "PRIVATE" | "PUBLISHED",
): TigrisConfig | null {
  const bucket = which === "PRIVATE" ? env.TIGRIS_PRIVATE_BUCKET : env.TIGRIS_PUBLISHED_BUCKET;
  if (!env.TIGRIS_ENDPOINT || !env.TIGRIS_KEY_ID || !env.TIGRIS_SECRET || !bucket) return null;
  return {
    endpoint: env.TIGRIS_ENDPOINT.replace(/\/+$/, ""),
    bucket,
    keyId: env.TIGRIS_KEY_ID,
    secret: env.TIGRIS_SECRET,
  };
}

export function tigrisBucket(cfg: TigrisConfig, opts: TigrisOptions = {}): TigrisBucket {
  const now = opts.now ?? (() => new Date());
  const doFetch: FetchFn = opts.fetch ?? ((u, i) => fetch(u, i));
  const base = new URL(cfg.endpoint);
  const host = `${cfg.bucket}.${base.host}`;
  const region = "auto";

  async function send(
    method: "GET" | "PUT" | "DELETE",
    key: string,
    query: Record<string, string>,
    body: Uint8Array | null,
    extra: Record<string, string> = {},
  ): Promise<Response> {
    const path = key ? `/${key.split("/").map(awsEncode).join("/")}` : "/";
    const payloadHash = await sha256Hex(body ?? new Uint8Array());
    const amzDate = now()
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}Z$/, "Z");
    const date = amzDate.slice(0, 8);
    const headers: Record<string, string> = {
      host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      ...extra,
    };
    const names = Object.keys(headers).sort();
    const canonicalHeaders = names.map((n) => `${n}:${(headers[n] ?? "").trim()}\n`).join("");
    const signedHeaders = names.join(";");
    const qs = Object.keys(query)
      .sort()
      .map((k) => `${awsEncode(k)}=${awsEncode(query[k] ?? "")}`)
      .join("&");
    const canonicalRequest = [method, path, qs, canonicalHeaders, signedHeaders, payloadHash].join(
      "\n",
    );
    const scope = `${date}/${region}/s3/aws4_request`;
    const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonicalRequest)].join(
      "\n",
    );
    let k = await hmac(enc.encode(`AWS4${cfg.secret}`), date);
    k = await hmac(k as BufferSource, region);
    k = await hmac(k as BufferSource, "s3");
    k = await hmac(k as BufferSource, "aws4_request");
    const signature = hex(await hmac(k as BufferSource, toSign));
    const out: Record<string, string> = { ...extra };
    out["x-amz-content-sha256"] = payloadHash;
    out["x-amz-date"] = amzDate;
    out.Authorization = `AWS4-HMAC-SHA256 Credential=${cfg.keyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return doFetch(`${base.protocol}//${host}${path}${qs ? `?${qs}` : ""}`, {
      method,
      headers: out,
      body: body ? (body as BodyInit) : undefined,
    });
  }

  return {
    bucketName: cfg.bucket,

    async copyFrom(sourceBucket, sourceKey, key) {
      const src = `/${awsEncode(sourceBucket)}/${sourceKey.split("/").map(awsEncode).join("/")}`;
      const r = await send("PUT", key, {}, null, { "x-amz-copy-source": src });
      // S3 can answer 200 and still put an error in the body, so look inside.
      const text = await r.text();
      if (!r.ok) throw new Error(`storage copy ${r.status}`);
      if (/<Error>/.test(text)) throw new Error("storage copy error");
    },

    async get(key) {
      const r = await send("GET", key, {}, null);
      if (r.status === 404) {
        await r.body?.cancel();
        return null;
      }
      if (!r.ok) {
        await r.body?.cancel();
        throw new Error(`storage get ${r.status}`);
      }
      const ct = r.headers.get("content-type");
      return {
        body: r.body as ReadableStream,
        text: () => r.text(),
        arrayBuffer: () => r.arrayBuffer(),
        httpMetadata: ct ? { contentType: ct } : undefined,
        size: Number(r.headers.get("content-length") ?? 0),
        etag: unquote(r.headers.get("etag")),
      };
    },

    async put(key, value, options) {
      const bytes = typeof value === "string" ? enc.encode(value) : value;
      const extra: Record<string, string> = {};
      const c = options?.onlyIf;
      if (c?.etagDoesNotMatch === "*") extra["if-none-match"] = "*";
      else if (c?.etagMatches !== undefined) extra["if-match"] = quote(c.etagMatches);
      const ct = options?.httpMetadata?.contentType;
      if (ct) extra["content-type"] = ct;
      const r = await send("PUT", key, {}, bytes, extra);
      await r.body?.cancel();
      // 412 = the condition was not met. 409 = a parallel conditional write won. 404 with If-Match = the object is gone.
      // R2 answers all of these with null ("somebody else wrote first"), and the callers already handle null.
      if (c && (r.status === 412 || r.status === 409 || (r.status === 404 && c.etagMatches !== undefined)))
        return null;
      if (!r.ok) throw new Error(`storage put ${r.status}`);
      return { etag: unquote(r.headers.get("etag")) };
    },

    async delete(key) {
      const r = await send("DELETE", key, {}, null);
      await r.body?.cancel();
      if (!r.ok && r.status !== 404) throw new Error(`storage delete ${r.status}`);
    },

    async list(options) {
      const q: Record<string, string> = { "list-type": "2" };
      if (options?.prefix) q.prefix = options.prefix;
      if (options?.cursor) q["continuation-token"] = options.cursor;
      q["max-keys"] = String(Math.min(Math.max(options?.limit ?? 1000, 1), 1000));
      const r = await send("GET", "", q, null);
      if (!r.ok) {
        await r.body?.cancel();
        throw new Error(`storage list ${r.status}`);
      }
      const xml = await r.text();
      const objects: Array<{ key: string; uploaded: Date }> = [];
      for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const block = m[1] ?? "";
        const key = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1];
        const mod = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block)?.[1];
        if (key === undefined) continue;
        objects.push({ key: xmlText(key), uploaded: new Date(mod ?? 0) });
      }
      const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
      const next = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1];
      return { objects, truncated, cursor: truncated && next ? xmlText(next) : undefined };
    },
  };
}
