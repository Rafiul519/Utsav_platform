import { can, escapeAttr, escapeHtml } from "@utsav/shared";
import { listRegistry } from "../lib/registry";
import { formatIst } from "../lib/time";
import {
  createPreset,
  editPreset,
  setPresetStatus,
  setTemplateStatus,
  syncTemplates,
} from "../services/catalog.service";
import { setProblemStatus } from "../services/problems.service";
import { triggerShowroomRebuild } from "../services/rebuild";
import { addStaff, setStaffRole, setStaffStatus } from "../services/staff.service";
import { page, searchBox } from "../views/layout";
import { type Ctx, flashFrom, maskPhone, num, type Out, result, tok } from "./pages";

const e = escapeHtml;
const a = escapeAttr;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;

const notFound = (c: Ctx, path: string): Out => ({
  html: page({ title: "Nahi mila", staff: c.staff, path, body: "<h2>Nahi mila</h2>" }),
  status: 404,
});

/** A small POST button form: hidden fields + one button. */
async function miniForm(
  c: Ctx,
  action: string,
  fields: Record<string, string>,
  label: string,
  alt = false,
): Promise<string> {
  const hid = Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${a(k)}" value="${a(v)}">`)
    .join("");
  return `<form method="post" action="${a(action)}" class="row">${await tok(c)}${hid}<button${alt ? ' class="alt"' : ""}>${e(label)}</button></form>`;
}

/* ---------------------------------------------------------------- Customers */

const escLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export async function customersList(c: Ctx): Promise<Out> {
  const q = (c.url.searchParams.get("q") ?? "").trim().slice(0, 40);
  // A viewer sees masked phones, so a viewer must not be able to search by phone digits either.
  const byPhone = c.staff.role !== "viewer";
  const like = `%${escLike(q)}%`;
  const where = q
    ? byPhone
      ? "WHERE c.name LIKE ? ESCAPE '\\' OR c.phone_e164 LIKE ? ESCAPE '\\'"
      : "WHERE c.name LIKE ? ESCAPE '\\'"
    : "";
  const binds = q ? (byPhone ? [like, like] : [like]) : [];
  const rows = (
    await c.env.CORE_DB.prepare(
      `SELECT c.id, c.name, c.phone_e164, c.erased_at, c.created_at,
              (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS n
       FROM customers c ${where} ORDER BY c.updated_at DESC LIMIT 100`,
    )
      .bind(...binds)
      .all<{
        id: string;
        name: string;
        phone_e164: string;
        erased_at: string | null;
        created_at: string;
        n: number;
      }>()
  ).results;
  let list = "";
  for (const r of rows) {
    const erased = r.erased_at ? ' <span class="badge">erased</span>' : "";
    const phone = r.phone_e164 ? maskPhone(r.phone_e164, c.staff.role) : "-";
    const word = r.n === 1 ? "order" : "orders";
    list += `<a class="lrow" href="/customers/${a(r.id)}"><span class="lref c-a">${e(r.name || "-")}${erased}</span><span class="lcust c-c"><span class="nm">${e(phone)}</span></span><span class="lcount c-b">${r.n} ${word}</span><span class="lupd c-d">${e(formatIst(r.created_at))}</span><span class="chev c-x" aria-hidden="true">&rsaquo;</span></a>`;
  }
  const head = `<div class="lhead" aria-hidden="true"><span>Name</span><span>Phone</span><span>Orders</span><span>Joined</span><span></span></div>`;
  let box = `<div class="lempty">No customers found.</div>`;
  if (list) box = `${head}${list}`;
  let note = "";
  if (rows.length === 100) {
    note = `<p class="lnote">Showing the latest 100. Use search to narrow down.</p>`;
  }
  const searchHtml = searchBox({
    action: "/customers",
    q,
    placeholder: byPhone ? "Name or phone" : "Name",
    clearHref: "/customers",
  });
  const body = `<div class="list-head"><h2>Customers</h2></div>
<div class="toolbar">${searchHtml}</div>
<div class="listbox cols-cust">${box}</div>${note}`;
  return { html: page({ title: "Customers", staff: c.staff, path: "/customers", body }) };
}

