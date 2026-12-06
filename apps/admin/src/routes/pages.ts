import type { Role, TemplateManifest } from "@utsav/shared";
import { can, escapeAttr, escapeHtml, nextStatuses, type OrderStatus } from "@utsav/shared";
import type { Deps, Env, Staff } from "../env";
import { eraseOrder, replayErasureLedger } from "../jobs/erase";
import { type CkLang, checklistText, manifestFor, whatsappLink } from "../lib/checklist";
import { groupPassword } from "../lib/password";
import { clockLabel, formatIst } from "../lib/time";
import { issueFormToken } from "../middleware/csrf-and-origin";
import { importLinkApprovals, recordStaffApproval } from "../services/approval.service";
import { deleteMedia, reorderMedia, uploadMedia } from "../services/media.service";
import {
  createOrder,
  dismissEnquiry,
  importEnquiry,
  PAYMENT_VALUES,
  saveDetails,
  setPayment,
  transitionOrder,
} from "../services/order.service";
import { createPreview } from "../services/preview.service";
import {
  CONSENT_HOW,
  publishOrder,
  REASON_CODES,
  reactivateSite,
  renewSite,
  resetPassword,
  revokeLink,
  setGoogleVisibility,
  withdrawSite,
} from "../services/site.service";
import { hidden, icon, page, searchBox } from "../views/layout";

export interface Ctx {
  req: Request;
  env: Env;
  deps: Deps;
  staff: Staff;
  requestId: string;
  url: URL;
  params: Record<string, string>;
  form: Record<string, string> | null;
  file: Uint8Array | null;
}
export type Out = { html: string; status?: number } | { redirect: string };

const e = escapeHtml;
export const num = (s: string | undefined): number | null =>
  s !== undefined && /^\d{1,7}$/.test(s) ? Number(s) : null;
export const maskPhone = (p: string, role: Role) =>
  role === "viewer" ? `${p.slice(0, 3)}******${p.slice(-2)}` : p;

export async function tok(c: Ctx) {
  return hidden(
    await issueFormToken(c.env.FORM_TOKEN_KEY, c.staff.id, c.deps.now()),
    c.deps.uuid(),
  );
}
export const flashFrom = (u: URL) => {
  const m = u.searchParams.get("m");
  const msg = (u.searchParams.get("e") ?? "").slice(0, 400);
  return m === "saved"
    ? { kind: "ok" as const, text: "Save ho gaya." }
    : m === "info"
      ? { kind: "ok" as const, text: msg || "Ho gaya." }
      : m
        ? { kind: "err" as const, text: msg || "Kuch gadbad hui." }
        : undefined;
};

type QueueFilter = "overdue" | "building" | "approval" | "ready";
const QUEUE_FILTERS: QueueFilter[] = ["overdue", "building", "approval", "ready"];
const QUEUE_STATUSES = new Set(["building", "in_preview", "approved"]);
const QUEUE_SHOWN = 40;

interface QueueRow {
  id: string;
  ref_code: string;
  status: string;
  clock_started_at: string | null;
  status_changed_at: string;
  name: string;
}

interface QueueItem {
  id: string;
  ref: string;
  name: string;
  status: "building" | "in_preview" | "approved";
  late: boolean;
  action: string;
  clock: string;
  tone: "late" | "soon" | "";
  sortAt: number;
}

interface TileSpec {
  href: string;
  glyph: string;
  value: number;
  label: string;
  note?: string;
  alert?: boolean;
}

function queueFilter(raw: string | null): QueueFilter | null {
  for (const f of QUEUE_FILTERS) {
    if (f === raw) return f;
  }
  return null;
}

function inFilter(o: QueueItem, f: QueueFilter | null): boolean {
  if (f === null) return true;
  if (f === "overdue") return o.late;
  if (f === "building") return o.status === "building";
  if (f === "approval") return o.status === "in_preview";
  return o.status === "approved";
}

/** Overdue first, then orders still on the 24-hour clock, then waiting for approval, then ready to publish. */
function queueRank(o: QueueItem): number {
  if (o.late) return 0;
  if (o.status === "building") return 1;
  return o.status === "in_preview" ? 2 : 3;
}

