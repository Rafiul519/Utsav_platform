import type { Role, TigrisEnvVars } from "@utsav/shared";
import { inspectImage } from "./lib/image";
import { lookupRender } from "./lib/registry";

/**
 * PRIVATE and PUBLISHED are either Cloudflare bucket bindings OR, when no binding exists, Tigris
 * (see lib/storage.ts, which fills them in before any code runs).
 */
export interface Env extends TigrisEnvVars {
  CORE_DB: D1Database;
  INTAKE_DB: D1Database;
  PRIVATE: R2Bucket;
  PUBLISHED: R2Bucket;
  ADMIN_ORIGIN: string;
  /** Public origin of Intake (api.<domain>). The preview bar posts approvals here. */
  API_ORIGIN: string;
  /** Public origin of Delivery (c.<domain>). Used to build the preview link shown to staff. */
  CUSTOMER_ORIGIN: string;
  /** Cloudflare Images binding (Decision D-01). Optional so tests can run without it. */
  IMAGES?: unknown;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  /** Secret. Signs the hidden form token. */
  FORM_TOKEN_KEY: string;
  /** Secret. "current,previous" (used from Part B for password sites). */
  COOKIE_KEYS: string;
  /** Secret. Protects GET /export/site-content (Part C). */
  BUILD_TOKEN: string;
  /** Public origins used by the canary (Part C2). Optional: a missing one skips that check. */
  SHOWROOM_ORIGIN?: string;
  /** Canary site slugs on CUSTOMER_ORIGIN: a live one, a withdrawn one, a password one (Architecture 17.2). */
  CANARY_LIVE_SLUG?: string;
  CANARY_LIVE_MARKER?: string;
  CANARY_WITHDRAWN_SLUG?: string;
  CANARY_PASSWORD_SLUG?: string;
  /** Alerts (secrets). Without them alerts are only logged. */
  TELEGRAM_BOT_TOKEN?: string;
  ALERT_CHAT_ID?: string;
  /** Healthchecks.io project ping base, e.g. https://hc-ping.com/<ping-key>. Job name is appended as the slug. */
  HEALTHCHECK_URL?: string;
  /** Showroom rebuild trigger: "owner/name" of the GitHub repo, and a secret token that may send repository_dispatch. Both optional: without them the Blog screen says "rebuild by hand". */
  GITHUB_REPO?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  /** Secret. A Cloudflare "Deploy hook" URL of the showroom (Workers Builds). If set, a showroom rebuild uses it instead of GitHub. */
  SHOWROOM_BUILD_HOOK_URL?: string;
  /** Offsite backup (Backblaze B2, S3 API). All five are needed for backups to run. */
  B2_ENDPOINT?: string;
  B2_BUCKET?: string;
  B2_KEY_ID?: string;
  B2_APP_KEY?: string;
  /** Secret. 32 random bytes, base64. Encrypts every backup (AES-256-GCM). */
  BACKUP_KEY?: string;
}

export interface Staff {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface JwkWithKid extends JsonWebKey {
  kid?: string;
}

/** Things a test can replace. */
export interface Deps {
  now: () => Date;
  uuid: () => string;
  /** Returns the public signing keys of the Access team. `force` skips the cache. */
  jwks: (teamDomain: string, force: boolean) => Promise<JwkWithKid[]>;
  /** Turns raw upload bytes into a WebP of at most `maxLongEdge` px, metadata removed. null = could not process. */
  image?: ImageProcessor;
  /** Template render function lookup. null = unknown template version. */
  render?: (templateSlug: string, version: string) => RenderFn | null;
  slug?: () => string;
  token?: () => string;
  password?: () => string;
  /** Alert out (Telegram). P1/P2 matter, P3 is information. Never put names, phones or free text in `text`. */
  notify?: (level: "P1" | "P2" | "P3", text: string) => Promise<void>;
  /** Heartbeat to the outside dead-man's switch. */
  ping?: (job: string, ok: boolean) => Promise<void>;
  /** Outbound HTTP (canary, B2, Telegram). Tests replace it. */
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
}

export interface ImageProcessor {
  encode(
    input: Uint8Array,
    maxLongEdge: number,
  ): Promise<{ bytes: Uint8Array; width: number; height: number } | null>;
}

export type RenderFn = (input: {
  data: Record<string, unknown>;
  media: Record<
    string,
    { displayPath: string; thumbPath: string; alt: string; width: number; height: number }
  >;
  lang: "en" | "hi";
  ctx: { siteId: string; buildTime: string; templateVersion: string };
}) => Record<string, string>;

let jwksCache: { at: number; keys: JwkWithKid[]; team: string } | null = null;

/** Minimal shape of the Cloudflare Images binding we use (Decision D-01). Real behaviour is checked in staging (A-05). */
interface ImagesBinding {
  input(stream: ReadableStream): {
    transform(o: { width: number; height: number; fit: "scale-down" }): {
      output(o: { format: "image/webp"; quality?: number }): Promise<{ response(): Response }>;
    };
  };
}

export function cloudflareImages(binding: unknown): ImageProcessor | undefined {
  const b = binding as ImagesBinding | undefined;
  if (!b) return undefined;
  return {
    async encode(input, edge) {
      const stream = new Response(input as BodyInit).body as ReadableStream;
      const res = (
        await b
          .input(stream)
          .transform({ width: edge, height: edge, fit: "scale-down" })
          .output({ format: "image/webp", quality: 85 })
      ).response();
      const bytes = new Uint8Array(await res.arrayBuffer());
      const info = inspectImage(bytes);
      return info.ok ? { bytes, width: info.width, height: info.height } : null;
    },
  };
}

export const defaultDeps: Deps = {
  now: () => new Date(),
  uuid: () => crypto.randomUUID(),
  render: lookupRender,
  jwks: async (team, force) => {
    if (
      !force &&
      jwksCache &&
      jwksCache.team === team &&
      Date.now() - jwksCache.at < 60 * 60 * 1000
    ) {
      return jwksCache.keys;
    }
    const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
    if (!res.ok) throw new Error("access certs unavailable");
    const j = (await res.json()) as { keys?: JwkWithKid[] };
    jwksCache = { at: Date.now(), keys: j.keys ?? [], team };
    return jwksCache.keys;
  },
};
