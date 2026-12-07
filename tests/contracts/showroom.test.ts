import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
process.env.REPO_ROOT = ROOT;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((e) => {
    const p = join(dir, e);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe("showroom catalog (build-time data)", () => {
  it("hides ref-test by default, so it is never shown publicly", async () => {
    const { loadCatalog } = await import("../../apps/showroom/src/lib/catalog");
    const c = loadCatalog();
    expect(c.templates.map((t) => t.slug)).not.toContain("ref-test");
    expect(c.categories.map((x) => x.slug)).toEqual(expect.arrayContaining(["birthday", "anniversary", "baby"])); // new occasions may be added later
  });
  it("treats bracketed placeholder prices as NOT verified", async () => {
    const { verifiedOptions } = await import("../../apps/showroom/src/lib/catalog");
    expect(verifiedOptions([{ label: "[PRESET NAME]", days: 30, price: 0 }])).toEqual([]);
    expect(verifiedOptions([{ label: "[X]", days: 30, price: 499 }])).toEqual([]);
    expect(
      verifiedOptions([
        { label: "Standard", days: 30, price: 499 },
        { label: "Free", days: 7, price: 0 },
      ]).length,
    ).toBe(1);
  });
});

describe("SEO structured data", () => {
  it("leaves price schema out when there is no verified guide price", async () => {
    const { productWithOffer } = await import("../../apps/showroom/src/lib/seo");
    expect(productWithOffer({ name: "x", path: "/x/", prices: [] })).toBeNull();
  });
  it("uses one Offer for one price and AggregateOffer with lowPrice for several", async () => {
    const { productWithOffer } = await import("../../apps/showroom/src/lib/seo");
    const one = productWithOffer({ name: "x", path: "/x/", prices: [499] }) as {
      offers: Record<string, unknown>;
    };
    expect(one.offers["@type"]).toBe("Offer");
    const many = productWithOffer({ name: "x", path: "/x/", prices: [999, 499] }) as {
      offers: Record<string, unknown>;
    };
    expect(many.offers["@type"]).toBe("AggregateOffer");
    expect(many.offers.lowPrice).toBe(499);
  });
  it("JSON-LD can never close its own script tag", async () => {
    const { ldString, faqPage } = await import("../../apps/showroom/src/lib/seo");
    expect(ldString(faqPage([{ q: "</script><script>alert(1)", a: "x" }]))).not.toContain(
      "</script>",
    );
  });
  it("an offer past its date is not built into the page", async () => {
    const { activeOffer } = await import("../../apps/showroom/src/lib/admin-export");
    const o = {
      title: "t",
      details: "d",
      validTill: "2026-11-01",
      appliesToKind: "all" as const,
      appliesToRef: null,
    };
    expect(activeOffer(o, new Date("2026-11-30T00:00:00Z"))).toBeNull();
    expect(
      activeOffer({ ...o, validTill: "2026-12-31" }, new Date("2026-11-30T00:00:00Z")),
    ).not.toBeNull();
  });
});

describe("showroom source rules", () => {
  const files = walk(join(ROOT, "apps", "showroom", "src")).filter((f) => /\.(astro|ts)$/.test(f));
  it("has no inline style attributes (the CSP forbids them)", () => {
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/\sstyle\s*=\s*["{]/);
  });
  it("never hardcodes a category name in components (links come from data)", () => {
    for (const f of files.filter((x) => x.includes("/components/") || x.includes("404"))) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/>\s*(Wedding|Birthday|Anniversary)\s*</);
    }
  });
  it("no React and no third-party trackers", () => {
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      expect(s, f).not.toMatch(/from\s+["']react/);
      expect(s, f).not.toMatch(/google-analytics|googletagmanager|facebook\.net/);
    }
  });
});
