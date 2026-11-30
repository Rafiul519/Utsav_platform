/** What the Intake Worker is given by its wrangler.jsonc. Note what is NOT here: no core_db, no bucket. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  INTAKE_DB: D1Database;
  RL_ENQUIRIES: RateLimiter;
  RL_APPROVALS: RateLimiter;
  RL_CLIENT_ERRORS: RateLimiter;
  /** Secret. Set with: wrangler secret put TURNSTILE_SECRET */
  TURNSTILE_SECRET: string;
  /** Comma-separated exact origins, for example https://www.example.com,https://c.example.com */
  ALLOWED_ORIGINS: string;
  /** Where the plain-form 303 redirect goes, for example https://www.example.com */
  SITE_ORIGIN: string;
}

/** Things a test can replace. Production uses the real ones. */
export interface Deps {
  fetch: typeof fetch;
  now: () => Date;
  random: () => number;
  uuid: () => string;
}

export const defaultDeps: Deps = {
  fetch: (...args) => fetch(...args),
  now: () => new Date(),
  random: () => Math.random(),
  uuid: () => crypto.randomUUID(),
};
