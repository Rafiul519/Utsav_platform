import type { ApiErrorBody, ErrorCode } from "@utsav/shared";

export const MAX_BODY_BYTES = 32 * 1024; // 32 KB (File Structure section 3)

const STATUS: Record<ErrorCode, number> = {
  validation_failed: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  turnstile_failed: 403,
  expired: 410,
  internal: 500,
};

/** One error shape everywhere: { error: { code, message, requestId } } (Design 7.1). */
export function errorResponse(code: ErrorCode, message: string, requestId: string): Response {
  const body: ApiErrorBody = { error: { code, message, requestId } };
  return Response.json(body, {
    status: STATUS[code],
    headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" },
  });
}

export function jsonResponse(body: unknown, status: number, requestId: string): Response {
  return Response.json(body, {
    status,
    headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" },
  });
}

/** Reads the body as text but refuses anything larger than `max` bytes. Returns null when too large. */
export async function readCappedText(req: Request, max = MAX_BODY_BYTES): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export function clientIp(req: Request): string {
  return req.headers.get("CF-Connecting-IP") ?? "unknown";
}

/** UTC, format YYYY-MM-DDTHH:MM:SSZ (Design 4.1). */
export function isoUtc(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}
