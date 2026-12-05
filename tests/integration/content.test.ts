import { describe, expect, it } from "vitest";
import {
  createOffer,
  createPost,
  createRedirect,
  deleteOffer,
  deletePost,
  deleteRedirect,
  editOffer,
  type PostInput,
  publishPost,
  setOfferActive,
  unpublishPost,
  updatePost,
} from "../../apps/admin/src/services/content.service";
import { buildSiteContent } from "../../apps/admin/src/services/export.service";
import { triggerShowroomRebuild } from "../../apps/admin/src/services/rebuild";
import { count, key, setup } from "../helpers/site-fixture";

const ok = (r: { ok: boolean }) => r.ok;
const code = (r: { ok: boolean; code?: string }) => (r.ok ? "ok" : r.code);

const GOOD_BODY = '<h2>Hello</h2><p>See <a href="/templates/birthday/">our birthday templates</a>.</p>';
const post = (over: Partial<PostInput> = {}): PostInput => ({
  lang: "en",
  topic: "birthday",
  slug: "first-post",
  title: "First post",
  excerpt: "Short",
  body: GOOD_BODY,
  coverImage: "",
  seoTitle: "",
  seoDescription: "",
  authorName: "",
  ...over,
});

function env(s: ReturnType<typeof setup>) {
  return { ...s.env, GITHUB_REPO: "me/repo", GITHUB_DISPATCH_TOKEN: "tok" };
}
function recorder(status = 204) {
  const calls: Array<{ url: string; body: string; auth: string }> = [];
  return {
    calls,
    deps: {
      fetch: async (u: string, i?: RequestInit) => {
        calls.push({
          url: u,
          body: String(i?.body ?? ""),
          auth: String((i?.headers as Record<string, string>)?.Authorization ?? ""),
        });
        return new Response(null, { status });
      },
    },
  };
}
const row = (s: ReturnType<typeof setup>, sql: string) =>
  s.core.prepare(sql).get() as Record<string, string | number | null>;

async function draft(s: ReturnType<typeof setup>, over: Partial<PostInput> = {}) {
  const r = await createPost(s.env, s.op, { ...post(over), idempotencyKey: key() }, "r", s.deps);
  if (!r.ok) throw new Error(r.message);
  return r.value.id;
}

