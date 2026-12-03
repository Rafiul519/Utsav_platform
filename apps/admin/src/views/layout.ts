import { can, escapeAttr, escapeHtml, type Role } from "@utsav/shared";
import type { Staff } from "../env";

/** Strict CSP: no inline style, no inline script. All CSS comes from /static/admin.css. */
export const ADMIN_CSP = [
  "default-src 'none'",
  "img-src 'self'",
  "style-src 'self'",
  "script-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

export const ADMIN_CSS = `
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#faf6f3;color:#2a1a20;display:flex;min-height:100vh}
nav{width:232px;background:#5b1a2e;color:#fff;padding:20px 0;flex:none}
nav h1{font-size:18px;margin:0 20px 16px;font-weight:600}
nav a{display:block;padding:10px 20px;color:#f3dfe4;text-decoration:none}
nav a:hover,nav a.on{background:#7a2a42;color:#fff}
nav .who{margin:20px 20px 0;font-size:12px;color:#d9b8c1}
main{flex:1;padding:24px 32px;max-width:1100px}
h2{margin-top:0;color:#5b1a2e}
table{border-collapse:collapse;width:100%;background:#fff}
th,td{padding:8px 10px;border-bottom:1px solid #eadde1;text-align:left;vertical-align:top}
th{background:#f4e9ec;font-weight:600}
.card{background:#fff;border:1px solid #eadde1;border-radius:8px;padding:16px;margin-bottom:16px}
.late{color:#b00020;font-weight:600}.soon{color:#a65b00;font-weight:600}
.badge{display:inline-block;padding:2px 8px;border-radius:10px;background:#f4e9ec;font-size:12px}
.err{background:#fde8ea;border:1px solid #e9a3ab;padding:10px;border-radius:6px;margin-bottom:12px}
.ok{background:#e8f5ea;border:1px solid #a3d6ab;padding:10px;border-radius:6px;margin-bottom:12px}
label{display:block;margin:10px 0 4px;font-weight:600}
input,select,textarea{width:100%;max-width:420px;padding:8px;border:1px solid #cdb9bf;border-radius:6px;font:inherit}
input[type=checkbox]{width:auto}
button{background:#5b1a2e;color:#fff;border:0;padding:9px 16px;border-radius:6px;font:inherit;cursor:pointer}
button.alt{background:#8a6b74}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
@media(max-width:700px){body{display:block}nav{width:auto}main{padding:16px}}

.field{margin:16px 0}.field label{margin:0 0 2px}
.req{color:#b00020;font-weight:700}.opt{font-size:12px;font-weight:400;color:#8a6b74;margin-left:4px}
.hint{font-size:13px;color:#7a6168;margin:2px 0 6px}
.count{display:block;text-align:right;max-width:420px;font-size:12px;color:#8a6b74}.count.near{color:#a65b00;font-weight:600}
.details-form input,.details-form select,.details-form textarea{max-width:560px}
.details-form textarea{min-height:110px}
.needs{border-color:#e08a95;background:#fff7f8}
.invalid{border-color:#b00020;background:#fde8ea;outline:2px solid #f3b6bd}
.fe{color:#b00020;font-size:13px;margin-top:4px}
.progress{display:inline-block;padding:2px 10px;border-radius:10px;background:#fde8ea;color:#b00020;font-weight:600}.progress.full{background:#e8f5ea;color:#1b6b2a}
.badge.good{background:#e8f5ea;color:#1b6b2a}.badge.bad{background:#fde8ea;color:#b00020}
.photo-block{border-top:1px solid #eadde1;padding:12px 0}.photo-block h4{margin:0 0 4px}
.count-chip{font-size:12px;font-weight:600;background:#f4e9ec;padding:2px 8px;border-radius:10px;margin-left:6px}
.ph-list{list-style:none;padding:0;margin:8px 0}.ph-list li{display:flex;gap:8px;align-items:center;padding:4px 0}
form.inline{display:inline}button.small{padding:3px 10px;font-size:13px}
form.upload{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
button[disabled]{opacity:.6;cursor:wait}
.toast{position:fixed;top:16px;right:16px;max-width:380px;z-index:99;padding:12px 16px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.2);cursor:pointer;font-weight:600}
@media(max-width:700px){.toast{left:16px;right:16px;max-width:none}}
`;

const NAV: Array<{ href: string; label: string; action: Parameters<typeof can>[1] }> = [
  { href: "/", label: "Dashboard", action: "dashboard.view" },
  { href: "/inbox", label: "Inbox", action: "inbox.view" },
  { href: "/orders", label: "Orders", action: "orders.view" },
  { href: "/customers", label: "Customers", action: "customers.view" },
  { href: "/problems", label: "Problems", action: "problems.view" },
  { href: "/reports", label: "Reports", action: "reports.view" },
  { href: "/blog", label: "Blog", action: "blog.view" },
  { href: "/offers", label: "Offers", action: "offer.view" },
  { href: "/redirects", label: "Redirects", action: "blog.view" },
  { href: "/pricing", label: "Pricing", action: "pricing.view" },
  { href: "/templates", label: "Templates", action: "templates.view" },
  { href: "/staff", label: "Staff", action: "staff.manage" },
  { href: "/audit", label: "Audit", action: "audit.view" },
  { href: "/health", label: "Health", action: "health.view" },
];

export function page(opts: {
  title: string;
  staff: Staff;
  path: string;
  body: string;
  flash?: { kind: "ok" | "err"; text: string };
}): string {
  const links = NAV.filter((n) => can(opts.staff.role as Role, n.action))
    .map(
      (n) =>
        `<a href="${escapeAttr(n.href)}"${n.href === opts.path ? ' class="on"' : ""}>${escapeHtml(n.label)}</a>`,
    )
    .join("");
  const flash = opts.flash
    ? `<div class="${opts.flash.kind}">${escapeHtml(opts.flash.text)}</div>`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${escapeHtml(opts.title)} | Utsav Admin</title>
<link rel="stylesheet" href="/static/admin.css"><script src="/static/admin.js" defer></script></head><body>
<nav><h1>Utsav Admin</h1>${links}<div class="who">${escapeHtml(opts.staff.name)}<br>${escapeHtml(opts.staff.role)}</div></nav>
<main>${flash}${opts.body}</main></body></html>`;
}

/** Every POST form carries the signed token and a fresh idempotency key. */
export function hidden(formToken: string, idemKey: string): string {
  return `<input type="hidden" name="form_token" value="${escapeAttr(formToken)}"><input type="hidden" name="idempotency_key" value="${escapeAttr(idemKey)}">`;
}