/** "5m", "3h" or "2d": how long ago, for the orders that have no 24-hour clock. */
function ago(iso: string, now: Date): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "-";
  const mins = Math.max(0, Math.floor((now.getTime() - t) / 60_000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function buildQueue(rows: QueueRow[], now: Date): QueueItem[] {
  const items: QueueItem[] = [];
  for (const o of rows) {
    const changed = Date.parse(o.status_changed_at) || 0;
    if (o.status === "building") {
      const k = clockLabel(o.clock_started_at, now);
      items.push({
        id: o.id,
        ref: o.ref_code,
        name: o.name,
        status: "building",
        late: k.late,
        action: "Build the site and send a preview",
        clock: k.text,
        tone: k.late ? "late" : k.soon ? "soon" : "",
        sortAt: Date.parse(o.clock_started_at ?? "") || changed,
      });
    } else if (o.status === "in_preview") {
      items.push({
        id: o.id,
        ref: o.ref_code,
        name: o.name,
        status: "in_preview",
        late: false,
        action: "Follow up for the customer's approval",
        clock: `waiting ${ago(o.status_changed_at, now)}`,
        tone: "",
        sortAt: changed,
      });
    } else if (o.status === "approved") {
      items.push({
        id: o.id,
        ref: o.ref_code,
        name: o.name,
        status: "approved",
        late: false,
        action: "Publish the site",
        clock: `ready ${ago(o.status_changed_at, now)}`,
        tone: "",
        sortAt: changed,
      });
    }
  }
  items.sort((a, b) => queueRank(a) - queueRank(b) || a.sortAt - b.sortAt);
  return items;
}

function tile(t: TileSpec): string {
  const cls = t.alert ? "tile alert" : "tile";
  const note = t.note ? `<span class="note">${e(t.note)}</span>` : "";
  return `<a class="${cls}" href="${escapeAttr(t.href)}">${t.glyph}<span class="num">${t.value}</span><span class="lbl">${e(t.label)}</span>${note}</a>`;
}

function chip(href: string, label: string, n: number, on: boolean): string {
  const cls = on ? "chip on" : "chip";
  const cur = on ? ' aria-current="true"' : "";
  return `<a class="${cls}" href="${escapeAttr(href)}"${cur}>${e(label)} <span class="n">${n}</span></a>`;
}

function queueRow(o: QueueItem): string {
  const cls = o.late ? "qrow is-late" : "qrow";
  const tone = o.tone ? ` ${o.tone}` : "";
  return `<a class="${cls}" href="/orders/${escapeAttr(o.id)}"><span class="qref">${e(o.ref)}</span><span class="qname">${e(o.name)}</span><span class="qact">${e(o.action)}</span><span class="qclock${tone}">${e(o.clock)}</span></a>`;
}

export async function dashboard(c: Ctx): Promise<Out> {
  const rows = (
    await c.env.CORE_DB.prepare("SELECT status, COUNT(*) n FROM orders GROUP BY status").all<{
      status: string;
      n: number;
    }>()
  ).results;
  const newEnq = await c.env.INTAKE_DB.prepare(
    "SELECT COUNT(*) n FROM enquiries WHERE status='new'",
  ).first<{ n: number }>();
  const queueRows = (
    await c.env.CORE_DB.prepare(
      `SELECT o.id, o.ref_code, o.status, o.clock_started_at, o.status_changed_at, c.name
       FROM orders o JOIN customers c ON c.id = o.customer_id
       WHERE o.status IN ('building','in_preview','approved')
       ORDER BY o.status_changed_at LIMIT 500`,
    ).all<QueueRow>()
  ).results;
  const now = c.deps.now();
  const byStatus = new Map<string, number>();
  for (const r of rows) {
    byStatus.set(r.status, r.n);
  }
  const count = (s: string) => byStatus.get(s) ?? 0;
  const enquiries = newEnq?.n ?? 0;
  const queue = buildQueue(queueRows, now);
  const overdue = queue.filter((o) => o.late).length;
  const activeTotal = count("building") + count("in_preview") + count("approved");
  const filter = queueFilter(c.url.searchParams.get("filter"));
  const shown = queue.filter((o) => inFilter(o, filter));

  const specs: TileSpec[] = [
    { href: "/inbox", glyph: icon("inbox"), value: enquiries, label: "New enquiries" },
    {
      href: "/orders?status=in_preview",
      glyph: icon("clock"),
      value: count("in_preview"),
      label: "Waiting for customer approval",
    },
    {
      href: "/?filter=overdue",
      glyph: icon("alert"),
      value: overdue,
      label: "Overdue clocks",
      note: overdue > 0 ? "Needs action now" : "All on time",
      alert: overdue > 0,
    },
    {
      href: "/orders?status=live",
      glyph: icon("globe"),
      value: count("live"),
      label: "Live sites",
    },
  ];
  let tiles = "";
  for (const t of specs) {
    tiles += tile(t);
  }

  const chipSpecs: Array<{ key: QueueFilter | null; label: string; n: number }> = [
    { key: null, label: "All active", n: activeTotal },
    { key: "building", label: "In build", n: count("building") },
    { key: "approval", label: "Awaiting approval", n: count("in_preview") },
    { key: "overdue", label: "Overdue SLA", n: overdue },
    { key: "ready", label: "Ready to launch", n: count("approved") },
  ];
  let chips = "";
  for (const s of chipSpecs) {
    const href = s.key === null ? "/" : `/?filter=${s.key}`;
    chips += chip(href, s.label, s.n, s.key === filter);
  }

  let list = "";
  for (const o of shown.slice(0, QUEUE_SHOWN)) {
    list += queueRow(o);
  }
  const head = `<div class="qhead" aria-hidden="true"><span>Order</span><span>Client</span><span>Required action</span><span>Clock</span></div>`;
  let queueHtml = `<div class="qempty">Nothing needs attention here right now.</div>`;
  if (list) queueHtml = `${head}${list}`;
  let more = "";
  if (shown.length > QUEUE_SHOWN) {
    more = `<p class="qmore">Showing the first ${QUEUE_SHOWN} of ${shown.length}. <a href="/orders">Open all orders</a> for the full list.</p>`;
  }

  let others = "";
  for (const r of rows) {
    if (QUEUE_STATUSES.has(r.status)) continue;
    others += `<a class="chip" href="/orders?status=${escapeAttr(r.status)}">${e(r.status.replace("_", " "))} <span class="n">${r.n}</span></a>`;
  }
  let otherBlock = "";
  if (others) {
    otherBlock = `<p class="other-head">Other orders</p><div class="chips quiet">${others}</div>`;
  }

  let actions = "";
  if (can(c.staff.role, "orders.create")) {
    actions += `<a class="btn" href="/orders/new">New order</a>`;
  }
  if (can(c.staff.role, "inbox.view")) {
    actions += `<a class="btn ghost" href="/inbox">Open inbox</a>`;
  }
  const sub = `${activeTotal} active ${activeTotal === 1 ? "order" : "orders"}`;

  const body = `<div class="page-head"><div><h2>Dashboard</h2><p class="sub">${sub}</p></div><div class="actions">${actions}</div></div>
<div class="tiles">${tiles}</div>
<div class="section-head"><h3>Needs attention</h3></div>
<div class="chips">${chips}</div>
<div class="queue">${queueHtml}</div>${more}${otherBlock}`;
  return {
    html: page({
      title: "Dashboard",
      staff: c.staff,
      path: "/",
      body,
      inboxCount: enquiries,
    }),
  };
}

/** "What the customer must send" for the template they picked: send on WhatsApp or copy (Hindi and English). */
function checklistPanel(q: { id: string; name: string; phone_e164: string; template_slug: string }): string {
  const m = manifestFor(q.template_slug);
  const block = (lang: CkLang, title: string) => {
    const text = checklistText(m, lang, q.name);
    const id = `ck-${q.id.replace(/[^A-Za-z0-9_-]/g, "")}-${lang}`;
    const wa = whatsappLink(q.phone_e164, text);
    return `<div class="ck-block"><div class="ck-h">${title}</div><textarea id="${id}" class="ck-text" rows="11" readonly>${e(text)}</textarea>
<div class="ck-actions"><a class="btn" href="${escapeAttr(wa)}" target="_blank" rel="noopener noreferrer">WhatsApp pe bhejo</a><button type="button" class="btn ghost" data-copy-from="${id}">Copy</button></div></div>`;
  };
  return `<details class="enq-ck"><summary>Customer ko checklist bhejo</summary><div class="ck-grid">${block("hi", "हिन्दी")}${block("en", "English")}</div></details>`;
}

export async function inbox(c: Ctx): Promise<Out> {
  const list = (
    await c.env.INTAKE_DB.prepare(
      "SELECT id, ref_code, created_at, name, phone_e164, template_slug FROM enquiries WHERE status='new' ORDER BY created_at LIMIT 100",
    ).all<{
      id: string;
      ref_code: string;
      created_at: string;
      name: string;
      phone_e164: string;
      template_slug: string;
    }>()
  ).results;
  const canAct = can(c.staff.role, "inbox.import");
  const parts: string[] = [];
  for (const q of list) {
    let form = "";
    if (canAct) {
      const tpl = q.template_slug === "general" ? "" : escapeAttr(q.template_slug);
      form = `<div class="enq-body"><form method="post" action="/inbox/${escapeAttr(q.id)}/import" class="enq-form">${await tok(c)}
<div class="enq-grid"><label>Template<input name="template" placeholder="slug (if general)" value="${tpl}"></label>
<label>Language<select name="lang"><option value="en">English</option><option value="hi">Hindi</option></select></label>
<label>Days live<input name="days" value="90" inputmode="numeric"></label>
<label>Price (INR)<input name="price" placeholder="price" inputmode="numeric"></label></div>
<button class="enq-import">Import</button></form>
<form method="post" action="/inbox/${escapeAttr(q.id)}/dismiss" class="enq-dismiss">${await tok(c)}<button class="linkbtn">Dismiss</button></form></div>`;
    }
    const phone = e(maskPhone(q.phone_e164, c.staff.role));
    const head = `<div class="enq-head"><span class="enq-ref">${e(q.ref_code)}</span><span class="enq-name">${e(q.name)}</span><span class="enq-meta">${phone}</span><span class="badge">${e(q.template_slug)}</span><span class="enq-meta">${e(formatIst(q.created_at))}</span></div>`;
    parts.push(`<div class="card enq">${head}${form}${canAct ? checklistPanel(q) : ""}</div>`);
  }
  const word = list.length === 1 ? "enquiry" : "enquiries";
  let items = `<div class="lempty">Koi nayi enquiry nahi.</div>`;
  if (parts.length > 0) items = parts.join("");
  let note = "";
  if (list.length === 100) {
    note = `<p class="lnote">Showing the first 100 enquiries. Import or dismiss some to see the rest.</p>`;
  }
  const body = `<div class="page-head"><div><h2>Inbox</h2><p class="sub">${list.length} new ${word}</p></div></div>
<div class="scrollbox plain">${items}</div>${note}`;
  return {
    html: page({ title: "Inbox", staff: c.staff, path: "/inbox", body, flash: flashFrom(c.url) }),
  };
}

export function result(_c: Ctx, r: { ok: boolean; message?: string }, okTo: string, back: string): Out {
  return r.ok
    ? { redirect: `${okTo}?m=saved` }
    : {
        redirect: `${back}?m=err&e=${encodeURIComponent((r as { message: string }).message).slice(0, 400)}`,
      };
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
  return r.ok
    ? { redirect: `/orders/${r.value.orderId}?m=saved` }
    : result(c, r, "/inbox", "/inbox");
}

export async function dismissPost(c: Ctx): Promise<Out> {
  return result(
    c,
    await dismissEnquiry(c.env, c.staff, c.params.id ?? "", c.requestId, c.deps),
    "/inbox",
    "/inbox",
  );
}

const ORDER_CHIPS: Array<{ key: string; label: string }> = [
  { key: "building", label: "Building" },
  { key: "in_preview", label: "Approval" },
  { key: "approved", label: "Ready" },
  { key: "live", label: "Live" },
];
const ORDER_MORE = ["new", "collecting", "withdrawn", "expired", "cancelled", "erased"];
const STATUS_LABEL: Record<string, string> = { in_preview: "Approval", approved: "Ready" };

interface OrderRow {
  id: string;
  ref_code: string;
  status: string;
  updated_at: string;
  clock_started_at: string | null;
  name: string;
  phone_e164: string;
}

const escLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

function statusLabel(s: string): string {
  const known = STATUS_LABEL[s];
  if (known) return known;
  const t = s.replace("_", " ");
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
}

function ordersHref(status: string | null, q: string): string {
  const p = new URLSearchParams();
  if (status) p.set("status", status);
  if (q) p.set("q", q);
  const s = p.toString();
  return s ? `/orders?${s}` : "/orders";
}

function clockPill(k: { text: string; late: boolean; soon: boolean } | null): string {
  if (!k) return "";
  if (k.late) return `<span class="cpill late">${e(k.text)}</span>`;
  if (k.soon) return `<span class="cpill soon">${e(k.text)}</span>`;
  return `<span class="cpill calm">${e(k.text)}</span>`;
}

function orderRow(o: OrderRow, role: Role, now: Date): string {
  const k = o.status === "building" ? clockLabel(o.clock_started_at, now) : null;
  const cls = k?.late ? "lrow is-late" : "lrow";
  const sc = o.status.replace(/[^a-z_]/g, "");
  return `<a class="${cls}" href="/orders/${escapeAttr(o.id)}"><span class="lref c-a">${e(o.ref_code)}</span><span class="lcust c-c"><span class="nm">${e(o.name)}</span><span class="ph">${e(maskPhone(o.phone_e164, role))}</span></span><span class="c-d"><span class="spill s-${sc}">${e(statusLabel(o.status))}</span></span><span class="c-b">${clockPill(k)}</span><span class="lupd c-x">${e(formatIst(o.updated_at))}</span><span class="chev c-x" aria-hidden="true">&rsaquo;</span></a>`;
}

export async function ordersList(c: Ctx): Promise<Out> {
  const st = c.url.searchParams.get("status");
  const q = (c.url.searchParams.get("q") ?? "").trim().slice(0, 40);
  // A viewer sees masked phones, so a viewer must not be able to search by phone digits either.
  const byPhone = c.staff.role !== "viewer";
  const where: string[] = [];
  const binds: string[] = [];
  if (st) {
    where.push("o.status = ?");
    binds.push(st);
  }
  if (q) {
    const like = `%${escLike(q)}%`;
    if (byPhone) {
      where.push(
        "(o.ref_code LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.phone_e164 LIKE ? ESCAPE '\\')",
      );
      binds.push(like, like, like);
    } else {
      where.push("(o.ref_code LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')");
      binds.push(like, like);
    }
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const rows = (
    await c.env.CORE_DB.prepare(
      `SELECT o.id, o.ref_code, o.status, o.updated_at, o.clock_started_at, c.name, c.phone_e164
       FROM orders o JOIN customers c ON c.id = o.customer_id
       ${whereSql} ORDER BY o.updated_at DESC LIMIT 100`,
    )
      .bind(...binds)
      .all<OrderRow>()
  ).results;
  const counts = (
    await c.env.CORE_DB.prepare("SELECT status, COUNT(*) n FROM orders GROUP BY status").all<{
      status: string;
      n: number;
    }>()
  ).results;
  const byStatus = new Map<string, number>();
  let total = 0;
  for (const r of counts) {
    byStatus.set(r.status, r.n);
    total += r.n;
  }
  const now = c.deps.now();

  let chips = chip(ordersHref(null, q), "All", total, !st);
  for (const ch of ORDER_CHIPS) {
    chips += chip(ordersHref(ch.key, q), ch.label, byStatus.get(ch.key) ?? 0, st === ch.key);
  }
  let moreItems = "";
  for (const s of ORDER_MORE) {
    const cls = st === s ? ' class="on"' : "";
    moreItems += `<a${cls} href="${escapeAttr(ordersHref(s, q))}">${e(statusLabel(s))} <span class="n">${byStatus.get(s) ?? 0}</span></a>`;
  }
  const moreOn = st !== null && ORDER_MORE.includes(st) ? " on" : "";
  const more = `<details class="more${moreOn}"><summary>More <span aria-hidden="true">&#9662;</span></summary><div class="more-menu">${moreItems}</div></details>`;

  const searchHtml = searchBox({
    action: "/orders",
    q,
    placeholder: byPhone ? "Order, name or phone" : "Order or name",
    clearHref: ordersHref(st, ""),
    fields: st ? { status: st } : {},
  });

  let list = "";
  for (const o of rows) {
    list += orderRow(o, c.staff.role, now);
  }
  const head = `<div class="lhead" aria-hidden="true"><span>Order</span><span>Customer</span><span>Status</span><span>Clock</span><span>Updated</span><span></span></div>`;
  let box = `<div class="lempty">No orders match.</div>`;
  if (list) box = `${head}${list}`;
  let note = "";
  if (rows.length === 100) {
    note = `<p class="lnote">Showing the latest 100. Use search or a filter to narrow down.</p>`;
  }
  let newBtn = "";
  if (can(c.staff.role, "orders.create")) {
    newBtn = `<a class="btn" href="/orders/new">New order</a>`;
  }
  const body = `<div class="list-head"><h2>Orders</h2>${newBtn}</div>
<div class="toolbar"><div class="chipbar"><div class="chipscroll">${chips}</div>${more}</div>${searchHtml}</div>
<div class="listbox cols-orders">${box}</div>${note}`;
  return { html: page({ title: "Orders", staff: c.staff, path: "/orders", body }) };
}

export async function orderNewForm(c: Ctx): Promise<Out> {
  const t = (
    await c.env.CORE_DB.prepare(
      "SELECT slug, name FROM templates WHERE status='active' ORDER BY name",
    ).all<{ slug: string; name: string }>()
  ).results;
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
  return {
    html: page({
      title: "Naya order",
      staff: c.staff,
      path: "/orders",
      body,
      flash: flashFrom(c.url),
    }),
  };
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
  return r.ok
    ? { redirect: `/orders/${r.value.orderId}?m=saved` }
    : result(c, r, "/orders", "/orders/new");
}

export async function orderDetail(c: Ctx): Promise<Out> {
  // Opening an order copies any customer approval from the public database first (Architecture 13.5).
  if (/^[A-Za-z0-9-]{1,64}$/.test(c.params.id ?? ""))
    await importLinkApprovals(c.env, c.params.id ?? "", c.requestId, c.deps).catch(() => undefined);
  const o = await c.env.CORE_DB.prepare(
    `SELECT o.*, c.name AS cname, c.phone_e164 AS phone, tv.manifest FROM orders o
     JOIN customers c ON c.id = o.customer_id JOIN template_versions tv ON tv.id = o.template_version_id WHERE o.id = ?`,
  )
    .bind(c.params.id ?? "")
    .first<Record<string, string | number | null>>();
  if (!o)
    return {
      html: page({
        title: "Nahi mila",
        staff: c.staff,
        path: "/orders",
        body: "<h2>Order nahi mila</h2>",
      }),
      status: 404,
    };
  const manifest = JSON.parse(String(o.manifest)) as TemplateManifest;
  const data = JSON.parse(String(o.data)) as Record<string, unknown>;
  const hist = (
    await c.env.CORE_DB.prepare(
      "SELECT from_status, to_status, at, note FROM order_status_history WHERE order_id = ? ORDER BY at, rowid",
    )
      .bind(o.id)
      .all<{ from_status: string | null; to_status: string; at: string; note: string | null }>()
  ).results;
  const canMove = can(c.staff.role, "orders.transition");
  const moves = nextStatuses(o.status as OrderStatus).filter(
    (s) =>
      ["collecting", "building", "cancelled"].includes(s) ||
      (o.status === "new" && s === "cancelled"),
  );
  const moveForms = canMove
    ? (
        await Promise.all(
          moves.map(
            async (
              to,
            ) => `<form method="post" action="/orders/${escapeAttr(o.id)}/transition" class="row">${await tok(c)}
<input type="hidden" name="to" value="${escapeAttr(to)}"><input type="hidden" name="version" value="${o.version}">
<input name="note" placeholder="${to === "cancelled" ? "note zaroori" : "note (optional)"}"><button>${e(to)}</button></form>`,
          ),
        )
      ).join("")
    : "";
  const fieldList = manifest.fields.filter((f) => f.type !== "photo" && f.type !== "photos");
  const fields = fieldList
    .map((f) => {
      const v = String(data[f.key] ?? "");
      const name = `f_${f.key}`;
      const id = `fld-${f.key}`;
      const ex = f.example?.en ?? "";
      const bits: string[] = [];
      if (f.help?.en) bits.push(e(f.help.en));
      if (ex) bits.push(`Example: <b>${e(ex)}</b>`);
      if (f.type === "date") bits.push("Calendar se tarikh chuno");
      if (f.type === "time") bits.push("Optional: samay chuno");
      const choices = f.type === "music" ? manifest.media.musicTracks : (f.options ?? []);
      if (f.type === "choice") bits.push(`Inme se ek chuno: ${e(choices.join(", "))}`);
      if (f.type === "music")
        bits.push("Ye gana customer ke page par chalega. Khali chhodo to koi music nahi");
      const hint = bits.length ? `<div class="hint">${bits.join(" &middot; ")}</div>` : "";
      const tag = f.required ? '<span class="req" title="Zaroori">*</span>' : '<span class="opt">optional</span>';
      const lab = `<label for="${escapeAttr(id)}">${e(f.label.en)} ${tag}</label>${hint}`;
      const req = f.required ? ' data-required="1"' : "";
      const ph = ex ? ` placeholder="${escapeAttr(ex)}"` : "";
      const max = f.maxLength ? ` maxlength="${f.maxLength}"` : "";
      const cnt = f.maxLength
        ? `<small class="count" data-count-for="${escapeAttr(id)}" data-max="${f.maxLength}">${v.length}/${f.maxLength}</small>`
        : "";
      let control: string;
      if (f.type === "choice" || f.type === "music")
        control = `<select id="${escapeAttr(id)}" name="${escapeAttr(name)}"${req}><option value="">${f.type === "music" ? "- koi music nahi -" : "- chuno -"}</option>${choices.map((x) => `<option${x === v ? " selected" : ""}>${e(x)}</option>`).join("")}</select>`;
      else if (f.type === "textarea")
        control = `<textarea id="${escapeAttr(id)}" name="${escapeAttr(name)}" rows="5"${req}${ph}${max}>${e(v)}</textarea>`;
      else
        control = `<input id="${escapeAttr(id)}" name="${escapeAttr(name)}" value="${escapeAttr(v)}"${req}${ph}${max}${f.type === "date" ? ' type="date"' : f.type === "time" ? ' type="time"' : ' type="text"'}>`;
      return `<div class="field">${lab}${control}${cnt}<div class="fe" hidden></div></div>`;
    })
    .join("");
  const requiredTotal = fieldList.filter((f) => f.required).length;
  const editable =
    can(c.staff.role, "orders.edit") &&
    ["new", "collecting", "building", "in_preview"].includes(String(o.status));
  const mediaRows = (
    await c.env.CORE_DB.prepare(
      "SELECT id, field_key, position, status, reject_reason FROM media WHERE order_id = ? AND status <> 'deleted' ORDER BY field_key, position",
    )
      .bind(o.id)
      .all<{
        id: string;
        field_key: string;
        position: number;
        status: string;
        reject_reason: string | null;
      }>()
  ).results;
  const canMedia =
    can(c.staff.role, "media.write") &&
    ["new", "collecting", "building"].includes(String(o.status));
  const photoFields = manifest.fields.filter((f) => f.type === "photo" || f.type === "photos");
  const STATUS_TEXT: Record<string, string> = {
    ready: "Taiyar",
    pending: "Wait...",
    quarantined: "Jaanch ho rahi hai",
    processing: "Ban rahi hai",
    rejected: "Reject",
  };
  const photoBlocks = (
    await Promise.all(
      photoFields.map(async (f) => {
        const items = mediaRows.filter((m) => m.field_key === f.key);
        const cap =
          f.type === "photo"
            ? 1
            : Math.min(
                typeof f.max === "number" ? f.max : manifest.media.photoMax,
                manifest.media.photoMax,
                30,
              );
        const readyN = items.filter((m) => m.status === "ready").length;
        const list = (
          await Promise.all(
            items.map(
              async (
                m,
              ) => `<li class="ph ph-${e(m.status)}"><span class="ph-id">${e(m.id.slice(0, 8))}</span> <span class="badge ${m.status === "ready" ? "good" : m.status === "rejected" ? "bad" : ""}">${e(STATUS_TEXT[m.status] ?? m.status)}</span> ${e(m.reject_reason ?? "")}
${canMedia ? `<form method="post" class="inline" action="/media/${escapeAttr(m.id)}/delete">${await tok(c)}<button class="alt small">Hatao</button></form>` : ""}</li>`,
            ),
          )
        ).join("");
        const rules = [
          "Sirf <b>JPEG, PNG ya WebP</b> photo (GIF aur video nahi chalenge)",
          "Ek photo <b>15 MB</b> tak",
          f.type === "photo" ? "Is jagah <b>sirf 1</b> photo" : `Is jagah <b>max ${cap}</b> photo`,
          manifest.media.shapeHint ? `Behtar shape: ${e(manifest.media.shapeHint)}` : "",
        ]
          .filter(Boolean)
          .join(" &middot; ");
        const full = items.filter((m) => m.status !== "rejected").length >= cap;
        const up = !canMedia
          ? ""
          : full
            ? '<p class="hint">Is jagah ki photo poori ho gayi. Nayi dalne ke liye pehle koi "Hatao" karo.</p>'
            : `<form method="post" class="upload" action="/orders/${escapeAttr(o.id)}/media" enctype="multipart/form-data">${await tok(c)}<input type="hidden" name="field_key" value="${escapeAttr(f.key)}"><input type="file" name="file" accept="image/jpeg,image/png,image/webp" required><button type="submit">Upload karo</button></form>`;
        return `<div class="photo-block"><h4>${e(f.label.en)} ${f.required ? '<span class="req">*</span>' : '<span class="opt">optional</span>'} <span class="count-chip">${readyN} / ${cap} taiyar</span></h4><div class="hint">${rules}</div><ul class="ph-list">${list || '<li class="hint">Abhi koi photo nahi.</li>'}</ul>${up}</div>`;
      }),
    )
  ).join("");
  const previewAddr = await c.env.CORE_DB.prepare(
    "SELECT slug FROM site_addresses WHERE order_id = ? AND kind='preview' AND state='active' ORDER BY created_at DESC LIMIT 1",
  )
    .bind(o.id)
    .first<{ slug: string }>();
  const previewBlock =
    can(c.staff.role, "preview.create") && o.status === "building"
      ? `<form method="post" action="/orders/${escapeAttr(o.id)}/preview">${await tok(c)}<input type="hidden" name="version" value="${o.version}"><button>Preview banao</button></form>`
      : "";
  const linkBlock =
    previewAddr && o.status === "in_preview"
      ? `<p>Preview link: <code>${e(`${c.env.CUSTOMER_ORIGIN}/${previewAddr.slug}/`)}</code></p>`
      : "";
  const approvalBlock =
    can(c.staff.role, "approval.record") && o.status === "in_preview"
      ? `<form method="post" action="/orders/${escapeAttr(o.id)}/approval/record">${await tok(c)}<input type="hidden" name="version" value="${o.version}">
<label>Customer ne WhatsApp par kya kaha? (zaroori)</label><textarea name="note" maxlength="500" required></textarea><button>Approval record karo</button></form>`
      : "";
  const siteBlock = await siteSection(c, o);
  const body = `<h2>${e(o.ref_code)} <span class="badge">${e(o.status)}</span></h2>
<div class="card">${e(o.cname)} | ${e(maskPhone(String(o.phone), c.staff.role))} | ${e(o.lang)} | ${e(o.lifetime_days)} din | Rs ${e(o.price_amount_inr ?? "-")}<br>
Clock: ${e(clockLabel(o.clock_started_at as string | null, c.deps.now()).text)}</div>
${nextStepHint(String(o.status), manifest.media.photoMin) ? `<div class="card"><h3>Agla kaam</h3><p>${e(nextStepHint(String(o.status), manifest.media.photoMin))}</p></div>` : ""}
${moveForms ? `<div class="card"><h3>Status badlo</h3>${moveForms}</div>` : ""}
${
  editable
    ? `<div class="card"><h3>Details</h3>
<p class="hint">Neeche demo ke hisaab se example likha hai. <span class="req">*</span> wale zaroori hain. <span class="progress" id="req-progress" data-total="${requiredTotal}">Zaroori: 0 / ${requiredTotal}</span></p>
<form method="post" class="details-form" action="/orders/${escapeAttr(o.id)}/details">${await tok(c)}<input type="hidden" name="version" value="${o.version}">${fields}
<div class="field"><label for="fld-days">Site kitne din live rahegi <span class="req">*</span></label><div class="hint">1 se 3650 din. Jaise: <b>30</b></div><input id="fld-days" name="days" type="number" min="1" max="3650" inputmode="numeric" data-required="1" value="${e(o.lifetime_days)}"><div class="fe" hidden></div></div>
<div class="field"><label for="fld-price">Price (Rs) <span class="req">*</span></label><div class="hint">Customer se jo paisa liya. Sirf number, jaise: <b>999</b>. Preview banane se pehle zaroori.</div><input id="fld-price" name="price" type="number" min="0" inputmode="numeric" data-required="1" value="${e(o.price_amount_inr ?? "")}"><div class="fe" hidden></div></div>
<p><button type="submit">Save karo</button></p></form>
<p class="hint">Save karne se status nahi badalta. Photos neeche "Photos" card mein upload hoti hain. Status "Status badlo" ke button se badlta hai.</p></div>`
    : ""
}
<div class="card"><h3>Photos</h3>${photoBlocks || "<p>Is template mein photo field nahi hai.</p>"}</div>
${siteBlock}
${previewBlock || linkBlock || approvalBlock ? `<div class="card"><h3>Preview aur approval</h3>${previewBlock}${linkBlock}${approvalBlock}</div>` : ""}
<div class="card"><h3>History</h3><table>${hist.map((h) => `<tr><td>${e(formatIst(h.at))}</td><td>${e(h.from_status ?? "-")} → ${e(h.to_status)}</td><td>${e(h.note ?? "")}</td></tr>`).join("")}</table></div>`;
  return {
    html: page({
      title: String(o.ref_code),
      staff: c.staff,
      path: "/orders",
      body,
      flash: flashFrom(c.url),
    }),
  };
}

export async function transitionPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const id = c.params.id ?? "";
  const r = await transitionOrder(
    c.env,
    c.staff,
    {
      orderId: id,
      to: (f.to ?? "") as OrderStatus,
      expectedVersion: num(f.version) ?? -1,
      note: f.note,
      idempotencyKey: f.idempotency_key ?? "",
    },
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

export async function mediaUploadPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  if (!c.file)
    return {
      redirect: `/orders/${id}?m=err&e=${encodeURIComponent("File nahi mili ya bahut badi hai.")}`,
    };
  const r = await uploadMedia(
    c.env,
    c.staff,
    { orderId: id, fieldKey: c.form?.field_key ?? "", bytes: c.file },
    c.requestId,
    c.deps,
  );
  return result(c, r, `/orders/${id}`, `/orders/${id}`);
}

export async function mediaDeletePost(c: Ctx): Promise<Out> {
  const r = await deleteMedia(c.env, c.staff, c.params.id ?? "", c.requestId, c.deps);
  return r.ok
    ? { redirect: `/orders/${r.value.orderId}?m=saved` }
    : { redirect: `/orders?m=err&e=${encodeURIComponent(r.message)}` };
}

export async function mediaReorderPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  const ids = (c.form?.ids ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  return result(
    c,
    await reorderMedia(
      c.env,
      c.staff,
      { orderId: id, fieldKey: c.form?.field_key ?? "", orderedIds: ids },
      c.requestId,
      c.deps,
    ),
    `/orders/${id}`,
    `/orders/${id}`,
  );
}

export async function previewPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  const r = await createPreview(
    c.env,
    c.staff,
    {
      orderId: id,
      expectedVersion: num(c.form?.version) ?? -1,
      idempotencyKey: c.form?.idempotency_key ?? "",
    },
    c.requestId,
    c.deps,
  );
  return result(c, r, `/orders/${id}`, `/orders/${id}`);
}

export async function approvalRecordPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  const r = await recordStaffApproval(
    c.env,
    c.staff,
    {
      orderId: id,
      expectedVersion: num(c.form?.version) ?? -1,
      note: c.form?.note ?? "",
      idempotencyKey: c.form?.idempotency_key ?? "",
    },
    c.requestId,
    c.deps,
  );
  return result(c, r, `/orders/${id}`, `/orders/${id}`);
}

// ------------------------------------------------------------------ Part B2: site section and actions

type Row = Record<string, string | number | null>;

async function siteSection(c: Ctx, o: Row): Promise<string> {
  const id = escapeAttr(String(o.id));
  const role = c.staff.role;
  const v = `<input type="hidden" name="version" value="${o.version}">`;
  const parts: string[] = [];
  const payForm = can(role, "orders.edit")
    ? `<form method="post" action="/orders/${id}/payment" class="row">${await tok(c)}${v}<select name="payment">${PAYMENT_VALUES.map((x) => `<option${x === o.payment_status ? " selected" : ""}>${e(x)}</option>`).join("")}</select><button>Payment save</button></form>`
    : "";
  parts.push(`<p>Payment: <span class="badge">${e(o.payment_status)}</span></p>${payForm}`);

  if (o.status === "approved" && can(role, "publish")) {
    const unpaid = o.payment_status !== "paid";
    parts.push(`<form method="post" action="/orders/${id}/publish">${await tok(c)}${v}
${unpaid ? (can(role, "publish.unpaid") ? '<label>Payment nahi hua. Owner reason (10+ akshar)</label><textarea name="unpaid_reason" maxlength="500"></textarea>' : "<p>Payment confirm hone par hi publish hoga.</p>") : ""}
<button>Publish karo</button></form>`);
  }
  const s = await c.env.CORE_DB.prepare(
    `SELECT s.expires_at, s.access_mode, s.google_visible, a.slug FROM sites s LEFT JOIN site_addresses a ON a.id = s.current_address_id WHERE s.order_id = ?`,
  )
    .bind(o.id)
    .first<{
      expires_at: string;
      access_mode: string;
      google_visible: number;
      slug: string | null;
    }>();
  if (s?.slug && ["live", "withdrawn", "expired"].includes(String(o.status))) {
    parts.push(
      `<p>Link: <code>${e(`${c.env.CUSTOMER_ORIGIN}/${s.slug}/`)}</code> | Khatam: ${e(formatIst(s.expires_at))} | ${e(s.access_mode)} | Google: ${s.google_visible ? "haan" : "nahi"}</p>`,
    );
    const act = async (path: string, label: string, extra = "", alt = true) =>
      `<form method="post" action="/orders/${id}/${path}" class="row">${await tok(c)}${v}${extra}<button${alt ? ' class="alt"' : ""}>${label}</button></form>`;
    if (o.status === "live") {
      if (can(role, "site.withdraw"))
        parts.push(
          await act(
            "withdraw",
            "Withdraw",
            '<input name="note" placeholder="note zaroori" required>',
          ),
        );
      if (can(role, "site.revokeLink"))
        parts.push(await act("revoke-link", "Link badlo (purana band)"));
      if (can(role, "site.resetPassword") && s.access_mode === "password")
        parts.push(await act("reset-password", "Naya password"));
      if (can(role, "site.googleVisibility"))
        parts.push(
          s.google_visible
            ? await act(
                "google-visibility",
                "Google se hatao",
                '<input type="hidden" name="on" value="0">',
              )
            : s.access_mode === "link"
              ? await act(
                  "google-visibility",
                  "Google par dikhao",
                  `<input type="hidden" name="on" value="1"><input name="note" placeholder="customer ne kab/kaise haan kaha" required><input name="consent_on" placeholder="YYYY-MM-DD" required><select name="consent_how">${CONSENT_HOW.map((x) => `<option>${x}</option>`).join("")}</select>`,
                )
              : "",
        );
    }
    if (o.status === "withdrawn" && can(role, "site.reactivate"))
      parts.push(
        await act(
          "reactivate",
          "Reactivate",
          '<input name="note" placeholder="note zaroori" required>' +
            (o.payment_status !== "paid"
              ? '<input name="unpaid_reason" placeholder="unpaid reason (10+)">'
              : ""),
          false,
        ),
      );
    if ((o.status === "live" || o.status === "expired") && can(role, "site.renew"))
      parts.push(
        await act(
          "renew",
          "Renew / Extend",
          `<input name="days" value="30" size="4"><select name="reason_code">${REASON_CODES.map((x) => `<option>${x}</option>`).join("")}</select><input name="price" placeholder="price (paid ke liye)" size="8"><input name="note" placeholder="note">`,
          false,
        ),
      );
  }
  if (
    can(role, "erasure.run") &&
    ["withdrawn", "expired", "cancelled"].includes(String(o.status))
  ) {
    parts.push(
      `<form method="post" action="/orders/${id}/erase" class="row">${await tok(c)}<label>Permanent delete: order ka code <b>${e(o.ref_code)}</b> likhein (wapas nahi aayega)</label><input name="confirm" autocomplete="off" required><button class="alt">Erase now</button></form>`,
    );
  }
  return `<div class="card"><h3>Site</h3>${parts.join("")}</div>`;
}

function oneTime(c: Ctx, title: string, slug: string | null, password: string, id: string): Out {
  const body = `<h2>${e(title)}</h2><div class="card">${slug ? `<p>Link: <code>${e(`${c.env.CUSTOMER_ORIGIN}/${slug}/`)}</code></p>` : ""}
<p>Password (sirf ek baar dikhega, abhi customer ko bhej dein):</p><p><code>${e(groupPassword(password))}</code></p>
<p><a href="/orders/${escapeAttr(id)}">Order par wapas</a></p></div>`;
  return { html: page({ title, staff: c.staff, path: "/orders", body }) };
}

export async function paymentPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  const r = await setPayment(
    c.env,
    c.staff,
    {
      orderId: id,
      expectedVersion: num(c.form?.version) ?? -1,
      payment: c.form?.payment ?? "",
      idempotencyKey: c.form?.idempotency_key ?? "",
    },
    c.requestId,
    c.deps,
  );
  return result(c, r, `/orders/${id}`, `/orders/${id}`);
}

