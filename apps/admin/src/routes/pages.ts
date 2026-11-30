import { type OrderStatus, escapeAttr, escapeHtml, nextStatuses, can } from "@utsav/shared";
import type { Role, TemplateManifest } from "@utsav/shared";
import type { Deps, Env, Staff } from "../env";
import { clockLabel, formatIst } from "../lib/time";
import { issueFormToken } from "../middleware/csrf-and-origin";
import { dismissEnquiry, importEnquiry, createOrder, saveDetails, transitionOrder } from "../services/order.service";
import { hidden, page } from "../views/layout";

export interface Ctx {
  req: Request;
  env: Env;
  deps: Deps;
  staff: Staff;
  requestId: string;
  url: URL;
  params: Record<string, string>;
  form: Record<string, string> | null;
}
export type Out = { html: string; status?: number } | { redirect: string };

const e = escapeHtml;
const num = (s: string | undefined): number | null => (s !== undefined && /^\d{1,7}$/.test(s) ? Number(s) : null);
const maskPhone = (p: string, role: Role) => (role === "viewer" ? `${p.slice(0, 3)}******${p.slice(-2)}` : p);

async function tok(c: Ctx) {
  return hidden(await issueFormToken(c.env.FORM_TOKEN_KEY, c.staff.id, c.deps.now()), c.deps.uuid());
}
const flashFrom = (u: URL) => {
  const m = u.searchParams.get("m");
  const msg = (u.searchParams.get("e") ?? "").slice(0, 200);
  return m === "saved" ? { kind: "ok" as const, text: "Save ho gaya." } : m ? { kind: "err" as const, text: msg || "Kuch gadbad hui." } : undefined;
};

export async function dashboard(c: Ctx): Promise<Out> {
  const rows = (
    await c.env.CORE_DB.prepare("SELECT status, COUNT(*) n FROM orders GROUP BY status").all<{ status: string; n: number }>()
  ).results;
  const newEnq = await c.env.INTAKE_DB.prepare("SELECT COUNT(*) n FROM enquiries WHERE status='new'").first<{ n: number }>();
  const clocks = (
    await c.env.CORE_DB.prepare(
      "SELECT id, ref_code, clock_started_at FROM orders WHERE status='building' AND clock_started_at IS NOT NULL ORDER BY clock_started_at LIMIT 20",
    ).all<{ id: string; ref_code: string; clock_started_at: string }>()
  ).results;
  const now = c.deps.now();
  const body = `<h2>Dashboard</h2><div class="card"><b>Nayi enquiries:</b> ${newEnq?.n ?? 0} (<a href="/inbox">Inbox</a>)</div>
<div class="card"><h3>Orders status ke hisaab se</h3><table><tr><th>Status</th><th>Count</th></tr>${rows
    .map((r) => `<tr><td>${e(r.status)}</td><td>${r.n}</td></tr>`)
    .join("")}</table></div>
<div class="card"><h3>24-ghante ki clock</h3><table><tr><th>Order</th><th>Bacha samay</th></tr>${clocks
    .map((o) => {
      const k = clockLabel(o.clock_started_at, now);
      return `<tr><td><a href="/orders/${escapeAttr(o.id)}">${e(o.ref_code)}</a></td><td class="${k.late ? "late" : k.soon ? "soon" : ""}">${e(k.text)}</td></tr>`;
    })
    .join("")}</table></div>`;
  return { html: page({ title: "Dashboard", staff: c.staff, path: "/", body }) };
}

