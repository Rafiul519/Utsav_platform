// Build-time sitemap: lists ONLY the "Index = Yes" pages (UI/UX spec section 3 and 6).
// Thank you, 404, enquiry, demos, more and every customer page are left out.
import type { APIRoute } from "astro";
import { loadSiteContent } from "../lib/admin-export";
import { loadCatalog } from "../lib/catalog";
import { abs, SITE } from "../lib/site";

export const GET: APIRoute = async () => {
  const { categories, templates } = loadCatalog();
  const { posts } = await loadSiteContent();
  const paths = [
    "/",
    "/templates/",
    "/blog/",
    "/how-it-works/",
    "/pricing/",
    "/faq/",
    "/about/",
    "/contact/",
    "/privacy/",
    "/terms/",
    ...categories.map((c) => `/templates/${c.slug}/`),
    ...templates.map((t) => `/templates/${t.category}/${t.slug}/`),
    ...posts.filter((p) => p.lang === "en").map((p) => `/blog/${p.topic}/${p.slug}/`),
  ];
  // Hindi URLs appear only once the Phase 7 flag is on.
  void SITE.enableHi;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `<url><loc>${abs(p)}</loc></url>`).join("\n")}\n</urlset>\n`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
};
