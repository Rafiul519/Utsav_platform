import { tigrisBucket, tigrisConfig } from "@utsav/shared";
import type { Env } from "../env";

/**
 * Delivery only READS. With a Cloudflare binding named PUBLISHED we use it as is; otherwise we build a
 * Tigris reader that has the get method and nothing else (no put, delete or list exist on it).
 * Use a read-only Tigris key for this Worker.
 */
export function withStorage(env: Env, f?: (u: string, i?: RequestInit) => Promise<Response>): Env {
  if (env.PUBLISHED) return env;
  const cfg = tigrisConfig(env, "PUBLISHED");
  if (!cfg) throw new Error("storage not configured");
  const t = tigrisBucket(cfg, { fetch: f });
  return { ...env, PUBLISHED: { get: (key: string) => t.get(key) } };
}