export async function customerDetail(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  if (!ID_RE.test(id)) return notFound(c, "/customers");
  const cu = await c.env.CORE_DB.prepare(
    "SELECT id, name, phone_e164, created_at, erased_at FROM customers WHERE id = ?",
  )
    .bind(id)
    .first<{
      id: string;
      name: string;
      phone_e164: string;
      created_at: string;
      erased_at: string | null;
    }>();
  if (!cu) return notFound(c, "/customers");
  const orders = (
    await c.env.CORE_DB.prepare(
      "SELECT id, ref_code, status, payment_status, created_at FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 100",
    )
      .bind(id)
      .all<{
        id: string;
        ref_code: string;
        status: string;
        payment_status: string;
        created_at: string;
      }>()
  ).results;
  const body = `<h2>${e(cu.name || "-")}</h2>
<div class="card">Phone: ${e(cu.phone_e164 ? maskPhone(cu.phone_e164, c.staff.role) : "-")}<br>Joined: ${e(formatIst(cu.created_at))}${cu.erased_at ? `<br><span class="badge">erased ${e(formatIst(cu.erased_at))}</span>` : ""}</div>
<table><tr><th>Order</th><th>Status</th><th>Payment</th><th>Banaya</th></tr>${orders
    .map(
      (o) =>
        `<tr><td><a href="/orders/${a(o.id)}">${e(o.ref_code)}</a></td><td><span class="badge">${e(o.status)}</span></td><td>${e(o.payment_status)}</td><td>${e(formatIst(o.created_at))}</td></tr>`,
    )
    .join("")}</table>`;
  return { html: page({ title: "Customer", staff: c.staff, path: "/customers", body }) };
}

/* ------------------------------------------------------------------ Pricing */

interface PresetRow {
  id: string;
  label: string;
  duration_days: number;
  price_amount_inr: number;
  status: string;
  sort_order: number;
  tname: string | null;
}

export async function pricingPage(c: Ctx): Promise<Out> {
  const rows = (
    await c.env.CORE_DB.prepare(
      `SELECT p.id, p.label, p.duration_days, p.price_amount_inr, p.status, p.sort_order, t.name AS tname
       FROM price_presets p LEFT JOIN templates t ON t.id = p.template_id
       ORDER BY p.status, p.sort_order, p.label LIMIT 200`,
    ).all<PresetRow>()
  ).results;
  const templates = (
    await c.env.CORE_DB.prepare("SELECT slug, name FROM templates ORDER BY name").all<{
      slug: string;
      name: string;
    }>()
  ).results;
  const owner = can(c.staff.role, "pricing.edit");
  const lines: string[] = [];
  for (const r of rows) {
    const edit = owner
      ? `<form method="post" action="/pricing/${a(r.id)}/edit" class="row">${await tok(c)}
<input name="label" value="${a(r.label)}" maxlength="60" size="14"><input name="days" value="${r.duration_days}" size="4"><input name="price" value="${r.price_amount_inr}" size="7"><input name="sort" value="${r.sort_order}" size="3"><button>Save</button></form>
${await miniForm(c, `/pricing/${r.id}/status`, { status: r.status === "active" ? "retired" : "active" }, r.status === "active" ? "Band karo" : "Chalu karo", true)}`
      : `${e(r.label)}`;
    lines.push(
      `<tr><td>${owner ? edit : e(r.label)}</td><td>${r.duration_days} din</td><td>Rs ${r.price_amount_inr}</td><td>${e(r.tname ?? "Sab templates")}</td><td><span class="badge">${e(r.status)}</span></td></tr>`,
    );
  }
  const create = owner
    ? `<div class="card"><h3>Naya preset</h3><form method="post" action="/pricing/new">${await tok(c)}
<label>Label</label><input name="label" maxlength="60" required>
<label>Din</label><input name="days" value="90"><label>Price (Rs)</label><input name="price" value="0">
<label>Order number (chhota pehle)</label><input name="sort" value="0">
<label>Template</label><select name="template"><option value="">Sab templates</option>${templates.map((t) => `<option value="${a(t.slug)}">${e(t.name)}</option>`).join("")}</select>
<p><button>Add karo</button></p></form></div>`
    : "";
  const body = `<h2>Pricing</h2><p>Preset sirf suggestion hai. Har order apna price khud rakhta hai.</p>
<table><tr><th>Label</th><th>Din</th><th>Price</th><th>Kiske liye</th><th>Status</th></tr>${lines.join("")}</table>${create}`;
  return {
    html: page({
      title: "Pricing",
      staff: c.staff,
      path: "/pricing",
      body,
      flash: flashFrom(c.url),
    }),
  };
}

