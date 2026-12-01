/** In-memory stand-in for an R2 bucket. Supports per-key etags and the two onlyIf rules the admin worker uses. */
export function fakeBucket() {
  const m = new Map<string, Uint8Array>();
  const etags = new Map<string, string>();
  const uploaded = new Map<string, Date>();
  let counter = 0;
  const toBytes = (v: unknown): Uint8Array =>
    typeof v === "string" ? new TextEncoder().encode(v) : (v as Uint8Array);
  return {
    m,
    etags,
    /** Test hook: pretend someone else rewrote this object (changes its etag). */
    touch(k: string) {
      etags.set(k, `e${++counter}`);
    },
    async put(
      k: string,
      v: unknown,
      opts?: { onlyIf?: { etagDoesNotMatch?: string; etagMatches?: string } },
    ) {
      const c = opts?.onlyIf;
      if (c?.etagDoesNotMatch === "*" && m.has(k)) return null;
      if (c?.etagMatches !== undefined && etags.get(k) !== c.etagMatches) return null;
      m.set(k, toBytes(v));
      uploaded.set(k, new Date());
      const etag = `e${++counter}`;
      etags.set(k, etag);
      return { etag };
    },
    async get(k: string) {
      const b = m.get(k);
      if (!b) return null;
      return {
        etag: etags.get(k),
        arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
        text: async () => new TextDecoder().decode(b),
      };
    },
    async delete(k: string) {
      m.delete(k);
      etags.delete(k);
      uploaded.delete(k);
    },
    /** Test hook: pretend an object was uploaded at a given time. */
    setUploaded(k: string, d: Date) {
      uploaded.set(k, d);
    },
    async list(o?: { prefix?: string; cursor?: string; limit?: number }) {
      const keys = [...m.keys()].filter((k) => k.startsWith(o?.prefix ?? "")).sort();
      const start = o?.cursor ? keys.findIndex((k) => k > (o.cursor as string)) : 0;
      const from = start < 0 ? keys.length : start;
      const lim = o?.limit ?? 1000;
      const page = keys.slice(from, from + lim);
      const truncated = from + lim < keys.length;
      return {
        objects: page.map((key) => ({ key, uploaded: uploaded.get(key) ?? new Date() })),
        truncated,
        cursor: truncated ? page[page.length - 1] : undefined,
      };
    },
  };
}
