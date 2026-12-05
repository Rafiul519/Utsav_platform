import { linkTargets, sanitizeBlogHtml } from "@utsav/shared";
import type { Deps, Env, Staff } from "../env";
import { readIdem } from "../lib/audit";
import { isoUtc } from "../lib/time";
import { fail, guardedChange, type Result } from "./common";
import { triggerShowroomRebuild } from "./rebuild";

type Pick2 = Pick<Deps, "now" | "uuid">;
type Rebuild = Pick<Deps, "fetch" | "notify">;
type RebuildEnv = Pick<
  Env,
  "CORE_DB" | "GITHUB_REPO" | "GITHUB_DISPATCH_TOKEN" | "SHOWROOM_BUILD_HOOK_URL"
>;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Same rule as the sanitiser's links: https, or a path on our own site. Nothing else is a cover image. */
function safeImageUrl(v: string): boolean {
  return v.length <= 300 && /^(https:\/\/[^\s"'<>]+|\/(?!\/)[^\s"'<>]*)$/.test(v);
}

/* ------------------------------------------------------------------- Blog */

export interface PostInput {
  lang: string;
  topic: string;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  coverImage: string;
  seoTitle: string;
  seoDescription: string;
  authorName: string;
}

interface CleanPost {
  lang: "en" | "hi";
  topic: string;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  coverImage: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  authorName: string | null;
}

function cleanPost(i: PostInput): { ok: true; v: CleanPost } | { ok: false; message: string } {
  if (i.lang !== "en" && i.lang !== "hi") return { ok: false, message: "Language sahi nahi hai." };
  const topic = i.topic.trim();
  const slug = i.slug.trim();
  if (!SLUG_RE.test(topic) || topic.length > 40)
    return { ok: false, message: "Topic mein sirf chhote akshar, number aur '-' (max 40)." };
  if (!SLUG_RE.test(slug) || slug.length > 80)
    return { ok: false, message: "Slug mein sirf chhote akshar, number aur '-' (max 80)." };
  const title = i.title.trim();
  if (title.length < 1 || title.length > 120)
    return { ok: false, message: "Title 1 se 120 akshar ka ho." };
  const excerpt = i.excerpt.trim();
  if (excerpt.length > 300) return { ok: false, message: "Excerpt 300 akshar se chhota ho." };
  const body = sanitizeBlogHtml(i.body);
  if (body.length > 60000) return { ok: false, message: "Post bahut lambi hai (max 60000)." };
  const cover = i.coverImage.trim();
  if (cover && !safeImageUrl(cover))
    return { ok: false, message: "Cover image https:// link ya / se shuru hone wala path ho." };
  const seoTitle = i.seoTitle.trim();
  const seoDesc = i.seoDescription.trim();
  if (seoTitle.length > 60) return { ok: false, message: "SEO title 60 akshar tak." };
  if (seoDesc.length > 160) return { ok: false, message: "SEO description 160 akshar tak." };
  const author = i.authorName.trim();
  if (author.length > 80) return { ok: false, message: "Author naam 80 akshar tak." };
  return {
    ok: true,
    v: {
      lang: i.lang,
      topic,
      slug,
      title,
      excerpt,
      body,
      coverImage: cover || null,
      seoTitle: seoTitle || null,
      seoDescription: seoDesc || null,
      authorName: author || null,
    },
  };
}

export async function createPost(
  env: Pick<Env, "CORE_DB">,
  staff: Staff,
  input: PostInput & { idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  const c = cleanPost(input);
  if (!c.ok) return fail("validation", c.message);
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  const id = deps.uuid();
  const v = c.v;
  return guardedChange(db, {
    scope: "blog.create",
    key: input.idempotencyKey,
    value: { id },
    now,
    change: db
      .prepare(
        `INSERT INTO blog_posts (id, lang, topic, slug, title, excerpt, body, cover_image, seo_title, seo_description, author_name,
           status, version, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 1, ?, ?, ?)`,
      )
      .bind(
        id,
        v.lang,
        v.topic,
        v.slug,
        v.title,
        v.excerpt,
        v.body,
        v.coverImage,
        v.seoTitle,
        v.seoDescription,
        v.authorName,
        staff.id,
        now,
        now,
      ),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "blog.create",
      entityType: "blog_post",
      entityId: id,
      detail: { lang: v.lang },
      requestId,
    },
    conflictMessage: "Is language, topic aur slug ki post pehle se hai.",
  });
}

export async function updatePost(
  env: RebuildEnv,
  staff: Staff,
  input: PostInput & { id: string; expectedVersion: number; idempotencyKey: string },
  requestId: string,
  deps: Pick2 & Rebuild,
): Promise<Result<{ id: string; version: number }>> {
  const c = cleanPost(input);
  if (!c.ok) return fail("validation", c.message);
  const db = env.CORE_DB;
  const cur = await db
    .prepare("SELECT status, version FROM blog_posts WHERE id = ?")
    .bind(input.id)
    .first<{ status: string; version: number }>();
  if (!cur) return fail("not_found", "Post nahi mili.");
  const now = isoUtc(deps.now());
  const v = c.v;
  const r = await guardedChange(db, {
    scope: `blog.update:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id, version: input.expectedVersion + 1 },
    now,
    // A published post keeps its language, topic and slug: those make its web address.
    // To change them, unpublish first (and add a redirect).
    change: db
      .prepare(
        `UPDATE blog_posts SET title=?, excerpt=?, body=?, cover_image=?, seo_title=?, seo_description=?, author_name=?,
           lang=?, topic=?, slug=?, updated_at=?, version=version+1
         WHERE id=? AND version=? AND (status='draft' OR (lang=? AND topic=? AND slug=?))`,
      )
      .bind(
        v.title,
        v.excerpt,
        v.body,
        v.coverImage,
        v.seoTitle,
        v.seoDescription,
        v.authorName,
        v.lang,
        v.topic,
        v.slug,
        now,
        input.id,
        input.expectedVersion,
        v.lang,
        v.topic,
        v.slug,
      ),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "blog.update",
      entityType: "blog_post",
      entityId: input.id,
      detail: { published: cur.status === "published" },
      requestId,
    },
    conflictMessage:
      "Save nahi hua: post kisi aur ne badal di, ya published post ka topic/slug/language badla ja raha tha, ya yeh topic aur slug pehle se kisi post ka hai.",
  });
  if (r.ok && !r.replay && cur.status === "published") await triggerShowroomRebuild(env, deps);
  return r;
}

/** A post goes live only if the build will accept it: it must link to at least one template (R-79). */
export async function publishPost(
  env: RebuildEnv,
  staff: Staff,
  input: { id: string; expectedVersion: number; idempotencyKey: string },
  requestId: string,
  deps: Pick2 & Rebuild,
): Promise<Result<{ id: string }>> {
  const db = env.CORE_DB;
  // A double click must return the first answer, not "already published".
  const prev = await readIdem<{ id: string }>(db, `blog.publish:${input.id}`, input.idempotencyKey);
  if (prev) return { ok: true, value: prev, replay: true };
  const cur = await db
    .prepare("SELECT body, status FROM blog_posts WHERE id = ?")
    .bind(input.id)
    .first<{ body: string; status: string }>();
  if (!cur) return fail("not_found", "Post nahi mili.");
  if (cur.status === "published") return fail("conflict", "Post pehle se published hai.");
  if (!linkTargets(sanitizeBlogHtml(cur.body)).some((h) => h.startsWith("/templates/")))
    return fail(
      "validation",
      "Publish se pehle post mein kam se kam ek template ka link (/templates/...) daalein.",
    );
  const now = isoUtc(deps.now());
  const r = await guardedChange(db, {
    scope: `blog.publish:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db
      .prepare(
        `UPDATE blog_posts SET status='published', published_at=COALESCE(published_at, ?), updated_at=?, version=version+1
         WHERE id=? AND version=? AND status='draft'`,
      )
      .bind(now, now, input.id, input.expectedVersion),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "blog.publish",
      entityType: "blog_post",
      entityId: input.id,
      requestId,
    },
    conflictMessage: "Publish nahi hua: post badal gayi hai. Page reload karein.",
  });
  if (r.ok && !r.replay) await triggerShowroomRebuild(env, deps);
  return r;
}

export async function unpublishPost(
  env: RebuildEnv,
  staff: Staff,
  input: { id: string; expectedVersion: number; idempotencyKey: string },
  requestId: string,
  deps: Pick2 & Rebuild,
): Promise<Result<{ id: string }>> {
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  const r = await guardedChange(db, {
    scope: `blog.unpublish:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db
      .prepare(
        "UPDATE blog_posts SET status='draft', updated_at=?, version=version+1 WHERE id=? AND version=? AND status='published'",
      )
      .bind(now, input.id, input.expectedVersion),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "blog.unpublish",
      entityType: "blog_post",
      entityId: input.id,
      requestId,
    },
    conflictMessage: "Post published nahi hai ya badal gayi hai. Page reload karein.",
  });
  if (r.ok && !r.replay) await triggerShowroomRebuild(env, deps);
  return r;
}

/** Only a draft can be deleted. A published post must be unpublished first. */
export async function deletePost(
  env: Pick<Env, "CORE_DB">,
  staff: Staff,
  input: { id: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  return guardedChange(db, {
    scope: `blog.delete:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db.prepare("DELETE FROM blog_posts WHERE id=? AND status='draft'").bind(input.id),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "blog.delete",
      entityType: "blog_post",
      entityId: input.id,
      requestId,
    },
    conflictMessage: "Sirf draft post delete hoti hai.",
  });
}

