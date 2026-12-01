import type { Env } from "../env";

type Bucket = Env["PUBLISHED"];

/** Every object under a prefix. R2 list returns at most 1,000 keys a call (Architecture 20.2), so we page. */
export async function listAll(
  bucket: Bucket,
  prefix: string,
): Promise<Array<{ key: string; uploaded: Date }>> {
  const out: Array<{ key: string; uploaded: Date }> = [];
  let cursor: string | undefined;
  for (let i = 0; i < 1000; i++) {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    for (const o of page.objects) out.push({ key: o.key, uploaded: o.uploaded });
    if (!page.truncated) break;
    cursor = page.cursor;
  }
  return out;
}

/** Deletes everything under a prefix. Safe to repeat. Returns how many objects were removed. */
export async function deletePrefix(bucket: Bucket, prefix: string): Promise<number> {
  const all = await listAll(bucket, prefix);
  for (const o of all) await bucket.delete(o.key);
  return all.length;
}