export async function publishPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  const r = await publishOrder(
    c.env,
    c.staff,
    {
      orderId: id,
      expectedVersion: num(c.form?.version) ?? -1,
      unpaidReason: c.form?.unpaid_reason,
      idempotencyKey: c.form?.idempotency_key ?? "",
    },
    c.requestId,
    c.deps,
  );
  if (!r.ok)
    return r.code === "not_allowed"
      ? {
          html: page({
            title: "Nahi hua",
            staff: c.staff,
            path: "/orders",
            body: `<h2>Nahi hua</h2><p>${e(r.message)}</p><p><a href="/orders/${escapeAttr(id)}">Wapas</a></p>`,
          }),
          status: 403,
        }
      : result(c, r, `/orders/${id}`, `/orders/${id}`);
  if (r.value.password) return oneTime(c, "Site live ho gayi", r.value.slug, r.value.password, id);
  return { redirect: `/orders/${id}?m=saved` };
}

export async function withdrawPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  return result(
    c,
    await withdrawSite(
      c.env,
      c.staff,
      {
        orderId: id,
        expectedVersion: num(c.form?.version) ?? -1,
        note: c.form?.note ?? "",
        idempotencyKey: c.form?.idempotency_key ?? "",
      },
      c.requestId,
      c.deps,
    ),
    `/orders/${id}`,
    `/orders/${id}`,
  );
}

