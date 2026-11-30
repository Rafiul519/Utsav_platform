/** Crawling is ALLOWED so search engines can read and obey noindex (Architecture 16.5). */
export function robotsResponse(origin: string): Response {
  return new Response(`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