export async function pricingNewPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const r = await createPreset(
    c.env,
    c.staff,
    {
      label: f.label ?? "",
      durationDays: num(f.days) ?? 0,
      priceAmountInr: num(f.price) ?? -1,
      sortOrder: num(f.sort) ?? -1,
      templateSlug: f.template ?? "",
      idempotencyKey: f.idempotency_key ?? "",
    },
    c.requestId,
    c.deps,
  );
  // The showroom shows these prices, so a real change asks for a rebuild (best effort).
  if (r.ok && !r.replay) await triggerShowroomRebuild(c.env, c.deps);
  return result(c, r, "/pricing", "/pricing");
}

export async function pricingEditPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const r = await editPreset(
    c.env,
    c.staff,
    {
      id: c.params.id ?? "",
      label: f.label ?? "",
      durationDays: num(f.days) ?? 0,
      priceAmountInr: num(f.price) ?? -1,
      sortOrder: num(f.sort) ?? -1,
      idempotencyKey: f.idempotency_key ?? "",
    },
    c.requestId,
    c.deps,
  );
  if (r.ok && !r.replay) await triggerShowroomRebuild(c.env, c.deps);
  return result(c, r, "/pricing", "/pricing");
}

export async function pricingStatusPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const r = await setPresetStatus(
    c.env,
    c.staff,
    { id: c.params.id ?? "", status: f.status ?? "", idempotencyKey: f.idempotency_key ?? "" },
    c.requestId,
    c.deps,
  );
  if (r.ok && !r.replay) await triggerShowroomRebuild(c.env, c.deps);
  return result(c, r, "/pricing", "/pricing");
}

/* ----------------------------------------------------------------- Problems */

export async function problemsPage(c: Ctx): Promise<Out> {
  const rows = (
    await c.env.CORE_DB.prepare(
      `SELECT id, area, summary, count, first_seen_at, last_seen_at, status, order_id
       FROM problems
       ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'needs_retry' THEN 1 ELSE 2 END, last_seen_at DESC LIMIT 200`,
    ).all<{
      id: string;
      area: string;
      summary: string;
      count: number;
      first_seen_at: string;
      last_seen_at: string;
      status: string;
      order_id: string | null;
    }>()
  ).results;
  const act = can(c.staff.role, "problems.act");
  const lines: string[] = [];
  for (const r of rows) {
    const btns = act
      ? [
          r.status !== "fixed" ? await miniForm(c, `/problems/${r.id}/status`, { status: "fixed" }, "Fixed") : "",
          r.status === "open" ? await miniForm(c, `/problems/${r.id}/status`, { status: "needs_retry" }, "Needs retry", true) : "",
          r.status !== "open" ? await miniForm(c, `/problems/${r.id}/status`, { status: "open" }, "Dobara kholo", true) : "",
        ].join("")
      : "";
    lines.push(
      `<tr><td><span class="badge">${e(r.status)}</span></td><td>${e(r.area)}</td><td>${e(r.summary)}${r.order_id ? ` (<a href="/orders/${a(r.order_id)}">order</a>)` : ""}</td><td>${r.count}</td><td>${e(formatIst(r.last_seen_at))}</td><td>${btns}</td></tr>`,
    );
  }
  const body = `<h2>Problems</h2><p>Website par aayi dikkatein, ek jaisi ek line mein gin kar. Fixed wali 14 din baad khud hat jaati hain.</p>
<table><tr><th>Status</th><th>Area</th><th>Kya hua</th><th>Baar</th><th>Aakhri baar</th><th></th></tr>${lines.join("")}</table>`;
  return {
    html: page({
      title: "Problems",
      staff: c.staff,
      path: "/problems",
      body,
      flash: flashFrom(c.url),
    }),
  };
}

