import { describe, expect, it } from "vitest";
import { BUILD_TOKEN, get, makeApp, post, rawGet, WHO } from "../helpers/admin-http";

const n = (a: ReturnType<typeof makeApp>, sql: string) =>
  (a.core.prepare(sql).get() as { n: number }).n;
const loc = (r: Response) => r.headers.get("Location") ?? "";

function withData() {
  const a = makeApp();
  a.core.exec(`INSERT INTO blog_posts (id,lang,topic,slug,title,body,status,published_at,created_by,created_at,updated_at)
      VALUES ('p-pub','en','birthday','live-post','Live post','<p>x <a href="/templates/a/">t</a></p>','published','2026-11-01T00:00:00Z','s-op','t','t'),
             ('p-dr','en','birthday','draft-post','Draft <b>post</b>','<p>draft</p>','draft',NULL,'s-op','t','t');
    INSERT INTO offers (id,title,details,valid_till,applies_to_kind,active,updated_by,updated_at)
      VALUES ('of1','Big sale','Details','2026-12-31','all',1,'s-ow','t');
    INSERT INTO redirects (id,from_path,to_path,status_code,created_by,created_at) VALUES ('rd1','/old/','/new/',301,'s-op','t');`);
  return a;
}

describe("Export route: the showroom build feed", () => {
  it("needs the build token; every wrong try looks the same (401)", async () => {
    const a = withData();
    const bad: Array<Record<string, string>> = [
      {},
      { Authorization: "Bearer wrong" },
      { Authorization: BUILD_TOKEN },
      { Authorization: `Basic ${BUILD_TOKEN}` },
      { Authorization: `Bearer ${BUILD_TOKEN}x` },
      { Authorization: `Bearer ${BUILD_TOKEN.slice(1)}` },
    ];
    const texts = new Set<string>();
    for (const h of bad) {
      const r = await rawGet(a, "/export/site-content", h);
      expect(r.res.status, JSON.stringify(h)).toBe(401);
      texts.add(r.text);
    }
    expect(texts.size).toBe(1);
  });

  it("is closed when no token is configured, or a short one, even if the caller sends the same", async () => {
    for (const t of [undefined, "", "short"]) {
      const a = withData();
      (a.env as unknown as { BUILD_TOKEN?: string }).BUILD_TOKEN = t;
      const r = await rawGet(a, "/export/site-content", { Authorization: `Bearer ${t ?? ""}` });
      expect(r.res.status).toBe(401);
    }
  });

  it("with the token it returns the public content as JSON, never cached", async () => {
    const a = withData();
    const r = await rawGet(a, "/export/site-content", { Authorization: `Bearer ${BUILD_TOKEN}` });
    expect(r.res.status).toBe(200);
    expect(r.res.headers.get("Content-Type") ?? "").toContain("application/json");
    expect(r.res.headers.get("Cache-Control")).toBe("no-store");
    const j = JSON.parse(r.text) as {
      posts: Array<{ slug: string }>;
      offer: { title: string } | null;
      redirects: Array<{ from: string }>;
    };
    expect(j.posts.length).toBe(1);
    expect(j.posts[0]?.slug).toBe("live-post");
    expect(j.offer?.title).toBe("Big sale");
    expect(j.redirects[0]?.from).toBe("/old/");
  });

  it("a staff sign-in alone does not open it, and POST is not allowed", async () => {
    const a = withData();
    expect((await get(a, "/export/site-content", WHO.owner)).res.status).toBe(401);
    expect((await post(a, "/export/site-content", WHO.owner)).status).toBeGreaterThanOrEqual(400);
  });

  it("every other page still needs a staff sign-in", async () => {
    const a = withData();
    for (const p of ["/blog", "/offers", "/redirects", "/customers", "/audit"])
      expect((await rawGet(a, p, { Authorization: `Bearer ${BUILD_TOKEN}` })).res.status, p).toBe(
        401,
      );
  });
});

