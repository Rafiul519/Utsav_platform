import { type TigrisBucket, tigrisBucket, tigrisConfig } from "@utsav/shared";
import type { Env } from "../env";

/**
 * Chooses where files live (call this ONCE per request or cron run, before anything reads env.PRIVATE).
 * - A Cloudflare R2 binding named PRIVATE and PUBLISHED exists: use it (nothing changes).
 * - Otherwise Tigris settings exist: build the Tigris buckets and use them.
 * - Otherwise stop with a clear error (the generic 500 page is shown, the cause is in the log).
 * So going back to R2 later = put the r2_buckets block back in wrangler.jsonc. No code change.
 */
export function withStorage(env: Env, f?: (u: string, i?: RequestInit) => Promise<Response>): Env {
  if (env.PRIVATE && env.PUBLISHED) return env;
  const priv = tigrisConfig(env, "PRIVATE");
  const pub = tigrisConfig(env, "PUBLISHED");
  if (!priv || !pub) throw new Error("storage not configured");
  // The adapter has the few methods the code uses; the type name is the Cloudflare one, so we cast once, here.
  const as = (b: TigrisBucket) => b as unknown as Env["PRIVATE"];
  return {
    ...env,
    PRIVATE: as(tigrisBucket(priv, { fetch: f })),
    PUBLISHED: as(tigrisBucket(pub, { fetch: f })),
  };
}