export async function problemStatusPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await setProblemStatus(
      c.env,
      c.staff,
      { id: c.params.id ?? "", status: f.status ?? "", idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/problems",
    "/problems",
  );
}

/* ------------------------------------------------------------------ Reports */

export async function reportsPage(c: Ctx): Promise<Out> {
  const db = c.env.CORE_DB;
  const months = (
    await db
      .prepare(
        `SELECT substr(created_at, 1, 7) AS m, COUNT(*) AS n,
                SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END) AS paid,
                COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN price_amount_inr ELSE 0 END), 0) AS amount
         FROM orders GROUP BY m ORDER BY m DESC LIMIT 12`,
      )
      .all<{ m: string; n: number; paid: number; amount: number }>()
  ).results;
  const renew = (
    await db
      .prepare(
        `SELECT substr(at, 1, 7) AS m, COUNT(*) AS n, COALESCE(SUM(price_amount_inr), 0) AS amount
         FROM site_extensions WHERE reason_code = 'paid_renewal' GROUP BY m ORDER BY m DESC LIMIT 12`,
      )
      .all<{ m: string; n: number; amount: number }>()
  ).results;
  const live = await db
    .prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'live'")
    .first<{ n: number }>();
  const body = `<h2>Reports</h2><div class="card"><b>Abhi live sites:</b> ${live?.n ?? 0}</div>
<div class="card"><h3>Mahine ke hisaab se orders (UTC mahina)</h3><table><tr><th>Mahina</th><th>Orders</th><th>Paid orders</th><th>Paid amount (Rs)</th></tr>${months
    .map((r) => `<tr><td>${e(r.m)}</td><td>${r.n}</td><td>${r.paid}</td><td>${r.amount}</td></tr>`)
    .join("")}</table></div>
<div class="card"><h3>Paid renewals</h3><table><tr><th>Mahina</th><th>Renewals</th><th>Amount (Rs)</th></tr>${renew
    .map((r) => `<tr><td>${e(r.m)}</td><td>${r.n}</td><td>${r.amount}</td></tr>`)
    .join("")}</table></div>`;
  return { html: page({ title: "Reports", staff: c.staff, path: "/reports", body }) };
}

/* ---------------------------------------------------------------- Templates */

