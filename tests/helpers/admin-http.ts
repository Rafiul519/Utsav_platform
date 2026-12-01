import { join } from "node:path";
import { bytesToBase64Url } from "@utsav/shared";
import type { Deps, Env, JwkWithKid } from "../../apps/admin/src/env";
import { handle } from "../../apps/admin/src/handler";
import { issueFormToken } from "../../apps/admin/src/middleware/csrf-and-origin";
import { makeD1 } from "./d1-sqlite";

/** Test-only: a real admin request pipeline (Access JWT, role, origin, form token) over in-memory D1. */
const ROOT = join(import.meta.dirname, "..", "..");
const TEAM = "utsav.cloudflareaccess.com";
const AUD = "aud-123";
export const ORIGIN = "https://admin.example.com";
export const BUILD_TOKEN = "build-token-0123456789-0123456789-abcdef";
export const NOW = new Date("2026-11-30T10:00:00Z");
const enc = new TextEncoder();
const b64 = (o: unknown) => bytesToBase64Url(enc.encode(JSON.stringify(o)));

const rsa = (await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
)) as CryptoKeyPair;
const pub: JwkWithKid = {
  ...((await crypto.subtle.exportKey("jwk", rsa.publicKey)) as unknown as JwkWithKid),
  kid: "k1",
};

async function jwt(email: string): Promise<string> {
  const body = `${b64({ alg: "RS256", kid: "k1", typ: "JWT" })}.${b64({
    email,
    iss: `https://${TEAM}`,
    aud: [AUD],
    exp: Math.floor(NOW.getTime() / 1000) + 600,
  })}`;
  const sig = bytesToBase64Url(
    new Uint8Array(
      await crypto.subtle.sign("RSASSA-PKCS1-v1_5", rsa.privateKey, enc.encode(body)),
    ),
  );
  return `${body}.${sig}`;
}

export const WHO = {
  viewer: { email: "vw@x.com", id: "s-vw" },
  operator: { email: "op@x.com", id: "s-op" },
  owner: { email: "ow@x.com", id: "s-ow" },
  disabled: { email: "off@x.com", id: "s-off" },
} as const;

export function makeApp() {
  const core = makeD1(join(ROOT, "migrations", "core"));
  const intake = makeD1(join(ROOT, "migrations", "intake"));
  core.raw.exec(`INSERT INTO staff_users (id,email,name,role,status,created_at) VALUES
    ('s-op','op@x.com','Op','operator','active','t'),('s-vw','vw@x.com','Vw','viewer','active','t'),
    ('s-ow','ow@x.com','Ow','owner','active','t'),('s-off','off@x.com','Off','owner','disabled','t');`);
  const env = {
    CORE_DB: core.d1,
    INTAKE_DB: intake.d1,
    ADMIN_ORIGIN: ORIGIN,
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    FORM_TOKEN_KEY: "form-key",
    BUILD_TOKEN,
  } as unknown as Env;
  const deps: Deps = { now: () => NOW, uuid: () => crypto.randomUUID(), jwks: async () => [pub] };
  return { env, deps, core: core.raw, intake: intake.raw };
}
export type App = ReturnType<typeof makeApp>;

export async function get(app: App, path: string, who: { email: string }) {
  const res = await handle(
    new Request(`${ORIGIN}${path}`, { headers: { "Cf-Access-Jwt-Assertion": await jwt(who.email) } }),
    app.env,
    app.deps,
    "r",
  );
  return { res, text: await res.text() };
}

export async function post(
  app: App,
  path: string,
  who: { email: string; id: string },
  fields: Record<string, string> = {},
) {
  const form = new URLSearchParams({
    form_token: await issueFormToken(app.env.FORM_TOKEN_KEY, who.id, NOW),
    idempotency_key: crypto.randomUUID(),
    ...fields,
  });
  return handle(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: {
        "Cf-Access-Jwt-Assertion": await jwt(who.email),
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: ORIGIN,
      },
      body: form,
    }),
    app.env,
    app.deps,
    "r",
  );
}

/** A request with NO staff sign-in (like the showroom build): only the headers you give it. */
export async function rawGet(app: App, path: string, headers: Record<string, string> = {}) {
  const res = await handle(new Request(`${ORIGIN}${path}`, { headers }), app.env, app.deps, "r");
  return { res, text: await res.text() };
}
