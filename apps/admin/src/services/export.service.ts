import { sanitizeBlogHtml } from "@utsav/shared";

/**
 * The read-only feed the showroom build reads (Design 4.8 "Build export").
 * It holds ONLY public marketing content: published posts, the one active offer, redirects.
 * No customer, order, staff or audit data can reach it: the queries below name every column.
 * The shape is the SiteContent type in apps/showroom/src/lib/admin-export.ts.
 */
export interface SiteContentJson {
  posts: Array<{
    id: string;
    lang: string;
    topic: string;
    slug: string;
    title: string;
    excerpt: string;
    body: string;
    coverImage: string | null;
    coverAlt: string;
    seoTitle: string | null;
    seoDescription: string | null;
    authorName: string | null;
    publishedAt: string;
  }>;
  offer: {
    title: string;
    details: string;
    validTill: string;
    appliesToKind: string;
    appliesToRef: string | null;
  } | null;
  redirects: Array<{ from: string; to: string; status: number }>;
  /** Active price presets of each template. The showroom shows these instead of the starter prices in the repo. */
  prices: Array<{ templateSlug: string; label: string; days: number; price: number }>;
}

export async function buildSiteContent(db: D1Database): Promise<SiteContentJson> {
  const posts = (
    await db
      .prepare(
        `SELECT id, lang, topic, slug, title, excerpt, body, cover_image, seo_title, seo_description, author_name, published_at
         FROM blog_posts WHERE status = 'published' AND published_at IS NOT NULL
         ORDER BY published_at DESC, id LIMIT 1000`,
      )
      .all<{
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
        published_at: string;
      }>()
  ).results;
  const offer = await db
    .prepare(
      "SELECT title, details, valid_till, applies_to_kind, applies_to_ref FROM offers WHERE active = 1 LIMIT 1",
    )
    .first<{
      title: string;
      details: string;
      valid_till: string;
      applies_to_kind: string;
      applies_to_ref: string | null;
    }>();
  const redirects = (
    await db
      .prepare("SELECT from_path, to_path, status_code FROM redirects ORDER BY from_path LIMIT 2000")
      .all<{ from_path: string; to_path: string; status_code: number }>()
  ).results;
  const prices = (
    await db
      .prepare(
        `SELECT t.slug, pp.label, pp.duration_days, pp.price_amount_inr
         FROM price_presets pp JOIN templates t ON t.id = pp.template_id
         WHERE pp.status = 'active' AND t.status = 'active'
         ORDER BY t.slug, pp.sort_order, pp.duration_days LIMIT 500`,
      )
      .all<{ slug: string; label: string; duration_days: number; price_amount_inr: number }>()
  ).results;
  return {
    posts: posts.map((p) => ({
      id: p.id,
      lang: p.lang,
      topic: p.topic,
      slug: p.slug,
      title: p.title,
      excerpt: p.excerpt,
      // Cleaned on save, cleaned again on the way out, and cleaned a third time at build.
      body: sanitizeBlogHtml(p.body),
      coverImage: p.cover_image,
      // The table has no separate alt text yet: the title is the honest fallback.
      coverAlt: p.title,
      seoTitle: p.seo_title,
      seoDescription: p.seo_description,
      authorName: p.author_name,
      publishedAt: p.published_at,
    })),
    offer: offer
      ? {
          title: offer.title,
          details: offer.details,
          validTill: offer.valid_till,
          appliesToKind: offer.applies_to_kind,
          appliesToRef: offer.applies_to_ref,
        }
      : null,
    redirects: redirects.map((r) => ({ from: r.from_path, to: r.to_path, status: r.status_code })),
    prices: prices.map((p) => ({
      templateSlug: p.slug,
      label: p.label,
      days: p.duration_days,
      price: p.price_amount_inr,
    })),
  };
}
