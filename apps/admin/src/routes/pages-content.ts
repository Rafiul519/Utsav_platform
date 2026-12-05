import { can, escapeAttr, escapeHtml } from "@utsav/shared";
import { formatIst } from "../lib/time";
import {
  createOffer,
  createPost,
  createRedirect,
  deleteOffer,
  deletePost,
  deleteRedirect,
  editOffer,
  publishPost,
  setOfferActive,
  unpublishPost,
  updatePost,
} from "../services/content.service";
import { triggerShowroomRebuild } from "../services/rebuild";
import { page } from "../views/layout";
import { type Ctx, flashFrom, num, type Out, result, tok } from "./pages";

const e = escapeHtml;
const a = escapeAttr;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;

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

const notFound = (c: Ctx, path: string): Out => ({
  html: page({ title: "Nahi mila", staff: c.staff, path, body: "<h2>Nahi mila</h2>" }),
  status: 404,
});

/* -------------------------------------------------------------------- Blog */

interface PostRow {
  id: string;
  lang: string;
  topic: string;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  cover_image: string | null;
  seo_title: string | null;
  seo_description: string | null;
  author_name: string | null;
  status: string;
  published_at: string | null;
  version: number;
  updated_at: string;
}

export async function blogList(c: Ctx): Promise<Out> {
  const rows = (
    await c.env.CORE_DB.prepare(
      "SELECT id, lang, topic, slug, title, status, updated_at FROM blog_posts ORDER BY CASE status WHEN 'draft' THEN 0 ELSE 1 END, updated_at DESC LIMIT 200",
    ).all<Pick<PostRow, "id" | "lang" | "topic" | "slug" | "title" | "status" | "updated_at">>()
  ).results;
  const edit = can(c.staff.role, "blog.edit");
  const rebuild = edit
    ? `<div class="card"><b>Showroom dobara banao</b><p>Post, offer ya redirect badalne par yeh khud hota hai. Agar na hua ho to yahan se karein.</p>${await miniForm(c, "/blog/rebuild", {}, "Rebuild showroom", true)}</div>`
    : "";
  const body = `<h2>Blog</h2>${edit ? '<p><a href="/blog/new">+ Nayi post</a></p>' : ""}${rebuild}
<table><tr><th>Title</th><th>Address</th><th>Status</th><th>Updated</th></tr>${rows
    .map(
      (r) =>
        `<tr><td><a href="/blog/${a(r.id)}">${e(r.title)}</a></td><td>${e(r.lang)} /blog/${e(r.topic)}/${e(r.slug)}/</td><td><span class="badge">${e(r.status)}</span></td><td>${e(formatIst(r.updated_at))}</td></tr>`,
    )
    .join("")}</table>`;
  return {
    html: page({ title: "Blog", staff: c.staff, path: "/blog", body, flash: flashFrom(c.url) }),
  };
}

function postForm(p: Partial<PostRow>, locked: boolean, disabled: boolean): string {
  const d = disabled ? " disabled" : "";
  const lock = locked ? " readonly" : "";
  return `<label>Language</label><select name="lang"${locked ? " disabled" : d}><option value="en"${p.lang === "en" ? " selected" : ""}>English</option><option value="hi"${p.lang === "hi" ? " selected" : ""}>Hindi</option></select>${locked ? `<input type="hidden" name="lang" value="${a(p.lang ?? "en")}">` : ""}
<label>Topic (address ka hissa)</label><input name="topic" maxlength="40" value="${a(p.topic ?? "")}"${lock}${d}>
<label>Slug (address ka hissa)</label><input name="slug" maxlength="80" value="${a(p.slug ?? "")}"${lock}${d}>
<label>Title</label><input name="title" maxlength="120" value="${a(p.title ?? "")}"${d}>
<label>Excerpt (chhota saar)</label><textarea name="excerpt" maxlength="300"${d}>${e(p.excerpt ?? "")}</textarea>
<label>Post (HTML: h2, h3, p, strong, em, ul, ol, li, a, img, details, summary). Kam se kam ek /templates/ ka link zaroor.</label><textarea name="body" rows="14" maxlength="60000"${d}>${e(p.body ?? "")}</textarea>
<label>Cover image (https:// link ya /path)</label><input name="cover" maxlength="300" value="${a(p.cover_image ?? "")}"${d}>
<label>SEO title (60 tak)</label><input name="seo_title" maxlength="60" value="${a(p.seo_title ?? "")}"${d}>
<label>SEO description (160 tak)</label><input name="seo_description" maxlength="160" value="${a(p.seo_description ?? "")}"${d}>
<label>Author</label><input name="author" maxlength="80" value="${a(p.author_name ?? "")}"${d}>`;
}