export async function inbox(c: Ctx): Promise<Out> {
  const list = (
    await c.env.INTAKE_DB.prepare(
      "SELECT id, ref_code, created_at, name, phone_e164, template_slug FROM enquiries WHERE status='new' ORDER BY created_at LIMIT 100",
    ).all<{ id: string; ref_code: string; created_at: string; name: string; phone_e164: string; template_slug: string }>()
  ).results;
  const canAct = can(c.staff.role, "inbox.import");
  const parts: string[] = [];
  for (const q of list) {
    const form = canAct
      ? `<form method="post" action="/inbox/${escapeAttr(q.id)}/import">${await tok(c)}
<div class="row"><input name="template" placeholder="template slug (agar general ho)" value="${q.template_slug === "general" ? "" : escapeAttr(q.template_slug)}">
<select name="lang"><option value="en">English</option><option value="hi">Hindi</option></select>
<input name="days" value="90" size="4"><input name="price" placeholder="price" size="6"><button>Import</button></div></form>
<form method="post" action="/inbox/${escapeAttr(q.id)}/dismiss">${await tok(c)}<button class="alt">Dismiss</button></form>`
      : "";
    parts.push(`<div class="card"><b>${e(q.ref_code)}</b> ${e(q.name)} ${e(maskPhone(q.phone_e164, c.staff.role))} <span class="badge">${e(q.template_slug)}</span><br>${e(formatIst(q.created_at))}${form}</div>`);
  }
  const body = `<h2>Inbox</h2>${parts.join("") || "<p>Koi nayi enquiry nahi.</p>"}`;
  return { html: page({ title: "Inbox", staff: c.staff, path: "/inbox", body, flash: flashFrom(c.url) }) };
}

function result(c: Ctx, r: { ok: boolean; message?: string }, okTo: string, back: string): Out {
  return r.ok ? { redirect: `${okTo}?m=saved` } : { redirect: `${back}?m=err&e=${encodeURIComponent((r as { message: string }).message).slice(0, 200)}` };
}

export async function importPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const r = await importEnquiry(
    c.env,
    c.staff,
    {
      enquiryId: c.params.id ?? "",
      templateSlug: f.template?.trim() || undefined,
      lang: f.lang === "hi" ? "hi" : "en",
      lifetimeDays: num(f.days) ?? 0,
      priceAmountInr: f.price ? num(f.price) : null,
      idempotencyKey: f.idempotency_key ?? "",
      ackDuplicate: f.ack === "1",
    },
    c.requestId,
    c.deps,
  );
  return r.ok ? { redirect: `/orders/${r.value.orderId}?m=saved` } : result(c, r, "/inbox", "/inbox");
}

export async function dismissPost(c: Ctx): Promise<Out> {
  return result(c, await dismissEnquiry(c.env, c.staff, c.params.id ?? "", c.requestId, c.deps), "/inbox", "/inbox");
}

export async function ordersList(c: Ctx): Promise<Out> {
  const st = c.url.searchParams.get("status");
  const rows = (
    await c.env.CORE_DB.prepare(
      `SELECT o.id, o.ref_code, o.status, o.updated_at, o.clock_started_at, c.name, c.phone_e164
       FROM orders o JOIN customers c ON c.id = o.customer_id
       ${st ? "WHERE o.status = ?" : ""} ORDER BY o.updated_at DESC LIMIT 100`,
    )
      .bind(...(st ? [st] : []))
      .all<{ id: string; ref_code: string; status: string; updated_at: string; clock_started_at: string | null; name: string; phone_e164: string }>()
  ).results;
  const now = c.deps.now();
  const body = `<h2>Orders</h2>${can(c.staff.role, "orders.create") ? '<p><a href="/orders/new">+ Naya order</a></p>' : ""}
<table><tr><th>Ref</th><th>Customer</th><th>Status</th><th>Clock</th><th>Updated</th></tr>${rows
    .map((o) => {
      const k = o.status === "building" ? clockLabel(o.clock_started_at, now) : null;
      return `<tr><td><a href="/orders/${escapeAttr(o.id)}">${e(o.ref_code)}</a></td><td>${e(o.name)}<br>${e(maskPhone(o.phone_e164, c.staff.role))}</td>
<td><span class="badge">${e(o.status)}</span></td><td class="${k?.late ? "late" : k?.soon ? "soon" : ""}">${e(k?.text ?? "")}</td><td>${e(formatIst(o.updated_at))}</td></tr>`;
    })
    .join("")}</table>`;
  return { html: page({ title: "Orders", staff: c.staff, path: "/orders", body }) };
}

