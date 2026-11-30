import { enquiryInputSchema, logLine, sha256Hex } from "@utsav/shared";
import type { ZodIssue } from "zod";
import type { Deps, Env } from "../env";
import { clientIp, errorResponse, isoUtc, jsonResponse, readCappedText } from "../lib/http";
import { withinLimit } from "../middleware/rate-limit";
import { verifyTurnstile } from "../middleware/turnstile";

const DAY_MS = 24 * 60 * 60 * 1000;

function friendly(issues: ZodIssue[]): string {
  switch (issues[0]?.path[0]) {
    case "name":
      return "Please enter your name (up to 80 characters).";
    case "phone":
      return "Please enter all 10 digits, for example 98765 43210.";
    case "consent":
      return "Please tick the box so we can contact you on WhatsApp.";
    case "template":
      return "Please choose a template and try again.";
    default:
      return "Please check the form and try again.";
  }
}

/** Turns a JSON body or a plain browser form post into one object for Zod. Returns null if unreadable. */
async function readInput(
  req: Request,
  text: string,
): Promise<{ data: Record<string, unknown>; isForm: boolean } | null> {
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  if (ct.includes("application/json")) {
    try {
      const j: unknown = JSON.parse(text);
      return j && typeof j === "object" && !Array.isArray(j)
        ? { data: j as Record<string, unknown>, isForm: false }
        : null;
    } catch {
      return null;
    }
  }
  if (ct.includes("application/x-www-form-urlencoded")) {
    const p = new URLSearchParams(text);
    const consent = p.get("consent");
    return {
      isForm: true,
      data: {
        name: p.get("name") ?? "",
        phone: p.get("phone") ?? "",
        template: p.get("template") ?? "",
        consent: consent === "on" || consent === "true",
        consentVersion: p.get("consentVersion") ?? "",
        turnstileToken: p.get("cf-turnstile-response") ?? "",
        website: p.get("website") ?? "",
      },
    };
  }
  return null;
}

/**
 * POST /v1/enquiries  (Design 7.2, 9.1; PRD R-10, R-11).
 * Check order: rate limit, body size, Zod (includes honeypot), Turnstile, duplicate check, save.
 * (Design 9.1 lists Turnstile earlier; cheap local checks go first so bots cannot burn Turnstile calls.)
 */
export async function enquiryHandler(
  req: Request,
  env: Env,
  requestId: string,
  deps: Deps,
): Promise<Response> {
  const ip = clientIp(req);
  if (!(await withinLimit(env.RL_ENQUIRIES, "enq", ip))) {
    return errorResponse(
      "rate_limited",
      "Too many tries. Please wait a minute and try again.",
      requestId,
    );
  }

  const text = await readCappedText(req);
  if (text === null)
    return errorResponse("validation_failed", "That request is too large.", requestId);

  const input = await readInput(req, text);
  if (!input)
    return errorResponse("validation_failed", "Please check the form and try again.", requestId);

  const parsed = enquiryInputSchema.safeParse(input.data);
  if (!parsed.success)
    return errorResponse("validation_failed", friendly(parsed.error.issues), requestId);
  const e = parsed.data;

  if (!(await verifyTurnstile(env.TURNSTILE_SECRET, e.turnstileToken, ip, deps.fetch))) {
    return errorResponse(
      "turnstile_failed",
      "We could not check that you are a person. Please try again.",
      requestId,
    );
  }

  const now = deps.now();
  const nowIso = isoUtc(now);

  // Same phone and template within 24 hours returns the first reference, no second row.
  const since = isoUtc(new Date(now.getTime() - DAY_MS));
  const findExisting = () =>
    env.INTAKE_DB.prepare(
      "SELECT ref_code FROM enquiries WHERE phone_e164 = ? AND template_slug = ? AND created_at > ? ORDER BY created_at ASC LIMIT 1",
    )
      .bind(e.phone, e.template, since)
      .first<{ ref_code: string }>();

  let ref = (await findExisting())?.ref_code;

  if (!ref) {
    const dedupKey = await sha256Hex(`${e.phone}|${e.template}|${nowIso.slice(0, 10)}`);
    for (let attempt = 0; attempt < 3 && !ref; attempt++) {
      const id = deps.uuid();
      try {
        await env.INTAKE_DB.prepare(
          `INSERT INTO enquiries
             (id, ref_code, created_at, name, phone_e164, template_slug, message, consent_version, consent_at, dedup_key, status)
           VALUES
             (?, 'E-' || (SELECT COALESCE(MAX(CAST(SUBSTR(ref_code, 3) AS INTEGER)), 1000) + 1 FROM enquiries),
              ?, ?, ?, ?, ?, ?, ?, ?, 'new')`,
        )
          .bind(
            id,
            nowIso,
            e.name,
            e.phone,
            e.template,
            e.message ?? null,
            e.consentVersion,
            nowIso,
            dedupKey,
          )
          .run();
        ref = (
          await env.INTAKE_DB.prepare("SELECT ref_code FROM enquiries WHERE id = ?")
            .bind(id)
            .first<{ ref_code: string }>()
        )?.ref_code;
      } catch {
        // A unique clash: either a parallel double-submit (find it) or two refs collided (retry).
        ref = (await findExisting())?.ref_code;
      }
    }
  }

  if (!ref) {
    logLine("error", "enquiry_save_failed", { requestId });
    return errorResponse(
      "internal",
      "We could not save this. Please try again or message us on WhatsApp.",
      requestId,
    );
  }

  logLine("info", "enquiry_saved", { requestId, ref });

  if (input.isForm) {
    return new Response(null, {
      status: 303,
      headers: {
        Location: `${env.SITE_ORIGIN.replace(/\/+$/, "")}/thanks/?ref=${encodeURIComponent(ref)}`,
        "X-Request-Id": requestId,
      },
    });
  }
  return jsonResponse({ ok: true, ref }, 201, requestId);
}