/* ------------------------------------------------------------------ Offers */

export interface OfferInput {
  title: string;
  details: string;
  validTill: string;
  appliesToKind: string;
  appliesToRef: string;
}

/** Today's date in India, as YYYY-MM-DD: an offer is valid through the whole of its last day (IST). */
const todayIst = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

function validDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

async function cleanOffer(
  db: D1Database,
  i: OfferInput,
  now: Date,
): Promise<
  | {
      ok: true;
      v: { title: string; details: string; validTill: string; kind: string; ref: string | null };
    }
  | { ok: false; message: string }
> {
  const title = i.title.trim();
  const details = i.details.trim();
  if (title.length < 1 || title.length > 60)
    return { ok: false, message: "Title 1 se 60 akshar ka ho." };
  if (details.length > 200) return { ok: false, message: "Details 200 akshar tak." };
  if (!validDate(i.validTill)) return { ok: false, message: "Aakhri tareekh YYYY-MM-DD mein likhein." };
  if (i.validTill < todayIst(now)) return { ok: false, message: "Aakhri tareekh beet chuki hai." };
  if (!["all", "category", "template"].includes(i.appliesToKind))
    return { ok: false, message: "Offer kispar lagta hai, yeh sahi nahi hai." };
  let ref: string | null = null;
  if (i.appliesToKind !== "all") {
    ref = i.appliesToRef.trim();
    if (!SLUG_RE.test(ref) || ref.length > 40)
      return { ok: false, message: "Category ya template ka slug likhein (chhote akshar, '-')." };
    if (i.appliesToKind === "template") {
      const t = await db.prepare("SELECT 1 AS x FROM templates WHERE slug = ?").bind(ref).first();
      if (!t) return { ok: false, message: "Yeh template nahi mila." };
    }
  }
  return { ok: true, v: { title, details, validTill: i.validTill, kind: i.appliesToKind, ref } };
}