export async function reactivatePost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  return result(
    c,
    await reactivateSite(
      c.env,
      c.staff,
      {
        orderId: id,
        expectedVersion: num(c.form?.version) ?? -1,
        note: c.form?.note ?? "",
        unpaidReason: c.form?.unpaid_reason,
        idempotencyKey: c.form?.idempotency_key ?? "",
      },
      c.requestId,
      c.deps,
    ),
    `/orders/${id}`,
    `/orders/${id}`,
  );
}

export async function renewPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  const f = c.form ?? {};
  return result(
    c,
    await renewSite(
      c.env,
      c.staff,
      {
        orderId: id,
        expectedVersion: num(f.version) ?? -1,
        days: num(f.days) ?? 0,
        reasonCode: (f.reason_code ?? "") as (typeof REASON_CODES)[number],
        priceAmountInr: f.price ? num(f.price) : null,
        note: f.note,
        idempotencyKey: f.idempotency_key ?? "",
      },
      c.requestId,
      c.deps,
    ),
    `/orders/${id}`,
    `/orders/${id}`,
  );
}

export async function revokeLinkPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  return result(
    c,
    await revokeLink(
      c.env,
      c.staff,
      { orderId: id, idempotencyKey: c.form?.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    `/orders/${id}`,
    `/orders/${id}`,
  );
}

export async function resetPasswordPost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  const r = await resetPassword(
    c.env,
    c.staff,
    { orderId: id, idempotencyKey: c.form?.idempotency_key ?? "" },
    c.requestId,
    c.deps,
  );
  if (!r.ok) return result(c, r, `/orders/${id}`, `/orders/${id}`);
  return oneTime(c, "Naya password", null, r.value.password, id);
}