describe("Blog posts", () => {
  it("saves a draft; script and event handlers are removed from the body on save", async () => {
    const s = setup();
    const id = await draft(
      s,
      { body: `${GOOD_BODY}<script>alert(1)</script><p onclick="x()">hi</p>` },
    );
    const b = String(row(s, `SELECT body FROM blog_posts WHERE id='${id}'`).body);
    expect(b.includes("<script")).toBe(false);
    expect(b.includes("onclick")).toBe(false);
    expect(b.includes("/templates/birthday/")).toBe(true);
    expect(row(s, "SELECT status FROM blog_posts").status).toBe("draft");
  });

  it("refuses bad fields and a repeated address", async () => {
    const s = setup();
    const bad: Array<Partial<PostInput>> = [
      { lang: "fr" },
      { topic: "Bad Topic" },
      { slug: "a/b" },
      { slug: "" },
      { title: " " },
      { excerpt: "x".repeat(301) },
      { coverImage: "javascript:alert(1)" },
      { coverImage: "//evil.com/a.png" },
      { seoTitle: "x".repeat(61) },
      { seoDescription: "x".repeat(161) },
    ];
    for (const b of bad)
      expect(code(await createPost(s.env, s.op, { ...post(b), idempotencyKey: key() }, "r", s.deps)), JSON.stringify(b)).toBe("validation");
    await draft(s);
    expect(code(await createPost(s.env, s.op, { ...post(), idempotencyKey: key() }, "r", s.deps))).toBe("conflict");
    expect(count(s.core, "SELECT COUNT(*) n FROM blog_posts")).toBe(1);
  });

  it("a double click on Save creates one post", async () => {
    const s = setup();
    const k = key();
    await createPost(s.env, s.op, { ...post(), idempotencyKey: k }, "r", s.deps);
    await createPost(s.env, s.op, { ...post(), idempotencyKey: k }, "r", s.deps);
    expect(count(s.core, "SELECT COUNT(*) n FROM blog_posts")).toBe(1);
  });

  it("update uses the version: a stale save is refused", async () => {
    const s = setup();
    const id = await draft(s);
    const save = (version: number, title: string) =>
      updatePost(env(s), s.op, { ...post({ title }), id, expectedVersion: version, idempotencyKey: key() }, "r", { ...s.deps, ...recorder().deps });
    expect(ok(await save(1, "Second"))).toBe(true);
    expect(code(await save(1, "Third"))).toBe("conflict");
    expect(row(s, "SELECT title, version FROM blog_posts").title).toBe("Second");
    expect(row(s, "SELECT version v FROM blog_posts").v).toBe(2);
  });

  it("will not publish without a template link, and the failed try writes nothing", async () => {
    const s = setup();
    const id = await draft(s, { body: "<p>no links here</p>" });
    const rec = recorder();
    const r = await publishPost(env(s), s.op, { id, expectedVersion: 1, idempotencyKey: key() }, "r", { ...s.deps, ...rec.deps });
    expect(code(r)).toBe("validation");
    expect(row(s, "SELECT status FROM blog_posts").status).toBe("draft");
    expect(rec.calls.length).toBe(0);
    // A link that only LOOKS like a template link (other site) does not count.
    const id2 = await draft(s, { slug: "second", body: '<p><a href="https://evil.com/templates/x">x</a></p>' });
    expect(code(await publishPost(env(s), s.op, { id: id2, expectedVersion: 1, idempotencyKey: key() }, "r", { ...s.deps, ...rec.deps }))).toBe("validation");
  });

  it("publish sets the date, asks GitHub for a rebuild once, and a double click does nothing more", async () => {
    const s = setup();
    const id = await draft(s);
    const rec = recorder();
    const k = key();
    const go = () => publishPost(env(s), s.op, { id, expectedVersion: 1, idempotencyKey: k }, "r", { ...s.deps, ...rec.deps });
    expect(ok(await go())).toBe(true);
    expect(ok(await go())).toBe(true);
    const r = row(s, "SELECT status, published_at p FROM blog_posts");
    expect(r.status).toBe("published");
    expect(r.p).toBe("2026-11-30T10:00:00Z");
    expect(rec.calls.length).toBe(1);
    expect(rec.calls[0]?.url).toBe("https://api.github.com/repos/me/repo/dispatches");
    expect(rec.calls[0]?.body).toBe('{"event_type":"showroom-rebuild"}');
    expect(rec.calls[0]?.auth).toBe("Bearer tok");
  });

  it("a published post cannot change its address, can change its text, and unpublish brings it back to draft", async () => {
    const s = setup();
    const id = await draft(s);
    const rec = recorder();
    const d = { ...s.deps, ...rec.deps };
    await publishPost(env(s), s.op, { id, expectedVersion: 1, idempotencyKey: key() }, "r", d);
    const upd = (over: Partial<PostInput>, v: number) =>
      updatePost(env(s), s.op, { ...post(over), id, expectedVersion: v, idempotencyKey: key() }, "r", d);
    expect(code(await upd({ slug: "moved" }, 2))).toBe("conflict");
    expect(code(await upd({ lang: "hi" }, 2))).toBe("conflict");
    expect(ok(await upd({ title: "Better title" }, 2))).toBe(true);
    expect(rec.calls.length).toBe(2); // publish + edit of a live post
    expect(ok(await unpublishPost(env(s), s.op, { id, expectedVersion: 3, idempotencyKey: key() }, "r", d))).toBe(true);
    expect(row(s, "SELECT status FROM blog_posts").status).toBe("draft");
    expect(rec.calls.length).toBe(3);
    expect(ok(await upd({ slug: "moved" }, 4))).toBe(true); // a draft may move
  });

  it("only drafts can be deleted", async () => {
    const s = setup();
    const id = await draft(s);
    const d = { ...s.deps, ...recorder().deps };
    await publishPost(env(s), s.op, { id, expectedVersion: 1, idempotencyKey: key() }, "r", d);
    expect(code(await deletePost(s.env, s.op, { id, idempotencyKey: key() }, "r", s.deps))).toBe("conflict");
    expect(count(s.core, "SELECT COUNT(*) n FROM blog_posts")).toBe(1);
    await unpublishPost(env(s), s.op, { id, expectedVersion: 2, idempotencyKey: key() }, "r", d);
    expect(ok(await deletePost(s.env, s.op, { id, idempotencyKey: key() }, "r", s.deps))).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM blog_posts")).toBe(0);
  });

  it("audit rows hold ids and flags only, never titles or text", async () => {
    const s = setup();
    const id = await draft(s, { title: "Secret launch plan" });
    await publishPost(env(s), s.op, { id, expectedVersion: 1, idempotencyKey: key() }, "r", { ...s.deps, ...recorder().deps });
    const all = (s.core.prepare("SELECT detail, entity_id FROM audit_log").all() as Array<{ detail: string }>).map((r) => r.detail).join("");
    expect(all.includes("Secret")).toBe(false);
  });
});