export async function createOffer(
  env: Pick<Env, "CORE_DB">,
  staff: Staff,
  input: OfferInput & { idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  const db = env.CORE_DB;
  const c = await cleanOffer(db, input, deps.now());
  if (!c.ok) return fail("validation", c.message);
  const now = isoUtc(deps.now());
  const id = deps.uuid();
  return guardedChange(db, {
    scope: "offer.create",
    key: input.idempotencyKey,
    value: { id },
    now,
    change: db
      .prepare(
        `INSERT INTO offers (id, title, details, valid_till, applies_to_kind, applies_to_ref, active, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(id, c.v.title, c.v.details, c.v.validTill, c.v.kind, c.v.ref, staff.id, now),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "offer.create",
      entityType: "offer",
      entityId: id,
      detail: { kind: c.v.kind },
      requestId,
    },
    conflictMessage: "Offer save nahi hua.",
  });
}

export async function editOffer(
  env: RebuildEnv,
  staff: Staff,
  input: OfferInput & { id: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2 & Rebuild,
): Promise<Result<{ id: string }>> {
  const db = env.CORE_DB;
  const c = await cleanOffer(db, input, deps.now());
  if (!c.ok) return fail("validation", c.message);
  const now = isoUtc(deps.now());
  const was = await db
    .prepare("SELECT active FROM offers WHERE id = ?")
    .bind(input.id)
    .first<{ active: number }>();
  const r = await guardedChange(db, {
    scope: `offer.edit:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db
      .prepare(
        `UPDATE offers SET title=?, details=?, valid_till=?, applies_to_kind=?, applies_to_ref=?, updated_by=?, updated_at=? WHERE id=?`,
      )
      .bind(c.v.title, c.v.details, c.v.validTill, c.v.kind, c.v.ref, staff.id, now, input.id),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "offer.edit",
      entityType: "offer",
      entityId: input.id,
      requestId,
    },
    conflictMessage: "Offer nahi mila.",
  });
  if (r.ok && !r.replay && was?.active === 1) await triggerShowroomRebuild(env, deps);
  return r;
}

/**
 * Only ONE offer can be active (a unique index also enforces it). Turning one on switches the
 * other off in the same batch, and only if the offer being turned on exists and has not expired.
 */
export async function setOfferActive(
  env: RebuildEnv,
  staff: Staff,
  input: { id: string; active: boolean; idempotencyKey: string },
  requestId: string,
  deps: Pick2 & Rebuild,
): Promise<Result<{ id: string }>> {
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  const today = todayIst(deps.now());
  const r = await guardedChange(db, {
    scope: `offer.active:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    before: input.active
      ? [
          db
            .prepare(
              `UPDATE offers SET active=0, updated_by=?, updated_at=? WHERE active=1 AND id<>?
               AND EXISTS (SELECT 1 FROM offers WHERE id=? AND active=0 AND valid_till>=?)`,
            )
            .bind(staff.id, now, input.id, input.id, today),
        ]
      : [],
    change: input.active
      ? db
          .prepare(
            "UPDATE offers SET active=1, updated_by=?, updated_at=? WHERE id=? AND active=0 AND valid_till>=?",
          )
          .bind(staff.id, now, input.id, today)
      : db
          .prepare("UPDATE offers SET active=0, updated_by=?, updated_at=? WHERE id=? AND active=1")
          .bind(staff.id, now, input.id),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: input.active ? "offer.activate" : "offer.deactivate",
      entityType: "offer",
      entityId: input.id,
      requestId,
    },
    conflictMessage: input.active
      ? "Offer chalu nahi hua: nahi mila, pehle se chalu hai, ya uski tareekh beet gayi."
      : "Offer chalu nahi hai.",
  });
  if (r.ok && !r.replay) await triggerShowroomRebuild(env, deps);
  return r;
}

export async function deleteOffer(
  env: Pick<Env, "CORE_DB">,
  staff: Staff,
  input: { id: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  return guardedChange(db, {
    scope: `offer.delete:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db.prepare("DELETE FROM offers WHERE id=? AND active=0").bind(input.id),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "offer.delete",
      entityType: "offer",
      entityId: input.id,
      requestId,
    },
    conflictMessage: "Chalu offer delete nahi hota. Pehle band karein.",
  });
}

