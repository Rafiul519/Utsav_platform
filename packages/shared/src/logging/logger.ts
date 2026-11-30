// One-line JSON logs that strip personal data and secrets (System and Database Design 10.1).

const REDACT_KEYS = new Set([
  "name",
  "phone",
  "phone_e164",
  "password",
  "token",
  "turnstiletoken",
  "authorization",
  "cookie",
  "message",
  "note",
  "email",
  "slug",
]);

export type LogFields = Record<string, string | number | boolean | null | undefined>;

export function redact(fields: LogFields): LogFields {
  const out: LogFields = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = REDACT_KEYS.has(k.toLowerCase()) ? "[redacted]" : v;
  }
  return out;
}

export function logLine(
  level: "info" | "warn" | "error",
  event: string,
  fields: LogFields = {},
): void {
  const line = JSON.stringify({ level, event, ...redact(fields) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/** First 8 hex characters of the SHA-256 of the slug. Never the slug itself (Architecture 13.2). */
export async function shortSiteRef(slug: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(slug));
  return Array.from(new Uint8Array(d).slice(0, 4), (b) => b.toString(16).padStart(2, "0")).join("");
}
