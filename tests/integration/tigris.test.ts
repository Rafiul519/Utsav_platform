import { type TigrisBucket, tigrisBucket, tigrisConfig } from "@utsav/shared";
import { describe, expect, it } from "vitest";
import { sigV4 } from "../../apps/admin/src/jobs/b2";
import { sha256Hex } from "../../apps/admin/src/jobs/crypto";
import { withStorage as adminStorage } from "../../apps/admin/src/lib/storage";
import { listAll, deletePrefix } from "../../apps/admin/src/lib/r2";
import { readPointer, writePointer } from "../../apps/admin/src/lib/pointer";
import { withStorage as deliveryStorage } from "../../apps/delivery/src/lib/storage";
import { readServingPointer } from "../../apps/delivery/src/lib/pointer-reader";

const KEY = "tid_testkey";
const SECRET = "tsec_testsecret/ABC+123";
const NOW = new Date("2026-12-02T10:00:00Z");
const dec = new TextDecoder();
const enc = new TextEncoder();

const fails = async (p: Promise<unknown>) => {
  try {
    await p;
    return false;
  } catch {
    return true;
  }
};
const throws = (fn: () => unknown) => {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
};
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * A small pretend Tigris. It CHECKS the request signature with the already verified signer from the
 * backup code (which matches the AWS test vector), so a wrong signature in the adapter fails the test.
 */
function fakeTigris(bucket: string, opts: {
  pageSize?: number;
  failWith?: number;
  /** For the copy test: where a server-side copy finds its source object. */
  source?: (bucket: string, key: string) => Uint8Array | undefined;
} = {}) {
  const objs = new Map<string, { bytes: Uint8Array; etag: string; at: Date; ct?: string }>();
  const calls: Array<{ method: string; host: string; path: string }> = [];
  let n = 0;
  const f = async (input: string, init?: RequestInit): Promise<Response> => {
    const u = new URL(input);
    const method = init?.method ?? "GET";
    const h = Object.fromEntries(
      Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    );
    calls.push({ method, host: u.host, path: u.pathname });
    // 1. signature
    const m = /Credential=([^/]+)\/(\d{8})\/auto\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]+)/.exec(
      h.authorization ?? "",
    );
    if (!m || m[1] !== KEY) return new Response("denied", { status: 403 });
    const body = init?.body ? (init.body as Uint8Array) : new Uint8Array();
    if (h["x-amz-content-sha256"] !== (await sha256Hex(body))) return new Response("bad hash", { status: 400 });
    const headers: Record<string, string> = {};
    for (const name of (m[3] ?? "").split(";")) headers[name] = name === "host" ? u.host : (h[name] ?? "");
    const query: Record<string, string> = {};
    for (const [k, v] of u.searchParams) query[k] = v;
    const expect = await sigV4({
      method,
      canonicalUri: u.pathname,
      query,
      headers,
      payloadHash: h["x-amz-content-sha256"] ?? "",
      region: "auto",
      service: "s3",
      keyId: KEY,
      secret: SECRET,
      amzDate: h["x-amz-date"] ?? "",
    });
    if (expect.authorization !== h.authorization) return new Response("bad signature", { status: 403 });
    if (u.host !== `${bucket}.t3.storage.dev`) return new Response("wrong host", { status: 404 });
    if (opts.failWith) return new Response("boom", { status: opts.failWith });
    // 2. behaviour
    const key = decodeURIComponent(u.pathname.slice(1));
    if (method === "PUT" && h["x-amz-copy-source"]) {
      const [, sb, ...rest] = decodeURIComponent(h["x-amz-copy-source"]).split("/");
      const data = opts.source?.(sb ?? "", rest.join("/"));
      if (!data) return new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
      objs.set(key, { bytes: data, etag: `etag${++n}`, at: NOW });
      return new Response("<CopyObjectResult><ETag>x</ETag></CopyObjectResult>", { status: 200 });
    }
    if (method === "PUT") {
      const cur = objs.get(key);
      if (h["if-none-match"] === "*" && cur) return new Response("", { status: 412 });
      if (h["if-match"] !== undefined) {
        if (!cur) return new Response("", { status: 404 });
        if (h["if-match"] !== `"${cur.etag}"`) return new Response("", { status: 412 });
      }
      const etag = `etag${++n}`;
      objs.set(key, { bytes: body, etag, at: new Date(NOW.getTime() + n * 1000), ct: h["content-type"] });
      return new Response("", { status: 200, headers: { ETag: `"${etag}"` } });
    }
    if (method === "DELETE") {
      objs.delete(key);
      return new Response(null, { status: 204 });
    }
    if (method === "GET" && key === "") {
      const prefix = query.prefix ?? "";
      const max = Math.min(Number(query["max-keys"] ?? 1000), opts.pageSize ?? 1000);
      const all = [...objs.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = query["continuation-token"] ? all.indexOf(query["continuation-token"]) : 0;
      const page = all.slice(start, start + max);
      const more = start + max < all.length;
      const xml = `<?xml version="1.0"?><ListBucketResult><IsTruncated>${more}</IsTruncated>${page
        .map(
          (k) =>
            `<Contents><Key>${xmlEsc(k)}</Key><LastModified>${(objs.get(k)?.at ?? NOW).toISOString()}</LastModified></Contents>`,
        )
        .join("")}${more ? `<NextContinuationToken>${xmlEsc(all[start + max] ?? "")}</NextContinuationToken>` : ""}</ListBucketResult>`;
      return new Response(xml, { status: 200 });
    }
    if (method === "GET") {
      const cur = objs.get(key);
      if (!cur) return new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 });
      return new Response(cur.bytes as BodyInit, {
        status: 200,
        headers: {
          ETag: `"${cur.etag}"`,
          "Content-Length": String(cur.bytes.length),
          ...(cur.ct ? { "Content-Type": cur.ct } : {}),
        },
      });
    }
    return new Response("?", { status: 400 });
  };
  return { f, objs, calls };
}