/* --------------------------------------------------------------- Redirects */

const MAX_REDIRECTS = 2000; // Cloudflare's static limit (the showroom build refuses more).

/** `*` and `:name` mean "wildcard" in the redirects file, so they are never allowed here. */
const pathOk = (p: string) =>
  p.length >= 1 &&
  p.length <= 200 &&
  p.startsWith("/") &&
  !p.startsWith("//") &&
  !/[\s?#*:\\]/.test(p) &&
  // eslint-disable-next-line no-control-regex
  !/[\u0000-\u001F\u007F]/.test(p);

export async function createRedirect(
  env: RebuildEnv,
  staff: Staff,
  input: { from: string; to: string; status: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2 & Rebuild,
): Promise<Result<{ id: string }>> {
  const from = input.from.trim();
  const to = input.to.trim();
  const code = Number(input.status);
  if (!pathOk(from) || !pathOk(to))
    return fail("validation", "Dono path '/' se shuru hon, bina space, ?, #, * ya : ke.");
  if (code !== 301 && code !== 302) return fail("validation", "Code 301 ya 302 hona chahiye.");
  if (from === to) return fail("validation", "Jahan se aur jahan tak ek hi nahi ho sakte.");
  const db = env.CORE_DB;
  const back = await db
    .prepare("SELECT 1 AS x FROM redirects WHERE from_path = ? AND to_path = ?")
    .bind(to, from)
    .first();
  if (back) return fail("validation", "Isse redirect ka chakkar (loop) ban jayega.");
  const now = isoUtc(deps.now());
  const id = deps.uuid();
  const r = await guardedChange(db, {
    scope: "redirect.create",
    key: input.idempotencyKey,
    value: { id },
    now,
    change: db
      .prepare(
        `INSERT INTO redirects (id, from_path, to_path, status_code, created_by, created_at)
         SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM redirects) < ${MAX_REDIRECTS}`,
      )
      .bind(id, from, to, code, staff.id, now),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "redirect.create",
      entityType: "redirect",
      entityId: id,
      detail: { code },
      requestId,
    },
    conflictMessage: "Redirect save nahi hua: yeh 'jahan se' pehle se hai, ya limit (2000) poori ho gayi.",
  });
  if (r.ok && !r.replay) await triggerShowroomRebuild(env, deps);
  return r;
}

export async function deleteRedirect(
  env: RebuildEnv,
  staff: Staff,
  input: { id: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2 & Rebuild,
): Promise<Result<{ id: string }>> {
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  const r = await guardedChange(db, {
    scope: `redirect.delete:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db.prepare("DELETE FROM redirects WHERE id=?").bind(input.id),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "redirect.delete",
      entityType: "redirect",
      entityId: input.id,
      requestId,
    },
    conflictMessage: "Redirect nahi mila.",
  });
  if (r.ok && !r.replay) await triggerShowroomRebuild(env, deps);
  return r;
}