export async function blogNewForm(c: Ctx): Promise<Out> {
  const body = `<h2>Nayi post</h2><form method="post" action="/blog/new">${await tok(c)}${postForm({ lang: "en" }, false, false)}<p><button>Draft save karo</button></p></form>`;
  return {
    html: page({ title: "Nayi post", staff: c.staff, path: "/blog", body, flash: flashFrom(c.url) }),
  };
}

const postFields = (f: Record<string, string>) => ({
  lang: f.lang ?? "",
  topic: f.topic ?? "",
  slug: f.slug ?? "",
  title: f.title ?? "",
  excerpt: f.excerpt ?? "",
  body: f.body ?? "",
  coverImage: f.cover ?? "",
  seoTitle: f.seo_title ?? "",
  seoDescription: f.seo_description ?? "",
  authorName: f.author ?? "",
});

export async function blogNewPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const r = await createPost(
    c.env,
    c.staff,
    { ...postFields(f), idempotencyKey: f.idempotency_key ?? "" },
    c.requestId,
    c.deps,
  );
  return r.ok ? { redirect: `/blog/${r.value.id}?m=saved` } : result(c, r, "/blog", "/blog/new");
}

export async function blogEdit(c: Ctx): Promise<Out> {
  const id = c.params.id ?? "";
  if (!ID_RE.test(id)) return notFound(c, "/blog");
  const p = await c.env.CORE_DB.prepare("SELECT * FROM blog_posts WHERE id = ?")
    .bind(id)
    .first<PostRow>();
  if (!p) return notFound(c, "/blog");
  const edit = can(c.staff.role, "blog.edit");
  const published = p.status === "published";
  const actions = edit
    ? published
      ? await miniForm(c, `/blog/${p.id}/unpublish`, { version: String(p.version) }, "Unpublish", true)
      : `${await miniForm(c, `/blog/${p.id}/publish`, { version: String(p.version) }, "Publish")}${await miniForm(c, `/blog/${p.id}/delete`, {}, "Draft delete karo", true)}`
    : "";
  const body = `<h2>${e(p.title)}</h2><p><span class="badge">${e(p.status)}</span> ${p.published_at ? `Published: ${e(formatIst(p.published_at))}` : ""}</p>
${published ? "<p>Published post ka topic, slug aur language nahi badal sakte. Badalna ho to pehle Unpublish karein aur Redirects mein purana address naye par bhej dein.</p>" : ""}
<form method="post" action="/blog/${a(p.id)}/save">${await tok(c)}<input type="hidden" name="version" value="${p.version}">${postForm(p, published, !edit)}${edit ? "<p><button>Save</button></p>" : ""}</form>
<div class="row">${actions}</div>`;
  return {
    html: page({ title: "Post", staff: c.staff, path: "/blog", body, flash: flashFrom(c.url) }),
  };
}

export async function blogSavePost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const id = c.params.id ?? "";
  const r = await updatePost(
    c.env,
    c.staff,
    {
      ...postFields(f),
      id,
      expectedVersion: num(f.version) ?? -1,
      idempotencyKey: f.idempotency_key ?? "",
    },
    c.requestId,
    c.deps,
  );
  return result(c, r, `/blog/${id}`, `/blog/${id}`);
}