describe("Blog, offers, redirects: who may open and change what", () => {
  it("every role may look; only operators and owners may change a post or redirect; only owners an offer", async () => {
    const a = withData();
    for (const p of ["/blog", "/blog/p-pub", "/offers", "/redirects"])
      for (const r of ["viewer", "operator", "owner"] as const)
        expect((await get(a, p, WHO[r])).res.status, `${r} ${p}`).toBe(200);
    expect((await get(a, "/blog/new", WHO.viewer)).res.status).toBe(403);
    expect((await get(a, "/blog/new", WHO.operator)).res.status).toBe(200);

    for (const p of [
      "/blog/new",
      "/blog/rebuild",
      "/blog/p-dr/save",
      "/blog/p-dr/publish",
      "/blog/p-pub/unpublish",
      "/blog/p-dr/delete",
      "/redirects/new",
      "/redirects/rd1/delete",
      "/offers/new",
      "/offers/of1/edit",
      "/offers/of1/active",
      "/offers/of1/delete",
    ])
      expect((await post(a, p, WHO.viewer)).status, `viewer ${p}`).toBe(403);
    for (const p of ["/offers/new", "/offers/of1/edit", "/offers/of1/active", "/offers/of1/delete"])
      expect((await post(a, p, WHO.operator)).status, `operator ${p}`).toBe(403);
    expect(n(a, "SELECT COUNT(*) n FROM audit_log")).toBe(0);
  });

  it("operator writes a post through the page, then publishes it", async () => {
    const a = withData();
    const f = {
      lang: "en",
      topic: "baby",
      slug: "new-one",
      title: "New one",
      excerpt: "e",
      body: '<p><a href="/templates/baby/">see</a></p>',
      cover: "",
      seo_title: "",
      seo_description: "",
      author: "",
    };
    const r = await post(a, "/blog/new", WHO.operator, f);
    expect(r.status).toBe(303);
    const id = loc(r).split("/blog/")[1]?.split("?")[0] ?? "";
    expect(n(a, `SELECT COUNT(*) n FROM blog_posts WHERE id='${id}' AND status='draft'`)).toBe(1);
    const pub = await post(a, `/blog/${id}/publish`, WHO.operator, { version: "1" });
    expect(loc(pub).includes("m=saved")).toBe(true);
    expect(n(a, `SELECT COUNT(*) n FROM blog_posts WHERE id='${id}' AND status='published'`)).toBe(1);
    const feed = JSON.parse(
      (await rawGet(a, "/export/site-content", { Authorization: `Bearer ${BUILD_TOKEN}` })).text,
    ) as { posts: Array<{ slug: string }> };
    expect(feed.posts.map((p) => p.slug).includes("new-one")).toBe(true);
  });

  it("publish without a template link comes back as an error message", async () => {
    const a = withData();
    const r = await post(a, "/blog/p-dr/publish", WHO.operator, { version: "1" });
    expect(loc(r).includes("m=err")).toBe(true);
    expect(n(a, "SELECT COUNT(*) n FROM blog_posts WHERE id='p-dr' AND status='draft'")).toBe(1);
  });

  it("owner switches the offer on and off; the feed follows", async () => {
    const a = withData();
    const feed = async () =>
      (
        JSON.parse(
          (await rawGet(a, "/export/site-content", { Authorization: `Bearer ${BUILD_TOKEN}` })).text,
        ) as { offer: unknown }
      ).offer;
    expect(await feed()).not.toBeNull();
    await post(a, "/offers/of1/active", WHO.owner, { active: "0" });
    expect(await feed()).toBeNull();
    await post(a, "/offers/of1/active", WHO.owner, { active: "1" });
    expect(await feed()).not.toBeNull();
  });

  it("post text is escaped in the pages", async () => {
    const a = withData();
    const t = (await get(a, "/blog", WHO.owner)).text;
    expect(t.includes("<b>post</b>")).toBe(false);
    expect(t.includes("&lt;b&gt;post&lt;/b&gt;")).toBe(true);
  });

  it("a redirect through the page is saved, an unsafe one is refused", async () => {
    const a = withData();
    const ok = await post(a, "/redirects/new", WHO.operator, { from: "/x/", to: "/y/", status: "301" });
    expect(loc(ok).includes("m=saved")).toBe(true);
    const bad = await post(a, "/redirects/new", WHO.operator, { from: "/z/", to: "//evil.com", status: "301" });
    expect(loc(bad).includes("m=err")).toBe(true);
    expect(n(a, "SELECT COUNT(*) n FROM redirects")).toBe(2);
  });

  it("the rebuild button says plainly when the GitHub settings are missing", async () => {
    const a = withData();
    const r = await post(a, "/blog/rebuild", WHO.operator);
    expect(loc(r).includes("m=err")).toBe(true);
  });
});
