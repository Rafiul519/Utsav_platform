import { clientErrorSchema, logLine, problemReportSchema } from "@utsav/shared";
import type { Deps, Env } from "../env";
import { clientIp, isoUtc, readCappedText } from "../lib/http";
import { withinLimit } from "../middleware/rate-limit";

export const SAMPLE_RATE = 0.1; // about 10 percent of template-page errors (Architecture 7.2)
export const MAX_CLIENT_ERRORS_PER_HOUR = 500;
export const MAX_PROBLEM_REPORTS_PER_HOUR = 300;

/**
 * Last line of defence: even though the message is produced by OUR code, we remove anything that
 * looks like a phone number, an email or a long number before it is stored (privacy rule, Design 4.8).
 */
export function scrubMessage(m: string): string {
  return m
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\+?\d[\d\s().-]{5,}\d/g, "[number]")
    .replace(/https?:\/\/\S+/g, "[url]")
    .slice(0, 300);
}

/**
 * POST /v1/client-errors  (Design 7.2, ADR-A15). Answers 204 ALWAYS, so limits are never revealed.
 * Two kinds of body, both text/plain JSON:
 *  - template page error: { t, s, m, p, ua }   -> client_errors   (sampled at 10 percent)
 *  - showroom problem:    { area, code, path, statusCode?, browserFamily? } -> problem_reports (not sampled, hourly cap)
 */
export async function clientErrorsHandler(
  req: Request,
  env: Env,
  requestId: string,
  deps: Deps,
): Promise<Response> {
  const done = () => new Response(null, { status: 204, headers: { "X-Request-Id": requestId } });
  try {
    if (!(await withinLimit(env.RL_CLIENT_ERRORS, "cerr", clientIp(req)))) return done();
    const text = await readCappedText(req, 4 * 1024);
    if (!text) return done();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return done();
    }
    const now = deps.now();
    const nowIso = isoUtc(now);
    const hourAgo = isoUtc(new Date(now.getTime() - 60 * 60 * 1000));

    const problem = problemReportSchema.safeParse(json);
    if (problem.success) {
      const c = await env.INTAKE_DB.prepare(
        "SELECT COUNT(*) AS n FROM problem_reports WHERE received_at > ?",
      )
        .bind(hourAgo)
        .first<{ n: number }>();
      if ((c?.n ?? 0) >= MAX_PROBLEM_REPORTS_PER_HOUR) return done();
      const p = problem.data;
      await env.INTAKE_DB.prepare(
        "INSERT INTO problem_reports (id, received_at, area, code, path, status_code, browser_family) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
        .bind(
          deps.uuid(),
          nowIso,
          p.area,
          scrubMessage(p.code),
          p.path,
          p.statusCode ?? null,
          p.browserFamily ?? "",
        )
        .run();
      return done();
    }

    const err = clientErrorSchema.safeParse(json);
    if (!err.success) return done();
    if (deps.random() >= SAMPLE_RATE) return done();
    const c = await env.INTAKE_DB.prepare("SELECT COUNT(*) AS n FROM client_errors WHERE at > ?")
      .bind(hourAgo)
      .first<{ n: number }>();
    if ((c?.n ?? 0) >= MAX_CLIENT_ERRORS_PER_HOUR) return done();
    const e = err.data;
    await env.INTAKE_DB.prepare(
      "INSERT INTO client_errors (id, at, template_ref, snapshot_id, page_type, message, ua_family) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(deps.uuid(), nowIso, e.t ?? "", e.s ?? "", e.p ?? "", scrubMessage(e.m), e.ua ?? "")
      .run();
    return done();
  } catch {
    logLine("error", "client_errors_failed", { requestId });
    return done();
  }
}
