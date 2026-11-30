import type { Role } from "@utsav/shared";

export interface Env {
  CORE_DB: D1Database;
  INTAKE_DB: D1Database;
  PRIVATE: R2Bucket;
  PUBLISHED: R2Bucket;
  ADMIN_ORIGIN: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  /** Secret. Signs the hidden form token. */
  FORM_TOKEN_KEY: string;
  /** Secret. "current,previous" (used from Part B for password sites). */
  COOKIE_KEYS: string;
  /** Secret. Protects GET /export/site-content (Part C). */
  BUILD_TOKEN: string;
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
}

let jwksCache: { at: number; keys: JwkWithKid[]; team: string } | null = null;

export const defaultDeps: Deps = {
  now: () => new Date(),
  uuid: () => crypto.randomUUID(),
  jwks: async (team, force) => {
    if (!force && jwksCache && jwksCache.team === team && Date.now() - jwksCache.at < 60 * 60 * 1000) {
      return jwksCache.keys;
    }
    const res = await fetch(`https://${team}/cdn-cgi/access/certs`);
    if (!res.ok) throw new Error("access certs unavailable");
    const j = (await res.json()) as { keys?: JwkWithKid[] };
    jwksCache = { at: Date.now(), keys: j.keys ?? [], team };
    return jwksCache.keys;
  },
};