describe("Offers", () => {
  const offer = (over: Record<string, string> = {}) => ({
    title: "Festive 20% off",
    details: "On all birthday templates",
    validTill: "2026-12-31",
    appliesToKind: "all",
    appliesToRef: "",
    idempotencyKey: key(),
    ...over,
  });
  const mk = async (s: ReturnType<typeof setup>, over: Record<string, string> = {}) => {
    const r = await createOffer(s.env, s.owner, offer(over), "r", s.deps);
    if (!r.ok) throw new Error(r.message);
    return r.value.id;
  };

  it("validates fields, dates, kind and template", async () => {
    const s = setup();
    const bad: Array<Record<string, string>> = [
      { title: "" },
      { title: "x".repeat(61) },
      { details: "x".repeat(201) },
      { validTill: "31-12-2026" },
      { validTill: "2026-02-30" },
      { validTill: "2026-11-29" }, // yesterday in India
      { appliesToKind: "everything" },
      { appliesToKind: "category", appliesToRef: "" },
      { appliesToKind: "category", appliesToRef: "Bad Slug" },
      { appliesToKind: "template", appliesToRef: "no-such-template" },
    ];
    for (const b of bad) expect(code(await createOffer(s.env, s.owner, offer(b), "r", s.deps)), JSON.stringify(b)).toBe("validation");
    expect(ok(await createOffer(s.env, s.owner, offer({ appliesToKind: "template", appliesToRef: "ref-test" }), "r", s.deps))).toBe(true);
    expect(ok(await createOffer(s.env, s.owner, offer({ appliesToKind: "category", appliesToRef: "birthday" }), "r", s.deps))).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM offers")).toBe(2);
  });

  it("today (India date) is still valid on its last day", async () => {
    const s = setup();
    s.clock.now = new Date("2026-12-31T18:00:00Z"); // 23:30 on 31 Dec in India
    expect(ok(await createOffer(s.env, s.owner, offer({ validTill: "2026-12-31" }), "r", s.deps))).toBe(true);
    s.clock.now = new Date("2026-12-31T19:00:00Z"); // 00:30 on 1 Jan in India
    expect(code(await createOffer(s.env, s.owner, offer({ validTill: "2026-12-31" }), "r", s.deps))).toBe("validation");
  });

  it("only one offer is active: turning one on switches the other off", async () => {
    const s = setup();
    const a = await mk(s);
    const b = await mk(s, { title: "Second offer" });
    const d = { ...s.deps, ...recorder().deps };
    const on = (id: string, active: boolean) => setOfferActive(env(s), s.owner, { id, active, idempotencyKey: key() }, "r", d);
    expect(ok(await on(a, true))).toBe(true);
    expect(ok(await on(b, true))).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM offers WHERE active=1")).toBe(1);
    expect(count(s.core, `SELECT COUNT(*) n FROM offers WHERE active=1 AND id='${b}'`)).toBe(1);
    expect(code(await on(b, true))).toBe("conflict");
    expect(ok(await on(b, false))).toBe(true);
    expect(code(await on(b, false))).toBe("conflict");
    expect(count(s.core, "SELECT COUNT(*) n FROM offers WHERE active=1")).toBe(0);
  });

  it("turning on a missing or expired offer does NOT switch the current one off", async () => {
    const s = setup();
    const a = await mk(s);
    const old = await mk(s, { title: "Old", validTill: "2026-12-01" });
    const d = { ...s.deps, ...recorder().deps };
    await setOfferActive(env(s), s.owner, { id: a, active: true, idempotencyKey: key() }, "r", d);
    s.clock.now = new Date("2026-12-10T10:00:00Z"); // "old" has expired by now (a runs to 31 Dec)
    expect(code(await setOfferActive(env(s), s.owner, { id: old, active: true, idempotencyKey: key() }, "r", d))).toBe("conflict");
    expect(code(await setOfferActive(env(s), s.owner, { id: "missing", active: true, idempotencyKey: key() }, "r", d))).toBe("conflict");
    expect(count(s.core, `SELECT COUNT(*) n FROM offers WHERE active=1 AND id='${a}'`)).toBe(1);
  });

  it("an active offer cannot be deleted; an inactive one can; editing a live offer rebuilds", async () => {
    const s = setup();
    const a = await mk(s);
    const rec = recorder();
    const d = { ...s.deps, ...rec.deps };
    await setOfferActive(env(s), s.owner, { id: a, active: true, idempotencyKey: key() }, "r", d);
    expect(code(await deleteOffer(s.env, s.owner, { id: a, idempotencyKey: key() }, "r", s.deps))).toBe("conflict");
    const before = rec.calls.length;
    expect(ok(await editOffer(env(s), s.owner, { ...offer({ title: "Renamed" }), id: a }, "r", d))).toBe(true);
    expect(rec.calls.length).toBe(before + 1);
    await setOfferActive(env(s), s.owner, { id: a, active: false, idempotencyKey: key() }, "r", d);
    expect(ok(await deleteOffer(s.env, s.owner, { id: a, idempotencyKey: key() }, "r", s.deps))).toBe(true);
  });
});

