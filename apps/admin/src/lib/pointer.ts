import { type Pointer, type PointerParsed, parsePointer } from "@utsav/shared";
import type { Env } from "../env";

type Bucket = Env["PUBLISHED"];

export const pointerKey = (slug: string) => `sites/${slug}/pointer.json`;

export async function readPointer(
  bucket: Bucket,
  slug: string,
): Promise<{ pointer: PointerParsed | null; etag: string | null } | null> {
  const obj = await bucket.get(pointerKey(slug));
  if (!obj) return null;
  return { pointer: parsePointer(await obj.text()), etag: (obj as { etag?: string }).etag ?? null };
}

/**
 * Compare-and-swap write (Architecture 13.3 step 6). With no expected etag the object must not exist yet;
 * otherwise it must still be the version we read. Returns the new etag, or null when somebody else wrote first.
 */
export async function writePointer(
  bucket: Bucket,
  slug: string,
  p: Pointer,
  expectEtag: string | null,
): Promise<{ etag: string } | null> {
  const onlyIf = expectEtag === null ? { etagDoesNotMatch: "*" } : { etagMatches: expectEtag };
  const r = (await bucket.put(pointerKey(slug), JSON.stringify(p), { onlyIf })) as {
    etag?: string;
  } | null;
  return r ? { etag: r.etag ?? "" } : null;
}

/** The minimal pointer used for withdrawn and revoked addresses: no file list, no password hash. */
export function minimalPointer(
  base: { siteAddressId: string; seq: number },
  state: "withdrawn" | "revoked",
  nowIso: string,
  expiresAt: string,
): Pointer {
  return {
    v: 1,
    siteAddressId: base.siteAddressId,
    state,
    snapshotId: "",
    templateRef: "",
    lang: "en",
    expiresAt,
    access: { mode: "link", authVersion: 0 },
    files: {},
    hosts: [],
    seq: base.seq + 1,
    updatedAt: nowIso,
  };
}
