export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** The ONLY bucket method Delivery may use is get (checked by a build-failing test). */
export interface ReadBucket {
  get(key: string): Promise<{
    body: ReadableStream;
    text(): Promise<string>;
    httpMetadata?: { contentType?: string };
    size: number;
  } | null>;
}

export interface Env {
  PUBLISHED: ReadBucket;
  RL_UNLOCK: RateLimiter;
  /** Secret: "currentKey,previousKey" */
  COOKIE_KEYS: string;
  API_ORIGIN: string;
  CONTACT_TEXT: string;
}

export interface Deps {
  now: () => Date;
  uuid: () => string;
}
export const defaultDeps: Deps = { now: () => new Date(), uuid: () => crypto.randomUUID() };