describe("Redirects", () => {
  const mk = (s: ReturnType<typeof setup>, from: string, to: string, status = "301") =>
    createRedirect(env(s), s.op, { from, to, status, idempotencyKey: key() }, "r", { ...s.deps, ...recorder().deps });

  it("adds and removes a redirect and asks for a rebuild each time", async () => {
    const s = setup();
    const rec = recorder();
    const d = { ...s.deps, ...rec.deps };
    const r = await createRedirect(env(s), s.op, { from: "/blog/a/old/", to: "/blog/a/new/", status: "301", idempotencyKey: key() }, "r", d);
    expect(ok(r)).toBe(true);
    if (!r.ok) return;
    expect(count(s.core, "SELECT COUNT(*) n FROM redirects")).toBe(1);
    expect(ok(await deleteRedirect(env(s), s.op, { id: r.value.id, idempotencyKey: key() }, "r", d))).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM redirects")).toBe(0);
    expect(rec.calls.length).toBe(2);
  });

  it("refuses unsafe paths, wildcards, loops, wrong codes and a repeated 'from'", async () => {
    const s = setup();
    const bad: Array<[string, string, string?]> = [
      ["old", "/x/"],
      ["/old/", "new"],
      ["//evil.com", "/x/"],
      ["/old/", "//evil.com"],
      ["/old/", "https://evil.com/"],
      ["/old?x=1", "/x/"],
      ["/old#h", "/x/"],
      ["/old path/", "/x/"],
      ["/blog/*", "/x/"],
      ["/old/", "/x/:name"],
      ["/same/", "/same/"],
      ["/a/", "/b/", "307"],
    ];
    for (const [f, t, c] of bad) expect(code(await mk(s, f, t, c)), `${f} -> ${t}`).toBe("validation");
    expect(ok(await mk(s, "/a/", "/b/"))).toBe(true);
    expect(code(await mk(s, "/b/", "/a/"))).toBe("validation"); // loop
    expect(code(await mk(s, "/a/", "/c/"))).toBe("conflict"); // already redirected
    expect(count(s.core, "SELECT COUNT(*) n FROM redirects")).toBe(1);
  });

  it("stops at the 2000 limit", async () => {
    const s = setup();
    s.core.exec("PRAGMA foreign_keys=OFF");
    const ins = s.core.prepare("INSERT INTO redirects (id,from_path,to_path,status_code,created_by,created_at) VALUES (?,?,?,?,?,?)");
    for (let i = 0; i < 2000; i++) ins.run(`r${i}`, `/f${i}/`, `/t${i}/`, 301, "s-op", "t");
    expect(code(await mk(s, "/one-more/", "/x/"))).toBe("conflict");
  });
});

