import { approvalInputSchema, logLine, sha256Hex } from "@utsav/shared";
import type { Deps, Env } from "../env";
import { clientIp, errorResponse, isoUtc, jsonResponse, readCappedText } from "../lib/http";
import { withinLimit } from "../middleware/rate-limit";

type Decision = "approve" | "changes";
const STATE: Record<Decision, string> = { approve: "approved", changes: "changes_requested" };

/**
 * POST /v1/approvals  (Design 7.2; PRD R-36).
 * The token is looked up by its SHA-256 only. Unknown, unused and revoked tokens all give the same 404,
 * so tokens cannot be probed. Expired gives 410. Repeating the same decision gives 200 again.
 */
export async function approvalHandler(
  req: Request,
  env: Env,
  requestId: string,
  deps: Deps,
): Promise<Response> {
  if (!(await withinLimit(env.RL_APPROVALS, "apr", clientIp(req)))) {
    return errorResponse(
      "rate_limited",
      "Too many tries. Please wait a minute and try again.",
      requestId,
    );
  }

  const text = await readCappedText(req);
  if (text === null)
    return errorResponse("validation_failed", "That request is too large.", requestId);

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return errorResponse("validation_failed", "Please try again.", requestId);
  }
  const parsed = approvalInputSchema.safeParse(json);
  if (!parsed.success) return errorResponse("validation_failed", "Please try again.", requestId);
  const { token, decision, note } = parsed.data;

  const tokenHash = await sha256Hex(token);
  const row = await env.INTAKE_DB.prepare(
    "SELECT id, expires_at, revoked_at FROM approval_tokens WHERE token_hash = ?",
  )
    .bind(tokenHash)
    .first<{ id: string; expires_at: string; revoked_at: string | null }>();

  if (!row || row.revoked_at) {
    return errorResponse("not_found", "This link is not valid.", requestId);
  }
  const now = deps.now();
  if (row.expires_at <= isoUtc(now)) {
    return errorResponse("expired", "This link has ended. Please ask us for a new one.", requestId);
  }

  const previous = await env.INTAKE_DB.prepare(
    "SELECT decision FROM approvals WHERE token_id = ? ORDER BY at DESC LIMIT 1",
  )
    .bind(row.id)
    .first<{ decision: Decision }>();

  if (previous) {
    if (previous.decision === decision)
      return jsonResponse({ ok: true, state: STATE[decision] }, 200, requestId);
    return errorResponse(
      "conflict",
      "We already have a different answer for this preview. Please message us on WhatsApp.",
      requestId,
    );
  }

  await env.INTAKE_DB.prepare(
    "INSERT INTO approvals (id, token_id, decision, note, at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(deps.uuid(), row.id, decision, note ?? null, isoUtc(now))
    .run();

  logLine("info", "approval_saved", { requestId, decision });
  return jsonResponse({ ok: true, state: STATE[decision] }, 200, requestId);
}