export async function orderNewForm(c: Ctx): Promise<Out> {
  const t = (await c.env.CORE_DB.prepare("SELECT slug, name FROM templates WHERE status='active' ORDER BY name").all<{ slug: string; name: string }>()).results;
  const body = `<h2>Naya order</h2><form method="post" action="/orders/new">${await tok(c)}
<label>Naam</label><input name="name" maxlength="80" required>
<label>Phone</label><input name="phone" required>
<label>Template</label><select name="template">${t.map((x) => `<option value="${escapeAttr(x.slug)}">${e(x.name)}</option>`).join("")}</select>
<label>Language</label><select name="lang"><option value="en">English</option><option value="hi">Hindi</option></select>
<label>Source</label><select name="source"><option value="whatsapp">WhatsApp</option><option value="phone">Phone</option></select>
<label>Din (site kitne din chalegi)</label><input name="days" value="90">
<label>Price (Rs)</label><input name="price">
<label>Consent note (customer ne kab/kaise haan kaha)</label><textarea name="consent_note" maxlength="500" required></textarea>
<label><input type="checkbox" name="ack" value="1"> Is number ka order pehle se khula ho to bhi naya banao</label>
<p><button>Order banao</button></p></form>`;
  return { html: page({ title: "Naya order", staff: c.staff, path: "/orders", body, flash: flashFrom(c.url) }) };
}

export async function orderNewPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const source = f.source === "phone" ? "phone" : "whatsapp";
  const r = await createOrder(
    c.env,
    c.staff,
    {
      name: f.name ?? "",
      phone: f.phone ?? "",
      templateSlug: f.template ?? "",
      lang: f.lang === "hi" ? "hi" : "en",
      lifetimeDays: num(f.days) ?? 0,
      priceAmountInr: f.price ? num(f.price) : null,
      source,
      consentChannel: source === "phone" ? "phone_note" : "whatsapp_note",
      consentNote: f.consent_note,
      ackDuplicate: f.ack === "1",
      idempotencyKey: f.idempotency_key ?? "",
    },
    c.requestId,
    c.deps,
  );
  return r.ok ? { redirect: `/orders/${r.value.orderId}?m=saved` } : result(c, r, "/orders", "/orders/new");
}

