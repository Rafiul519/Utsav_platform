import { escapeHtml } from "@utsav/shared";
import { secureHeaders } from "../lib/http";
import { ADMIN_CSP } from "./layout";
import { SCENE_CSS, SCENE_SVG } from "./login-scene";

/**
 * Our own sign-in and "access denied" screens. The real login is done elsewhere; these pages only decide what
 * people SEE, and never explain how sign-in works. "/login" is public and holds no data and no form.
 * Styling is ONE <style> block allowed by its hash, so the strict CSP does not have to be opened.
 */
export type LoginKind = "signin" | "expired" | "denied";

const CSS = `:root{--ink:#1f0408;--wine:#4a1118;--deep:#240509;--rose:#e9a5b3;--blush:#f8d7dc;--cream:#fbf1f0;--gold:#d8a556;--goldl:#ffe59e}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:radial-gradient(ellipse at 50% 0,var(--wine),var(--deep) 70%)}
.card{width:100%;max-width:540px;background:var(--cream);border:1px solid rgba(216,165,86,.55);border-radius:18px;padding:30px 26px 24px;text-align:center;box-shadow:0 0 0 4px rgba(36,5,9,.55),0 24px 70px rgba(0,0,0,.5)}
.eyebrow{font:600 12px/1 Georgia,"Times New Roman",serif;letter-spacing:.32em;text-transform:uppercase;color:var(--gold);margin:0 0 10px}
h1{margin:0 0 6px;font:700 30px/1.15 Georgia,"Times New Roman",serif;color:var(--wine)}
.lead{margin:0 0 18px;color:#6f4a52;font-size:15px}
.btn{display:flex;align-items:center;justify-content:center;min-height:48px;margin-top:20px;border-radius:10px;background:linear-gradient(180deg,var(--wine),var(--deep));color:var(--goldl);font:700 16px/1 Georgia,"Times New Roman",serif;letter-spacing:.14em;text-transform:uppercase;text-decoration:none;border:1px solid var(--gold);box-shadow:0 8px 20px rgba(36,5,9,.35);transition:transform .18s,box-shadow .18s}
.btn:hover,.btn:focus-visible{transform:translateY(-1px);box-shadow:0 12px 26px rgba(36,5,9,.45)}
.btn:focus-visible{outline:3px solid rgba(216,165,86,.6);outline-offset:3px}
.badge{display:inline-flex;align-items:center;gap:7px;margin-top:16px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#7a6168}
.badge svg{width:14px;height:14px;fill:none;stroke:var(--gold);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.crest{width:58px;height:58px;margin:0 auto 14px;border-radius:50%;display:grid;place-items:center;background:#b00020;color:#fff;font:700 28px/1 Georgia,serif;border:2px solid var(--gold)}
.deny h1{color:#8a0f22}
@media(max-width:480px){.card{padding:24px 16px 20px}h1{font-size:25px}.btn{letter-spacing:.05em;font-size:15px}}
${SCENE_CSS}`;

const COPY: Record<LoginKind, { title: string; text: string; button: string }> = {
  signin: {
    title: "Utsav Admin",
    text: "Restricted command portal for authorized Utsav team members.",
    button: "Sign in",
  },
  expired: {
    title: "Session Ended",
    text: "For your protection, please sign in again to continue.",
    button: "Sign in",
  },
  denied: {
    title: "Access Denied",
    text: "This account is not authorized to open Utsav Admin.",
    button: "Use a different account",
  },
};

const LOCK = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;

async function sha256b64(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  let bin = "";
  for (const b of d) bin += String.fromCharCode(b);
  return btoa(bin);
}

export async function loginResponse(
  kind: LoginKind,
  requestId: string,
  status = 200,
  /** True when the person is already signed in with a wrong account: the button must sign them OUT first. */
  signedIn = false,
): Promise<Response> {
  const c = COPY[kind];
  const denied = kind === "denied";
  const href = signedIn ? "/cdn-cgi/access/logout" : "/";
  const art = denied ? `<div class="crest" aria-hidden="true">!</div>` : "";
  const stage = denied ? "" : `<div class="stage">${SCENE_SVG}</div>`;
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${escapeHtml(c.title)} | Utsav Admin</title><style>${CSS}</style></head>
<body class="${denied ? "deny" : ""}"><main class="card">${art}<p class="eyebrow">Utsav Sanctuary</p>
<h1>${escapeHtml(c.title)}</h1><p class="lead">${escapeHtml(c.text)}</p>${stage}
<a class="btn" href="${href}">${escapeHtml(c.button)}</a><div class="badge">${LOCK}<span>Protected Access</span></div></main></body></html>`;
  const h = secureHeaders(new Headers({ "Content-Type": "text/html; charset=utf-8" }), requestId);
  h.set(
    "Content-Security-Policy",
    ADMIN_CSP.replace("style-src 'self'", `style-src 'sha256-${await sha256b64(CSS)}'`),
  );
  return new Response(body, { status, headers: h });
}
