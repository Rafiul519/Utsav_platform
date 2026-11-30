/** GET /healthz. Reveals nothing else. */
export function healthHandler(requestId: string): Response {
  return Response.json(
    { ok: true },
    { headers: { "X-Request-Id": requestId, "Cache-Control": "no-store" } },
  );
}
