import { can } from "@utsav/shared";
import type { Deps, Env } from "./env";
import { html, plain, readForm, readMultipart, redirect, secureHeaders } from "./lib/http";
import { authenticate } from "./middleware/access-auth";
import { buildTokenOk } from "./middleware/build-token";
import { isSameOrigin, UUID_RE, verifyFormToken } from "./middleware/csrf-and-origin";
import { ROUTES } from "./routes/table";
import { buildSiteContent } from "./services/export.service";
import { ADMIN_JS } from "./views/admin-js";
import { ADMIN_CSS, page } from "./views/layout";
import { loginResponse } from "./views/login-page";

/**
 * The whole admin request pipeline, no framework (so tests can call it directly).
 * Order (Design 9.1): 1 Access token, 2 active staff, 3 role for this route,
 * 4 for POST: same origin, signed form token, idempotency key. Anything else: refused.
 */
export async function handle(
  req: Request,
  env: Env,
  deps: Deps,
  requestId: string,
): Promise<Response> {
  const url = new URL(req.url);
  // The ONE route that is not for staff: the showroom build reads public content with a bearer token.
  // Cloudflare Access must let this exact path through (a "bypass" rule); the token is what protects it.
  if (req.method === "GET" && url.pathname === "/export/site-content") {
    if (!buildTokenOk(req, env.BUILD_TOKEN)) return plain(401, "Unauthorized", requestId);
    try {
      return new Response(JSON.stringify(await buildSiteContent(env.CORE_DB)), {
        headers: secureHeaders(
          new Headers({
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          }),
          requestId,
        ),
      });
    } catch {
      return plain(500, "Export failed", requestId);
    }
  }
  if (req.method === "GET" && url.pathname === "/healthz") {
    return new Response(JSON.stringify({ ok: true }), {
      headers: secureHeaders(new Headers({ "Content-Type": "application/json" }), requestId),
    });
  }
  if (req.method !== "GET" && req.method !== "POST")
    return plain(405, "Method not allowed", requestId);

  // Public sign-in screen (Cloudflare Access needs a Bypass rule for exactly "/login").
  // "?denied=1" is where Access sends people whose email its policy refused (Access "block page" redirect).
  if (req.method === "GET" && url.pathname === "/login")
    return loginResponse(url.searchParams.get("denied") === "1" ? "denied" : "signin", requestId);

  const auth = await authenticate(req, env, deps);
  // 401 = no valid Access token (expired or missing); 403 = signed in, but not on the staff list or disabled.
  if (!auth.ok)
    return loginResponse(
      auth.status === 401 ? "expired" : "denied",
      requestId,
      auth.status,
      auth.status === 403,
    );
  const staff = auth.staff;

  if (req.method === "GET" && url.pathname === "/static/admin.css") {
    return new Response(ADMIN_CSS, {
      headers: secureHeaders(new Headers({ "Content-Type": "text/css; charset=utf-8" }), requestId),
    });
  }

  if (req.method === "GET" && url.pathname === "/static/admin.js") {
    return new Response(ADMIN_JS, {
      headers: secureHeaders(
        new Headers({ "Content-Type": "text/javascript; charset=utf-8" }),
        requestId,
      ),
    });
  }

  let matched: { route: (typeof ROUTES)[number]; params: Record<string, string> } | null = null;
  for (const route of ROUTES) {
    if (route.method !== req.method) continue;
    const m = route.pattern.exec(url.pathname);
    if (m) {
      matched = { route, params: { ...(m.groups ?? {}) } };
      break;
    }
  }
  if (!matched)
    return html(
      page({ title: "Nahi mila", staff, path: "", body: "<h2>Page nahi mila</h2>" }),
      requestId,
      404,
    );
  if (!can(staff.role, matched.route.action)) return plain(403, "Not allowed", requestId);

  let form: Record<string, string> | null = null;
  let file: Uint8Array | null = null;
  if (req.method === "POST") {
    if (!isSameOrigin(req, env.ADMIN_ORIGIN)) return plain(403, "Not allowed", requestId);
    const multi = matched.route.upload ? await readMultipart(req) : null;
    form = multi ? multi.fields : await readForm(req);
    file = multi?.file ?? null;
    if (!form) return plain(400, "Bad request", requestId);
    if (!(await verifyFormToken(env.FORM_TOKEN_KEY, staff.id, form.form_token ?? "", deps.now())))
      return plain(403, "Form expired. Reload the page.", requestId);
    if (!UUID_RE.test(form.idempotency_key ?? "")) return plain(400, "Bad request", requestId);
  }

  const out = await matched.route.handler({
    req,
    env,
    deps,
    staff,
    requestId,
    url,
    params: matched.params,
    form,
    file,
  });
  if ("redirect" in out) return redirect(out.redirect, requestId);
  return html(out.html, requestId, out.status ?? 200);
}