function make(bucket = "utsav-test", o: Parameters<typeof fakeTigris>[1] = {}) {
  const t = fakeTigris(bucket, o);
  const b = tigrisBucket(
    { endpoint: "https://t3.storage.dev/", bucket, keyId: KEY, secret: SECRET },
    { fetch: t.f, now: () => NOW },
  );
  return { ...t, b };
}

describe("Tigris adapter", () => {
  it("every request is signed correctly and goes to <bucket>.<endpoint host> (virtual-hosted)", async () => {
    const { b, calls } = make();
    await b.put("a/b c&d.txt", "hi");
    await b.get("a/b c&d.txt");
    await b.list({ prefix: "a/" });
    await b.delete("a/b c&d.txt");
    expect(calls.length).toBe(4);
    for (const c of calls) expect(c.host).toBe("utsav-test.t3.storage.dev");
  });

  it("put then get returns the same bytes; etag has no quotes; text and arrayBuffer work", async () => {
    const { b } = make();
    const put = await b.put("k/one.json", '{"a":1}', { httpMetadata: { contentType: "application/json" } });
    expect(typeof put?.etag).toBe("string");
    expect(put?.etag.includes('"')).toBe(false);
    const got = await b.get("k/one.json");
    expect(got?.etag).toBe(put?.etag);
    expect(await got?.text()).toBe('{"a":1}');
    expect(got?.httpMetadata?.contentType).toBe("application/json");
    expect(got?.size).toBe(7);
    await b.put("k/two.bin", new Uint8Array([1, 2, 3, 250]));
    const two = await b.get("k/two.bin");
    expect([...new Uint8Array((await two?.arrayBuffer()) ?? new ArrayBuffer(0))].join(",")).toBe("1,2,3,250");
  });

  it("copyFrom copies from another bucket in ONE signed request, and a missing source throws", async () => {
    const priv = make("utsav-private");
    await priv.b.put("media/a b/display.webp", new Uint8Array([9, 8, 7]));
    const pub = make("utsav-published", {
      source: (bk, k) => (bk === "utsav-private" ? priv.objs.get(k)?.bytes : undefined),
    });
    await pub.b.copyFrom(priv.b.bucketName, "media/a b/display.webp", "snapshots/s1/m/x.webp");
    expect(pub.calls.length).toBe(1);
    const got = await pub.b.get("snapshots/s1/m/x.webp");
    expect([...new Uint8Array((await got?.arrayBuffer()) ?? new ArrayBuffer(0))].join(",")).toBe("9,8,7");
    expect(await fails(pub.b.copyFrom(priv.b.bucketName, "nope", "snapshots/s1/m/y.webp"))).toBe(true);
  });

  it("a missing object is null, not an error", async () => {
    const { b } = make();
    expect(await b.get("nope")).toBe(null);
  });

  it("create-only write (etagDoesNotMatch '*'): first wins, second gets null", async () => {
    const { b } = make();
    const first = await b.put("p.json", "1", { onlyIf: { etagDoesNotMatch: "*" } });
    const second = await b.put("p.json", "2", { onlyIf: { etagDoesNotMatch: "*" } });
    expect(first === null).toBe(false);
    expect(second).toBe(null);
    expect(await (await b.get("p.json"))?.text()).toBe("1");
  });

  it("compare-and-swap (etagMatches): right etag writes, stale etag and missing object give null", async () => {
    const { b } = make();
    const v1 = await b.put("p.json", "1");
    const stale = v1?.etag ?? "";
    const v2 = await b.put("p.json", "2", { onlyIf: { etagMatches: stale } });
    expect(v2 === null).toBe(false);
    expect(await b.put("p.json", "3", { onlyIf: { etagMatches: stale } })).toBe(null);
    expect(await b.put("gone.json", "x", { onlyIf: { etagMatches: "anything" } })).toBe(null);
    expect(await (await b.get("p.json"))?.text()).toBe("2");
  });

  it("delete is safe to repeat", async () => {
    const { b } = make();
    await b.put("d", "x");
    await b.delete("d");
    await b.delete("d");
    expect(await b.get("d")).toBe(null);
  });

  it("list pages through results and filters by prefix; odd characters in keys survive", async () => {
    const { b } = make("utsav-test", { pageSize: 2 });
    for (const k of ["m/1", "m/2", "m/3", "m/4", "m/5&x", "other/1"]) await b.put(k, "x");
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const r = await b.list({ prefix: "m/", cursor, limit: 1000 });
      pages++;
      for (const o of r.objects) {
        seen.push(o.key);
        expect(o.uploaded instanceof Date && !Number.isNaN(o.uploaded.getTime())).toBe(true);
      }
      cursor = r.truncated ? r.cursor : undefined;
    } while (cursor && pages < 10);
    expect(seen.join(",")).toBe("m/1,m/2,m/3,m/4,m/5&x");
    expect(pages).toBe(3);
  });

  it("a server error throws, and the message carries no key or secret", async () => {
    const { b } = make("utsav-test", { failWith: 500 });
    let msg = "";
    try {
      await b.get("secret/path");
    } catch (e) {
      msg = String((e as Error).message);
    }
    expect(msg).toBe("storage get 500");
    expect(await fails(b.put("x", "y"))).toBe(true);
    expect(await fails(b.delete("x"))).toBe(true);
    expect(await fails(b.list({}))).toBe(true);
  });

  it("a wrong secret is refused by the server (so the signing really is checked)", async () => {
    const t = fakeTigris("utsav-test");
    const bad = tigrisBucket(
      { endpoint: "https://t3.storage.dev", bucket: "utsav-test", keyId: KEY, secret: "wrong" },
      { fetch: t.f, now: () => NOW },
    );
    expect(await fails(bad.get("x"))).toBe(true);
  });

  it("tigrisConfig needs endpoint, both keys and the bucket", () => {
    const all = {
      TIGRIS_ENDPOINT: "https://t3.storage.dev/",
      TIGRIS_KEY_ID: "k",
      TIGRIS_SECRET: "s",
      TIGRIS_PRIVATE_BUCKET: "pr",
      TIGRIS_PUBLISHED_BUCKET: "pu",
    };
    expect(tigrisConfig(all, "PRIVATE")?.bucket).toBe("pr");
    expect(tigrisConfig(all, "PUBLISHED")?.bucket).toBe("pu");
    expect(tigrisConfig(all, "PUBLISHED")?.endpoint).toBe("https://t3.storage.dev");
    for (const drop of Object.keys(all)) {
      const part = { ...all } as Record<string, string | undefined>;
      delete part[drop];
      const both = [tigrisConfig(part, "PRIVATE"), tigrisConfig(part, "PUBLISHED")];
      expect(both.some((x) => x === null)).toBe(true);
    }
  });
});