export async function templatesPage(c: Ctx): Promise<Out> {
  const ts = (
    await c.env.CORE_DB.prepare(
      "SELECT id, slug, name, category, status FROM templates ORDER BY category, name",
    ).all<{ id: string; slug: string; name: string; category: string; status: string }>()
  ).results;
  const vs = (
    await c.env.CORE_DB.prepare(
      `SELECT tv.template_id, tv.version, tv.status,
              (SELECT COUNT(*) FROM orders o WHERE o.template_version_id = tv.id) AS n
       FROM template_versions tv ORDER BY tv.released_at DESC`,
    ).all<{ template_id: string; version: string; status: string; n: number }>()
  ).results;
  const owner = can(c.staff.role, "templates.activate");
  const lines: string[] = [];
  for (const t of ts) {
    const versions = vs
      .filter((v) => v.template_id === t.id)
      .map((v) => `${e(v.version)} (${e(v.status)}, ${v.n} orders)`)
      .join("<br>");
    const btn = owner
      ? await miniForm(
          c,
          `/templates/${t.id}/status`,
          { status: t.status === "active" ? "retired" : "active" },
          t.status === "active" ? "Band karo" : "Chalu karo",
          true,
        )
      : "";
    lines.push(
      `<tr><td>${e(t.name)}<br><small>${e(t.slug)}</small></td><td>${e(t.category)}</td><td><span class="badge">${e(t.status)}</span></td><td>${versions || "-"}</td><td>${btn}</td></tr>`,
    );
  }
  const sync = can(c.staff.role, "templates.sync")
    ? `<div class="card"><b>Sync</b><p>Code ke saath aaye templates ko database mein jodta hai. Naya template "band" (retired) ban kar aata hai, Owner use chalu karta hai. Maujooda version kabhi nahi badalta.</p>${await miniForm(c, "/templates/sync", {}, "Sync karo", true)}</div>`
    : "";
  const body = `<h2>Templates</h2>${sync}<p>Band karne se sirf naye orders ruk te hain. Purane orders apna version rakhte hain.</p>
<table><tr><th>Template</th><th>Category</th><th>Status</th><th>Versions</th><th></th></tr>${lines.join("")}</table>`;
  return {
    html: page({
      title: "Templates",
      staff: c.staff,
      path: "/templates",
      body,
      flash: flashFrom(c.url),
    }),
  };
}

export async function templateSyncPost(c: Ctx): Promise<Out> {
  const r = await syncTemplates(c.env, c.staff, listRegistry(), c.requestId, c.deps);
  if (!r.ok) return result(c, r, "/templates", "/templates");
  const changed = (r as { changedSlugs?: string[] }).changedSlugs ?? [];
  if (changed.length)
    return {
      redirect: `/templates?m=err&e=${encodeURIComponent(
        `Ye versions ki files badal gayi par version number nahi badla, isliye chhodi gayi: ${changed.join(", ")}. Naya version number do.`,
      )}`,
    };
  return {
    redirect: `/templates?m=info&e=${encodeURIComponent(`Sync ho gaya: ${r.value.added} naye, ${r.value.unchanged} pehle jaise.`)}`,
  };
}

export async function templateStatusPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await setTemplateStatus(
      c.env,
      c.staff,
      { id: c.params.id ?? "", status: f.status ?? "", idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/templates",
    "/templates",
  );
}

/* -------------------------------------------------------------------- Staff */

export async function staffPage(c: Ctx): Promise<Out> {
  const rows = (
    await c.env.CORE_DB.prepare(
      "SELECT id, email, name, role, status, last_seen_at FROM staff_users ORDER BY status, role, name",
    ).all<{
      id: string;
      email: string;
      name: string;
      role: string;
      status: string;
      last_seen_at: string | null;
    }>()
  ).results;
  const lines: string[] = [];
  for (const r of rows) {
    const self = r.id === c.staff.id;
    const ctl = self
      ? "<small>(aap)</small>"
      : `<form method="post" action="/staff/${a(r.id)}/role" class="row">${await tok(c)}<select name="role">${["owner", "operator", "viewer"]
          .map((x) => `<option${x === r.role ? " selected" : ""}>${x}</option>`)
          .join("")}</select><button>Role badlo</button></form>${await miniForm(
          c,
          `/staff/${r.id}/status`,
          { status: r.status === "active" ? "disabled" : "active" },
          r.status === "active" ? "Band karo" : "Chalu karo",
          true,
        )}`;
    lines.push(
      `<tr><td>${e(r.name)}<br><small>${e(r.email)}</small></td><td>${e(r.role)}</td><td><span class="badge">${e(r.status)}</span></td><td>${e(formatIst(r.last_seen_at))}</td><td>${ctl}</td></tr>`,
    );
  }
  const body = `<h2>Staff</h2>
<table><tr><th>Naam</th><th>Role</th><th>Status</th><th>Aakhri baar</th><th></th></tr>${lines.join("")}</table>
<div class="card"><h3>Naya banda jodo</h3><p>Isse pehle Cloudflare Access mein bhi uska email allow karna padega.</p>
<form method="post" action="/staff/new">${await tok(c)}<label>Email</label><input name="email" type="email" required>
<label>Naam</label><input name="name" maxlength="80" required>
<label>Role</label><select name="role"><option>viewer</option><option>operator</option><option>owner</option></select>
<p><button>Add karo</button></p></form></div>`;
  return {
    html: page({ title: "Staff", staff: c.staff, path: "/staff", body, flash: flashFrom(c.url) }),
  };
}