export async function orderDetail(c: Ctx): Promise<Out> {
  const o = await c.env.CORE_DB.prepare(
    `SELECT o.*, c.name AS cname, c.phone_e164 AS phone, tv.manifest FROM orders o
     JOIN customers c ON c.id = o.customer_id JOIN template_versions tv ON tv.id = o.template_version_id WHERE o.id = ?`,
  )
    .bind(c.params.id ?? "")
    .first<Record<string, string | number | null>>();
  if (!o) return { html: page({ title: "Nahi mila", staff: c.staff, path: "/orders", body: "<h2>Order nahi mila</h2>" }), status: 404 };
  const manifest = JSON.parse(String(o.manifest)) as TemplateManifest;
  const data = JSON.parse(String(o.data)) as Record<string, unknown>;
  const hist = (
    await c.env.CORE_DB.prepare("SELECT from_status, to_status, at, note FROM order_status_history WHERE order_id = ? ORDER BY at, rowid")
      .bind(o.id)
      .all<{ from_status: string | null; to_status: string; at: string; note: string | null }>()
  ).results;
  const canMove = can(c.staff.role, "orders.transition");
  const moves = nextStatuses(o.status as OrderStatus).filter((s) =>
    ["collecting", "building", "cancelled"].includes(s) || (o.status === "new" && s === "cancelled"),
  );
  const moveForms = canMove
    ? (
        await Promise.all(
          moves.map(
            async (to) => `<form method="post" action="/orders/${escapeAttr(o.id)}/transition" class="row">${await tok(c)}
<input type="hidden" name="to" value="${escapeAttr(to)}"><input type="hidden" name="version" value="${o.version}">
<input name="note" placeholder="${to === "cancelled" ? "note zaroori" : "note (optional)"}"><button>${e(to)}</button></form>`,
          ),
        )
      ).join("")
    : "";
  const fields = manifest.fields
    .filter((f) => f.type !== "photo" && f.type !== "photos" && f.type !== "music")
    .map((f) => {
      const v = String(data[f.key] ?? "");
      const lab = `<label>${e(f.label.en)}${f.required ? " *" : ""}</label>`;
      if (f.type === "choice")
        return `${lab}<select name="f_${escapeAttr(f.key)}"><option value=""></option>${(f.options ?? []).map((x) => `<option${x === v ? " selected" : ""}>${e(x)}</option>`).join("")}</select>`;
      if (f.type === "textarea") return `${lab}<textarea name="f_${escapeAttr(f.key)}">${e(v)}</textarea>`;
      return `${lab}<input name="f_${escapeAttr(f.key)}" value="${escapeAttr(v)}"${f.type === "date" ? ' placeholder="YYYY-MM-DD"' : f.type === "time" ? ' placeholder="HH:MM"' : ""}>`;
    })
    .join("");
  const editable = can(c.staff.role, "orders.edit") && ["new", "collecting", "building", "in_preview"].includes(String(o.status));
  const body = `<h2>${e(o.ref_code)} <span class="badge">${e(o.status)}</span></h2>
<div class="card">${e(o.cname)} | ${e(maskPhone(String(o.phone), c.staff.role))} | ${e(o.lang)} | ${e(o.lifetime_days)} din | Rs ${e(o.price_amount_inr ?? "-")}<br>
Clock: ${e(clockLabel(o.clock_started_at as string | null, c.deps.now()).text)}</div>
${moveForms ? `<div class="card"><h3>Status badlo</h3>${moveForms}</div>` : ""}
${
  editable
    ? `<div class="card"><h3>Details</h3><form method="post" action="/orders/${escapeAttr(o.id)}/details">${await tok(c)}<input type="hidden" name="version" value="${o.version}">${fields}
<label>Din</label><input name="days" value="${e(o.lifetime_days)}"><label>Price (Rs)</label><input name="price" value="${e(o.price_amount_inr ?? "")}"><p><button>Save</button></p></form>
<p>Photos aur music ka upload agle bhag (Part B) me aayega.</p></div>`
    : ""
}
<div class="card"><h3>History</h3><table>${hist.map((h) => `<tr><td>${e(formatIst(h.at))}</td><td>${e(h.from_status ?? "-")} → ${e(h.to_status)}</td><td>${e(h.note ?? "")}</td></tr>`).join("")}</table></div>`;
  return { html: page({ title: String(o.ref_code), staff: c.staff, path: "/orders", body, flash: flashFrom(c.url) }) };
}

export async function transitionPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const id = c.params.id ?? "";
  const r = await transitionOrder(
    c.env,
    c.staff,
    { orderId: id, to: (f.to ?? "") as OrderStatus, expectedVersion: num(f.version) ?? -1, note: f.note, idempotencyKey: f.idempotency_key ?? "" },
    c.requestId,
    c.deps,
  );
  return result(c, r, `/orders/${id}`, `/orders/${id}`);
}

export async function detailsPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const id = c.params.id ?? "";
  const data: Record<string, unknown> = {};
  const clearKeys: string[] = [];
  for (const [k, v] of Object.entries(f)) {
    if (!k.startsWith("f_")) continue;
    if (v.trim() === "") clearKeys.push(k.slice(2));
    else data[k.slice(2)] = v;
  }
  const r = await saveDetails(
    c.env,
    c.staff,
    {
      orderId: id,
      expectedVersion: num(f.version) ?? -1,
      data,
      clearKeys,
      lifetimeDays: num(f.days) ?? undefined,
      priceAmountInr: f.price === undefined ? undefined : f.price === "" ? null : num(f.price),
      idempotencyKey: f.idempotency_key ?? "",
    },
    c.requestId,
    c.deps,
  );
  return result(c, r, `/orders/${id}`, `/orders/${id}`);
}