describe("choosing the storage (Cloudflare binding or Tigris)", () => {
  const settings = {
    TIGRIS_ENDPOINT: "https://t3.storage.dev",
    TIGRIS_KEY_ID: KEY,
    TIGRIS_SECRET: SECRET,
    TIGRIS_PRIVATE_BUCKET: "priv",
    TIGRIS_PUBLISHED_BUCKET: "pub",
  };
  it("admin: a Cloudflare binding wins when it exists (so going back to R2 needs no code change)", () => {
    const priv = { id: "r2-private" };
    const pub = { id: "r2-published" };
    const env = { PRIVATE: priv, PUBLISHED: pub, ...settings } as never;
    const out = adminStorage(env) as unknown as { PRIVATE: unknown; PUBLISHED: unknown };
    expect(out.PRIVATE).toBe(priv);
    expect(out.PUBLISHED).toBe(pub);
  });
  it("admin: without bindings it builds Tigris buckets from the settings", async () => {
    const p = fakeTigris("priv");
    const q = fakeTigris("pub");
    const f = (u: string, i?: RequestInit) => (new URL(u).host.startsWith("priv.") ? p.f(u, i) : q.f(u, i));
    const env = adminStorage({ ...settings, CORE_DB: "db" } as never, f);
    const e = env as unknown as { PRIVATE: TigrisBucket; PUBLISHED: TigrisBucket; CORE_DB: string };
    await e.PRIVATE.put("quarantine/1", "photo");
    await e.PUBLISHED.put("sites/x/pointer.json", "{}");
    expect(p.objs.has("quarantine/1")).toBe(true);
    expect(q.objs.has("sites/x/pointer.json")).toBe(true);
    expect(p.objs.has("sites/x/pointer.json")).toBe(false);
    expect(e.CORE_DB).toBe("db");
  });
  it("admin and delivery: neither binding nor settings = a clear stop, not a half working Worker", () => {
    expect(throws(() => adminStorage({} as never))).toBe(true);
    expect(throws(() => deliveryStorage({} as never))).toBe(true);
    expect(throws(() => adminStorage({ ...settings, TIGRIS_SECRET: undefined } as never))).toBe(true);
  });
  it("delivery: the Tigris reader has ONLY get (no put, delete or list can exist)", async () => {
    const q = fakeTigris("pub");
    await tigrisBucket(
      { endpoint: "https://t3.storage.dev", bucket: "pub", keyId: KEY, secret: SECRET },
      { fetch: q.f, now: () => NOW },
    ).put("sites/x/y.html", "<p>hi</p>");
    const env = deliveryStorage(
      { ...settings, TIGRIS_PRIVATE_BUCKET: undefined } as never,
      q.f,
    ) as unknown as { PUBLISHED: Record<string, unknown> };
    expect(Object.keys(env.PUBLISHED).join(",")).toBe("get");
    const got = (await (env.PUBLISHED.get as (k: string) => Promise<{ text(): Promise<string> }>)("sites/x/y.html"));
    expect(await got.text()).toBe("<p>hi</p>");
  });
  it("delivery: a Cloudflare binding wins when it exists", () => {
    const pub = { get: async () => null };
    expect((deliveryStorage({ PUBLISHED: pub, ...settings } as never) as { PUBLISHED: unknown }).PUBLISHED).toBe(pub);
  });
});