describe("Rebuild trigger", () => {
  it("does nothing without settings, and never throws when GitHub fails", async () => {
    const rec = recorder();
    expect(await triggerShowroomRebuild({}, rec.deps)).toBe(false);
    expect(await triggerShowroomRebuild({ GITHUB_REPO: "bad repo!", GITHUB_DISPATCH_TOKEN: "t" }, rec.deps)).toBe(false);
    expect(rec.calls.length).toBe(0);
    const alerts: string[] = [];
    const notify = async (_l: string, t: string) => void alerts.push(t);
    expect(await triggerShowroomRebuild({ GITHUB_REPO: "a/b", GITHUB_DISPATCH_TOKEN: "t" }, { ...recorder(403).deps, notify })).toBe(false);
    expect(alerts.length).toBe(1);
    const boom = { fetch: async () => { throw new Error("net"); }, notify };
    expect(await triggerShowroomRebuild({ GITHUB_REPO: "a/b", GITHUB_DISPATCH_TOKEN: "t" }, boom)).toBe(false);
    expect(alerts.length).toBe(2);
  });

  it("a failing rebuild never undoes a saved publish", async () => {
    const s = setup();
    const id = await draft(s);
    const r = await publishPost(env(s), s.op, { id, expectedVersion: 1, idempotencyKey: key() }, "r", { ...s.deps, ...recorder(500).deps });
    expect(ok(r)).toBe(true);
    expect(row(s, "SELECT status FROM blog_posts").status).toBe("published");
  });
});

describe("Site-content export", () => {
  it("holds only published posts, the one active offer and redirects, in the showroom's shape", async () => {
    const s = setup();
    const d = { ...s.deps, ...recorder().deps };
    const pub = await draft(s);
    await draft(s, { slug: "still-draft" });
    await publishPost(env(s), s.op, { id: pub, expectedVersion: 1, idempotencyKey: key() }, "r", d);
    const o = await createOffer(s.env, s.owner, { title: "T", details: "D", validTill: "2026-12-31", appliesToKind: "all", appliesToRef: "", idempotencyKey: key() }, "r", s.deps);
    if (!o.ok) throw new Error(o.message);
    await setOfferActive(env(s), s.owner, { id: o.value.id, active: true, idempotencyKey: key() }, "r", d);
    await createRedirect(env(s), s.op, { from: "/a/", to: "/b/", status: "302", idempotencyKey: key() }, "r", d);

    const j = await buildSiteContent(s.env.CORE_DB);
    expect(j.posts.length).toBe(1);
    expect(j.posts[0]?.slug).toBe("first-post");
    expect(j.posts[0]?.coverAlt).toBe("First post");
    expect(j.posts[0]?.publishedAt).toBe("2026-11-30T10:00:00Z");
    expect(j.offer?.title).toBe("T");
    expect(j.offer?.validTill).toBe("2026-12-31");
    expect(j.redirects).toEqual([{ from: "/a/", to: "/b/", status: 302 }]);
    // Nothing that looks like a customer, order, staff or audit field is in the feed.
    const text = JSON.stringify(j);
    for (const bad of ["phone", "customer", "order", "email", "staff", "audit"]) expect(text.toLowerCase().includes(bad)).toBe(false);
  });

  it("the body is cleaned again on the way out even if a bad row got into the table", async () => {
    const s = setup();
    s.core.exec(`INSERT INTO blog_posts (id,lang,topic,slug,title,body,status,published_at,created_by,created_at,updated_at)
      VALUES ('p1','en','t','s','T','<p>ok</p><script>alert(1)</script>','published','2026-11-01T00:00:00Z','s-op','t','t')`);
    const j = await buildSiteContent(s.env.CORE_DB);
    expect(j.posts[0]?.body.includes("<script")).toBe(false);
  });

  it("is empty but valid when there is no content", async () => {
    const s = setup();
    expect(await buildSiteContent(s.env.CORE_DB)).toEqual({
      posts: [],
      offer: null,
      redirects: [],
      prices: [],
    });
  });
});
