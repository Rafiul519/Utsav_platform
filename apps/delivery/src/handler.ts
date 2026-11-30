import { isValidSlug, logLine, shortSiteRef } from "@utsav/shared";
import { type Deps, defaultDeps, type Env } from "./env";
import { csp } from "./lib/headers";
import { readServingPointer } from "./lib/pointer-reader";
import { assetResponse } from "./routes/assets";
import { robotsResponse } from "./routes/robots";
import { siteResponse } from "./routes/site";
import { sitemapResponse } from "./routes/sitemap";
import { unlockResponse } from "./routes/unlock";
import { PAGE_CSS } from "./views/shell";
import { unavailablePage } from "./views/unavailable-page";

/** The one neutral 404 for every failure (D-16). Same bytes whatever went wrong. */
function unavailable(env: Env, requestId: string): Response {
  return new Response(unavailablePage(env.CONTACT_TEXT), {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": csp(env.API_ORIGIN),
      "Cache-Control": "no-store",
      "X-Request-Id": requestId,
    },
  });
}

/** Everything Delivery does, as one plain function so tests can call it without a web framework. */
export async function handle(req: Request, env: Env, deps: Deps = defaultDeps): Promise<Response> {
  const requestId = deps.uuid();
  const started = Date.now();
  const url = new URL(req.url);
  const parts = url.pathname.split("/"); // ["", first, ...]
  const first = parts[1] ?? "";
  let siteRef = "-";
  let res: Response;

  try {
    const method = req.method;
    if (method !== "GET" && method !== "HEAD" && method !== "POST") {
      res = unavailable(env, requestId);
    } else if (method !== "POST" && url.pathname === "/robots.txt") {
      res = robotsResponse(url.origin);
    } else if (method !== "POST" && url.pathname === "/sitemap.xml") {
      res = await sitemapResponse(env.PUBLISHED);
    } else if (method !== "POST" && url.pathname === "/_p.css") {
      res = new Response(PAGE_CSS, {
        headers: {
          "Content-Type": "text/css; charset=utf-8",
          "Cache-Control": "public, max-age=86400",
        },
      });
    } else if (method !== "POST" && first === "_t") {
      res = (await assetResponse(env.PUBLISHED, url.pathname)) ?? unavailable(env, requestId);
    } else if (isValidSlug(first)) {
      siteRef = await shortSiteRef(first);
      const rest = parts.slice(2).join("/");
      if (parts.length === 2) {
        // /<slug> without the trailing slash: same redirect for every 16-char slug, so nothing leaks.
        res = new Response(null, { status: 308, headers: { Location: `/${first}/` } });
      } else {
        const now = deps.now();
        const pointer = await readServingPointer(env.PUBLISHED, first, now);
        if (!pointer) res = unavailable(env, requestId);
        else if (method === "POST") {
          res =
            rest === "unlock" && pointer.access.mode === "password"
              ? await unlockResponse(req, env, first, pointer, now, requestId)
              : unavailable(env, requestId);
        } else {
          res =
            (await siteResponse(req, env, first, rest, pointer, now, requestId)) ??
            unavailable(env, requestId);
        }
      }
    } else {
      res = unavailable(env, requestId);
    }
  } catch {
    logLine("error", "delivery_error", { requestId, site: siteRef });
    res = unavailable(env, requestId); // never a stack trace, never a different page
  }

  // One line per request: id, short site reference (never the slug), status, time.
  logLine("info", "request", {
    requestId,
    site: siteRef,
    status: res.status,
    ms: Date.now() - started,
  });
  return res;
}