describe("the real Admin and Delivery helpers over Tigris", () => {
  const ptr = (seq: number) =>
    ({
      v: 1,
      siteAddressId: "a1",
      state: "live",
      snapshotId: "s1",
      templateRef: "T@1",
      lang: "en",
      expiresAt: "2027-12-01T00:00:00Z",
      access: { mode: "link", authVersion: 0 },
      files: {},
      hosts: [],
      seq,
      updatedAt: "2026-12-02T00:00:00Z",
    }) as never;

  it("pointer compare-and-swap: only one of two parallel first writers wins", async () => {
    const { b } = make();
    const r = await Promise.all([
      writePointer(b as never, "abcdefghijklmnop", ptr(1), null),
      writePointer(b as never, "abcdefghijklmnop", ptr(1), null),
    ]);
    expect(r.filter((x) => x !== null).length).toBe(1);
  });
  it("pointer update needs the etag you read; a stale etag loses", async () => {
    const { b } = make();
    await writePointer(b as never, "abcdefghijklmnop", ptr(1), null);
    const cur = await readPointer(b as never, "abcdefghijklmnop");
    expect(cur?.pointer?.seq).toBe(1);
    const ok = await writePointer(b as never, "abcdefghijklmnop", ptr(2), cur?.etag ?? "x");
    expect(ok === null).toBe(false);
    expect(await writePointer(b as never, "abcdefghijklmnop", ptr(3), cur?.etag ?? "x")).toBe(null);
  });
  it("Delivery's pointer reader works on the Tigris reader", async () => {
    const { b } = make();
    await writePointer(b as never, "abcdefghijklmnop", ptr(1), null);
    const p = await readServingPointer(b, "abcdefghijklmnop", NOW);
    expect(p?.state).toBe("live");
    expect(await readServingPointer(b, "abcdefghijklmnop", new Date("2028-01-01T00:00:00Z"))).toBe(null);
  });
  it("listAll and deletePrefix page correctly", async () => {
    const { b, objs } = make("utsav-test", { pageSize: 2 });
    for (let i = 0; i < 5; i++) await b.put(`quarantine/${i}`, "x");
    await b.put("keep/1", "x");
    expect((await listAll(b as never, "quarantine/")).length).toBe(5);
    expect(await deletePrefix(b as never, "quarantine/")).toBe(5);
    expect([...objs.keys()].join(",")).toBe("keep/1");
  });
});