export async function googlePost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  const f = c.form ?? {};
  return result(
    c,
    await setGoogleVisibility(
      c.env,
      c.staff,
      {
        orderId: id,
        on: f.on === "1",
        note: f.note,
        consentOn: f.consent_on,
        consentHow: f.consent_how,
        idempotencyKey: f.idempotency_key ?? "",
      },
      c.requestId,
      c.deps,
    ),
    `/orders/${id}`,
    `/orders/${id}`,
  );
}

export async function erasePost(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  const row = await c.env.CORE_DB.prepare("SELECT ref_code FROM orders WHERE id = ?")
    .bind(id)
    .first<{ ref_code: string }>();
  if (!row) return { redirect: `/orders?m=err&e=${encodeURIComponent("Order nahi mila.")}` };
  if ((c.form?.confirm ?? "").trim().toUpperCase() !== row.ref_code.toUpperCase()) {
    return {
      redirect: `/orders/${id}?m=err&e=${encodeURIComponent("Order ka code sahi nahi likha. Kuch erase nahi hua.")}`,
    };
  }
  const r = await eraseOrder(
    c.env,
    { orderId: id, kind: "requested", staffId: c.staff.id },
    c.requestId,
    c.deps,
  );
  return result(c, r, `/orders/${id}`, `/orders/${id}`);
}