export async function staffNewPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await addStaff(
      c.env,
      c.staff,
      {
        email: f.email ?? "",
        name: f.name ?? "",
        role: f.role ?? "",
        idempotencyKey: f.idempotency_key ?? "",
      },
      c.requestId,
      c.deps,
    ),
    "/staff",
    "/staff",
  );
}

export async function staffRolePost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await setStaffRole(
      c.env,
      c.staff,
      { id: c.params.id ?? "", role: f.role ?? "", idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/staff",
    "/staff",
  );
}

export async function staffStatusPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await setStaffStatus(
      c.env,
      c.staff,
      { id: c.params.id ?? "", status: f.status ?? "", idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/staff",
    "/staff",
  );
}

/* -------------------------------------------------------------------- Audit */

const PAGE = 100;

export async function auditPage(c: Ctx): Promise<Out> {
  const action = (c.url.searchParams.get("action") ?? "").trim().slice(0, 40);
  const pg = Math.min(Math.max(num(c.url.searchParams.get("page") ?? "0") ?? 0, 0), 500);
  const rows = (
    await c.env.CORE_DB.prepare(
      `SELECT l.at, l.action, l.entity_type, l.entity_id, l.detail, s.name AS sname
       FROM audit_log l LEFT JOIN staff_users s ON s.id = l.staff_id
       ${action ? "WHERE l.action = ?" : ""} ORDER BY l.at DESC, l.rowid DESC LIMIT ? OFFSET ?`,
    )
      .bind(...(action ? [action] : []), PAGE, pg * PAGE)
      .all<{
        at: string;
        action: string;
        entity_type: string;
        entity_id: string;
        detail: string;
        sname: string | null;
      }>()
  ).results;
  const nav = `${pg > 0 ? `<a href="/audit?page=${pg - 1}${action ? `&action=${a(encodeURIComponent(action))}` : ""}">Naye</a> ` : ""}${rows.length === PAGE ? `<a href="/audit?page=${pg + 1}${action ? `&action=${a(encodeURIComponent(action))}` : ""}">Purane</a>` : ""}`;
  const body = `<h2>Audit log</h2><p>Sirf ids aur codes. Naam, phone ya likha hua text yahan kabhi nahi aata.</p>
<form method="get" action="/audit" class="row"><input name="action" value="${a(action)}" placeholder="action, jaise order.payment" maxlength="40"><button>Filter</button></form>
<table><tr><th>Kab</th><th>Kisne</th><th>Kya</th><th>Kispar</th><th>Detail</th></tr>${rows
    .map(
      (r) =>
        `<tr><td>${e(formatIst(r.at))}</td><td>${e(r.sname ?? "system")}</td><td>${e(r.action)}</td><td>${e(r.entity_type)}<br><small>${e(r.entity_id)}</small></td><td><small>${e(r.detail)}</small></td></tr>`,
    )
    .join("")}</table><p>${nav}</p>`;
  return { html: page({ title: "Audit", staff: c.staff, path: "/audit", body }) };
}
