// At build, reads published posts, the active offer and redirects from the Admin Worker (Design 4.8 "Build export").
// GET <ADMIN_EXPORT_URL> with Authorization: Bearer <BUILD_TOKEN>. Read-only. No customer data.
export interface ExportPost {
  id: string;
  lang: "en" | "hi";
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
}
export interface ExportOffer {
  title: string;
  details: string;
  validTill: string;
  appliesToKind: "all" | "category" | "template";
  appliesToRef: string | null;
}
export interface ExportRedirect {
  from: string;
  to: string;
  status: 301 | 302;
}
export interface ExportPrice {
  templateSlug: string;
  label: string;
  days: number;
  price: number;
}
export interface SiteContent {
  posts: ExportPost[];
  offer: ExportOffer | null;
  redirects: ExportRedirect[];
  prices: ExportPrice[];
}

const EMPTY: SiteContent = { posts: [], offer: null, redirects: [], prices: [] };
let cache: SiteContent | null = null;

export async function loadSiteContent(): Promise<SiteContent> {
  if (cache) return cache;
  const url = process.env.ADMIN_EXPORT_URL;
  const token = process.env.BUILD_TOKEN;
  if (!url || !token) {
    // A production build MUST have the export, otherwise it would publish a site with no blog, offer or redirects.
    if (process.env.PRODUCTION_BUILD === "1")
      throw new Error("ADMIN_EXPORT_URL and BUILD_TOKEN are required for a production build.");
    console.warn(
      "[showroom] ADMIN_EXPORT_URL / BUILD_TOKEN are not set: building WITHOUT the offer banner, blog posts, redirects and Admin prices.",
    );
    return (cache = EMPTY);
  }
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Site-content export failed with status ${res.status}`);
  const ct = res.headers.get("content-type") ?? "";
  if (!ct.includes("json"))
    throw new Error(
      `Site-content export did not return JSON (got "${ct || "nothing"}"). Usually Cloudflare Access is showing its login page: add a Bypass policy for /export/site-content, and check ADMIN_EXPORT_URL ends with /export/site-content.`,
    );
  const j = (await res.json()) as Partial<SiteContent>;
  return (cache = {
    posts: j.posts ?? [],
    offer: j.offer ?? null,
    redirects: j.redirects ?? [],
    prices: j.prices ?? [],
  });
}

/** An offer for "all" shows everywhere; one for a category or one template shows on that part of the site (and the home page). */
export function offerAppliesTo(offer: ExportOffer | null, path: string): boolean {
  if (!offer) return false;
  if (offer.appliesToKind === "all" || !offer.appliesToRef) return true;
  if (path === "/") return true;
  return path.startsWith("/templates/") && path.split("/").includes(offer.appliesToRef);
}

/** An offer whose date has passed is not built into the page at all. The page also hides it by script after the date. */
export function activeOffer(offer: ExportOffer | null, now = new Date()): ExportOffer | null {
  if (!offer) return null;
  return Date.parse(`${offer.validTill}T23:59:59+05:30`) > now.getTime() ? offer : null;
}