export async function replayPost(c: Ctx): Promise<Out> {
  if ((c.form?.confirm ?? "").trim().toUpperCase() !== "REPLAY")
    return {
      redirect: `/health?m=err&e=${encodeURIComponent("REPLAY likhna zaroori hai. Kuch nahi hua.")}`,
    };
  try {
    const r = await replayErasureLedger(c.env, c.requestId, c.deps);
    return {
      redirect: `/health?m=info&e=${encodeURIComponent(`Replay ho gaya: ${r.replayed} dobara erase, ${r.alreadyErased} pehle se erased, ${r.missing} database mein nahi mile.`)}`,
    };
  } catch {
    return {
      redirect: `/health?m=err&e=${encodeURIComponent("Replay poora nahi hua (B2 settings ya koi erase fail). Dobara try karein.")}`,
    };
  }
}

export async function healthPage(c: Ctx): Promise<Out> {
  const db = c.env.CORE_DB;
  const jobs = (
    await db
      .prepare(
        `SELECT j.job, j.status, j.started_at, j.finished_at, j.summary FROM job_runs j
         JOIN (SELECT job, MAX(started_at) AS m FROM job_runs GROUP BY job) x ON x.job = j.job AND x.m = j.started_at
         ORDER BY j.job`,
      )
      .all<{
        job: string;
        status: string;
        started_at: string;
        finished_at: string | null;
        summary: string;
      }>()
  ).results;
  const lastBackup = await db
    .prepare(
      "SELECT finished_at f, summary s FROM job_runs WHERE job='backup' AND status='ok' ORDER BY finished_at DESC LIMIT 1",
    )
    .first<{ f: string; s: string }>();
  const erasures = (
    await db
      .prepare(
        "SELECT ref_code, kind, status, finished_at FROM erasure_log ORDER BY started_at DESC LIMIT 10",
      )
      .all<{ ref_code: string; kind: string; status: string; finished_at: string | null }>()
  ).results;
  const failedPublish = await db
    .prepare("SELECT COUNT(*) n FROM sites WHERE publish_state='failed'")
    .first<{ n: number }>();
  const stuckMedia = await db
    .prepare("SELECT COUNT(*) n FROM media WHERE status IN ('pending','quarantined','processing')")
    .first<{ n: number }>();
  const b2 =
    c.env.B2_ENDPOINT && c.env.B2_BUCKET && c.env.B2_KEY_ID && c.env.B2_APP_KEY && c.env.BACKUP_KEY;
  const short = (s: string) => {
    try {
      return Object.entries(JSON.parse(s) as Record<string, unknown>)
        .map(([k, v]) => `${k}=${String(v)}`)
        .join(", ")
        .slice(0, 160);
    } catch {
      return "";
    }
  };
  const body = `<h2>Health</h2>
<div class="card"><h3>Jobs (aakhri run)</h3><table><tr><th>Job</th><th>Status</th><th>Shuru</th><th>Natija</th></tr>${
    jobs.length
      ? jobs
          .map(
            (j) =>
              `<tr><td>${e(j.job)}</td><td class="${j.status === "failed" ? "late" : ""}">${e(j.status)}</td><td>${e(formatIst(j.started_at))}</td><td>${e(short(j.summary))}</td></tr>`,
          )
          .join("")
      : '<tr><td colspan="4">Abhi tak koi job nahi chala.</td></tr>'
  }</table></div>
<div class="card"><h3>Backup</h3><p>${
    b2
      ? lastBackup
        ? `Aakhri achha backup: ${e(formatIst(lastBackup.f))}`
        : "Backup set hai par abhi tak chala nahi."
      : "Backup set NAHI hai (B2 aur BACKUP_KEY secrets chahiye)."
  }</p></div>
${
    can(c.staff.role, "erasure.run")
      ? `<div class="card"><h3>Restore ke baad: erasures dobara lagao</h3><p>Sirf backup se database restore karne ke BAAD. Ye offsite ledger padh kar jo orders pehle erase ho chuke the unhe dobara erase karta hai, taaki unka data wapas na aaye. Likho REPLAY.</p><form method="post" action="/health/replay-ledger" class="row">${await tok(c)}<input name="confirm" autocomplete="off" size="8"><button class="alt">Replay</button></form></div>`
      : ""
  }
<div class="card"><h3>Dhyan dene wali cheezein</h3><p>Failed publish: ${failedPublish?.n ?? 0} | Atke hue photo: ${stuckMedia?.n ?? 0}</p></div>
<div class="card"><h3>Aakhri erasures</h3><table><tr><th>Order</th><th>Kaisa</th><th>Status</th><th>Khatam</th></tr>${erasures
    .map(
      (x) =>
        `<tr><td>${e(x.ref_code)}</td><td>${e(x.kind)}</td><td class="${x.status === "failed" ? "late" : ""}">${e(x.status)}</td><td>${e(formatIst(x.finished_at))}</td></tr>`,
    )
    .join("")}</table></div>`;
  return {
    html: page({ title: "Health", staff: c.staff, path: "/health", body, flash: flashFrom(c.url) }),
  };
}

/** One plain line telling the operator what to do next on an order page. */
function nextStepHint(status: string, photoMin: number): string {
  switch (status) {
    case "new":
      return 'Step 1: neeche "Status badlo" mein "collecting" button dabao. Uske baad hi photos aur details ka kaam aage badhta hai.';
    case "collecting":
      return `Step 2: Details bharo (* wale zaroori) aur Save karo. Photos upload karo (kam se kam ${photoMin} ready). Din aur Price bhi bharo. Phir "Status badlo" mein "building" dabao.`;
    case "building":
      return 'Step 3: "Preview aur approval" card mein "Preview banao" dabao. Din aur Price bhare hone chahiye.';
    case "in_preview":
      return 'Step 4: Preview link customer ko bhejo. Customer OK bole to "Approval record karo" dabao.';
    case "approved":
      return 'Step 5: "Publish karo" dabao. Uske baad asli link dikhega.';
    case "live":
      return "Site live hai. Link neeche dikh raha hai.";
    default:
      return "";
  }
}
