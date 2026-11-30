// JSON-LD builders (UI/UX spec section 6). Price schema only for a VERIFIED guide price from pricing.json (ADR-A8, DB-08).
import { abs, SITE } from "./site";

export type JsonLd = Record<string, unknown>;

export const organization = (): JsonLd => ({
  "@context": "https://schema.org",
  "@type": "Organization",
  name: SITE.name,
  url: SITE.origin,
});

export const website = (): JsonLd => ({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: SITE.name,
  url: SITE.origin,
});

export const breadcrumbs = (items: Array<{ name: string; path: string }>): JsonLd => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map((it, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: it.name,
    item: abs(it.path),
  })),
});

export const faqPage = (qa: Array<{ q: string; a: string }>): JsonLd => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: qa.map((x) => ({
    "@type": "Question",
    name: x.q,
    acceptedAnswer: { "@type": "Answer", text: x.a },
  })),
});

export const article = (a: {
  title: string;
  path: string;
  published: string;
  author?: string | null;
  image?: string | null;
}): JsonLd => ({
  "@context": "https://schema.org",
  "@type": "Article",
  headline: a.title,
  datePublished: a.published,
  mainEntityOfPage: abs(a.path),
  ...(a.author ? { author: { "@type": "Person", name: a.author } } : {}),
  ...(a.image ? { image: abs(a.image) } : {}),
});

/** Returns null when there is no verified guide price, so the schema is left out entirely. */
export function productWithOffer(t: {
  name: string;
  path: string;
  prices: number[];
}): JsonLd | null {
  if (t.prices.length === 0) return null;
  const low = Math.min(...t.prices);
  const high = Math.max(...t.prices);
  const offers: JsonLd =
    low === high
      ? { "@type": "Offer", price: low, priceCurrency: "INR" }
      : {
          "@type": "AggregateOffer",
          lowPrice: low,
          highPrice: high,
          priceCurrency: "INR",
          offerCount: t.prices.length,
        };
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: t.name,
    url: abs(t.path),
    offers,
  };
}

/** Safe to place inside <script type="application/ld+json">: "<" can never close the tag. */
export const ldString = (j: JsonLd) => JSON.stringify(j).replace(/</g, "\\u003c");
