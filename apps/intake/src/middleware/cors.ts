/** Exact-origin CORS (Architecture 7.2). Never "*". A test asserts the exact list. */
export function parseOrigins(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter((s) => s.length > 0 && s !== "*");
}

/** Returns the headers to add for this request origin, or an empty object when the origin is not allowed. */
export function corsHeaders(
  origin: string | null | undefined,
  allowed: string[],
): Record<string, string> {
  const base: Record<string, string> = { Vary: "Origin" };
  if (!origin || !allowed.includes(origin)) return base;
  return {
    ...base,
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
  };
}
