import type { Env } from "../env";

type CopyCapable = {
  copyFrom?: (sourceBucket: string, sourceKey: string, key: string) => Promise<void>;
  bucketName?: string;
};

/**
 * Puts one photo file from the private bucket into the published bucket. Returns false if the source file is missing.
 * Tigris: ONE server-side copy request (the Worker allows only 50 outside requests per call, so this matters).
 * Anything else (a Cloudflare R2 binding, or a copy that failed): the old way, get then put (two requests).
 */
export async function copyPhoto(
  env: Pick<Env, "PRIVATE" | "PUBLISHED">,
  src: string,
  dst: string,
): Promise<boolean> {
  const to = env.PUBLISHED as unknown as CopyCapable;
  const from = env.PRIVATE as unknown as CopyCapable;
  if (typeof to.copyFrom === "function" && from.bucketName) {
    try {
      await to.copyFrom(from.bucketName, src, dst);
      return true;
    } catch {
      // fall through to the plain way below
    }
  }
  const obj = await env.PRIVATE.get(src);
  if (!obj) return false;
  await env.PUBLISHED.put(dst, new Uint8Array(await obj.arrayBuffer()));
  return true;
}