export async function blogPublishPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const id = c.params.id ?? "";
  return result(
    c,
    await publishPost(
      c.env,
      c.staff,
      { id, expectedVersion: num(f.version) ?? -1, idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    `/blog/${id}`,
    `/blog/${id}`,
  );
}

export async function blogUnpublishPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const id = c.params.id ?? "";
  return result(
    c,
    await unpublishPost(
      c.env,
      c.staff,
      { id, expectedVersion: num(f.version) ?? -1, idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    `/blog/${id}`,
    `/blog/${id}`,
  );
}

export async function blogDeletePost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  const id = c.params.id ?? "";
  return result(
    c,
    await deletePost(
      c.env,
      c.staff,
      { id, idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/blog",
    `/blog/${id}`,
  );
}

export async function blogRebuildPost(c: Ctx): Promise<Out> {
  const ok = await triggerShowroomRebuild(c.env, c.deps);
  return {
    redirect: ok
      ? `/blog?m=info&e=${encodeURIComponent("Showroom rebuild shuru ho gaya (1-3 minute).")}`
      : `/blog?m=err&e=${encodeURIComponent("Rebuild shuru nahi hua. SHOWROOM_BUILD_HOOK_URL (Cloudflare deploy hook) ya GITHUB_REPO + GITHUB_DISPATCH_TOKEN check karein, ya Cloudflare mein Showroom ko Retry build karein.")}`,
  };
}

/* ------------------------------------------------------------------ Offers */

interface OfferRow {
  id: string;
  title: string;
  details: string;
  valid_till: string;
  applies_to_kind: string;
  applies_to_ref: string | null;
  active: number;
}

const offerFields = (f: Record<string, string>) => ({
  title: f.title ?? "",
  details: f.details ?? "",
  validTill: f.valid_till ?? "",
  appliesToKind: f.kind ?? "",
  appliesToRef: f.ref ?? "",
});

function offerInputs(o: Partial<OfferRow>): string {
  const kind = o.applies_to_kind ?? "all";
  return `<label>Title (60 tak)</label><input name="title" maxlength="60" value="${a(o.title ?? "")}">
<label>Details (200 tak)</label><input name="details" maxlength="200" value="${a(o.details ?? "")}">
<label>Aakhri tareekh (YYYY-MM-DD, us din raat tak)</label><input name="valid_till" value="${a(o.valid_till ?? "")}" placeholder="2026-12-31">
<label>Kispar</label><select name="kind">${["all", "category", "template"].map((k) => `<option value="${k}"${k === kind ? " selected" : ""}>${k}</option>`).join("")}</select>
<label>Category ya template slug (sab ke liye khali)</label><input name="ref" maxlength="40" value="${a(o.applies_to_ref ?? "")}">`;
}

export async function offersPage(c: Ctx): Promise<Out> {
  const rows = (
    await c.env.CORE_DB.prepare(
      "SELECT id, title, details, valid_till, applies_to_kind, applies_to_ref, active FROM offers ORDER BY active DESC, valid_till DESC LIMIT 100",
    ).all<OfferRow>()
  ).results;
  const owner = can(c.staff.role, "offer.edit");
  const cards: string[] = [];
  for (const o of rows) {
    const ctl = owner
      ? `<form method="post" action="/offers/${a(o.id)}/edit">${await tok(c)}${offerInputs(o)}<p><button>Save</button></p></form>
<div class="row">${await miniForm(c, `/offers/${o.id}/active`, { active: o.active ? "0" : "1" }, o.active ? "Band karo" : "Chalu karo", !!o.active)}${o.active ? "" : await miniForm(c, `/offers/${o.id}/delete`, {}, "Delete", true)}</div>`
      : "";
    cards.push(
      `<div class="card"><b>${e(o.title)}</b> ${o.active ? '<span class="badge">chalu</span>' : '<span class="badge">band</span>'}<br>${e(o.details)}<br>Tak: ${e(o.valid_till)} | ${e(o.applies_to_kind)}${o.applies_to_ref ? ` (${e(o.applies_to_ref)})` : ""}${ctl}</div>`,
    );
  }
  const create = owner
    ? `<div class="card"><h3>Naya offer</h3><form method="post" action="/offers/new">${await tok(c)}${offerInputs({})}<p><button>Add karo</button></p></form></div>`
    : "";
  const body = `<h2>Offers</h2><p>Ek samay par sirf ek offer chalu ho sakta hai. Naya chalu karne par purana khud band ho jata hai. Tareekh nikalne ke baad banner khud hat jata hai.</p>${cards.join("") || "<p>Koi offer nahi.</p>"}${create}`;
  return {
    html: page({ title: "Offers", staff: c.staff, path: "/offers", body, flash: flashFrom(c.url) }),
  };
}

export async function offerNewPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await createOffer(
      c.env,
      c.staff,
      { ...offerFields(f), idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/offers",
    "/offers",
  );
}

export async function offerEditPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await editOffer(
      c.env,
      c.staff,
      { ...offerFields(f), id: c.params.id ?? "", idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/offers",
    "/offers",
  );
}

export async function offerActivePost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await setOfferActive(
      c.env,
      c.staff,
      { id: c.params.id ?? "", active: f.active === "1", idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/offers",
    "/offers",
  );
}

export async function offerDeletePost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await deleteOffer(
      c.env,
      c.staff,
      { id: c.params.id ?? "", idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/offers",
    "/offers",
  );
}

/* --------------------------------------------------------------- Redirects */

export async function redirectsPage(c: Ctx): Promise<Out> {
  const rows = (
    await c.env.CORE_DB.prepare(
      "SELECT id, from_path, to_path, status_code, created_at FROM redirects ORDER BY from_path LIMIT 500",
    ).all<{ id: string; from_path: string; to_path: string; status_code: number; created_at: string }>()
  ).results;
  const edit = can(c.staff.role, "blog.edit");
  const lines: string[] = [];
  for (const r of rows)
    lines.push(
      `<tr><td>${e(r.from_path)}</td><td>${e(r.to_path)}</td><td>${r.status_code}</td><td>${edit ? await miniForm(c, `/redirects/${r.id}/delete`, {}, "Hatao", true) : ""}</td></tr>`,
    );
  const create = edit
    ? `<div class="card"><h3>Naya redirect</h3><form method="post" action="/redirects/new">${await tok(c)}
<label>Purana address (jaise /blog/birthday/old-post/)</label><input name="from" maxlength="200" required>
<label>Naya address (jaise /blog/birthday/new-post/)</label><input name="to" maxlength="200" required>
<label>Code</label><select name="status"><option value="301">301 (hamesha ke liye)</option><option value="302">302 (abhi ke liye)</option></select>
<p><button>Add karo</button></p></form></div>`
    : "";
  const body = `<h2>Redirects</h2><p>Showroom ke rebuild ke baad lagu hote hain.</p>
<table><tr><th>Se</th><th>Par</th><th>Code</th><th></th></tr>${lines.join("")}</table>${create}`;
  return {
    html: page({
      title: "Redirects",
      staff: c.staff,
      path: "/redirects",
      body,
      flash: flashFrom(c.url),
    }),
  };
}

export async function redirectNewPost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await createRedirect(
      c.env,
      c.staff,
      {
        from: f.from ?? "",
        to: f.to ?? "",
        status: f.status ?? "",
        idempotencyKey: f.idempotency_key ?? "",
      },
      c.requestId,
      c.deps,
    ),
    "/redirects",
    "/redirects",
  );
}

export async function redirectDeletePost(c: Ctx): Promise<Out> {
  const f = c.form ?? {};
  return result(
    c,
    await deleteRedirect(
      c.env,
      c.staff,
      { id: c.params.id ?? "", idempotencyKey: f.idempotency_key ?? "" },
      c.requestId,
      c.deps,
    ),
    "/redirects",
    "/redirects",
  );
}
