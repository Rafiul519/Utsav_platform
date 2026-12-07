// Build-time reader of categories/ and templates/ (File Structure section 3). No runtime, no secrets.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  type CategoryFile,
  manifestSchema,
  type PriceOption,
  type TemplateManifest,
  type TemplatePricing,
} from "@utsav/shared";

const ROOT = process.env.REPO_ROOT
  ? resolve(process.env.REPO_ROOT)
  : resolve(process.cwd(), "..", "..");
/** Development only: show the ref-test template. NEVER set in production. */
const INCLUDE_REF_TEST = process.env.INCLUDE_REF_TEST === "1";

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, "utf8")) as T;
const dirs = (p: string) =>
  existsSync(p) ? readdirSync(p).filter((d) => statSync(join(p, d)).isDirectory()) : [];

export interface Category extends CategoryFile {}
export interface CatalogTemplate {
  slug: string;
  manifest: TemplateManifest;
  pricing: TemplatePricing;
  category: string;
  fixtures: { en: Record<string, unknown>; hi: Record<string, unknown> };
  tone: string;
  /** Pictures for the card slideshow, in order (max 4). Your own files in templates/<slug>/previews/ win; else the made ones. */
  previews: string[];
  /** Wide 16:9 picture for the homepage slideshow, or null if none was added yet. File: apps/showroom/public/screens/<slug>.jpg (or .jpeg/.png/.webp). */
  screen: string | null;
  /** Name shown on the fallback mini phone, taken from the demo data (fixtures/en.json title). */
  demoName: string;
  /** Lowest GUIDE price that is real (not a bracketed placeholder, above 0). null = none verified yet. */
  startingPrice: number | null;
}

const TONES = ["rose", "wine", "blush", "petal", "saffron", "ivory"];

export function verifiedOptions(options: PriceOption[]): PriceOption[] {
  return options.filter(
    (o) => !o.label.trim().startsWith("[") && Number.isInteger(o.price) && o.price > 0,
  );
}

const IMG = /\.(jpe?g|png|webp|gif)$/i;
/** Own pictures/GIFs in templates/<slug>/previews/ win over the made ones in apps/showroom/public/previews/<slug>/. */
function previewUrls(slug: string): string[] {
  for (const dir of [
    join(ROOT, "templates", slug, "previews"),
    join(ROOT, "apps", "showroom", "public", "previews", slug),
  ]) {
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => IMG.test(f)).sort() : [];
    if (files.length) return files.slice(0, 4).map((f) => `/previews/${slug}/${f}`);
  }
  return [];
}

/** Homepage slideshow picture (16:9). Separate from the phone previews on purpose: it is a wide "screen" shot, not a phone shot. */
function screenUrl(slug: string): string | null {
  for (const ext of ["jpg", "jpeg", "png", "webp"]) {
    if (existsSync(join(ROOT, "apps", "showroom", "public", "screens", `${slug}.${ext}`)))
      return `/screens/${slug}.${ext}`;
  }
  return null;
}

/** Prices typed in the Admin panel (Pricing page). They replace the starter prices of pricing.json for that template. */
function adminPrices(): Map<string, PriceOption[]> {
  const out = new Map<string, PriceOption[]>();
  try {
    const rows = JSON.parse(process.env.UTSAV_ADMIN_PRICES ?? "[]") as Array<{
      templateSlug: string;
      label: string;
      days: number;
      price: number;
    }>;
    for (const r of rows) {
      const list = out.get(r.templateSlug) ?? [];
      list.push({ label: r.label, days: r.days, price: r.price });
      out.set(r.templateSlug, list);
    }
  } catch {
    // bad value: ignore, pricing.json is used
  }
  return out;
}

let cache: { categories: Category[]; templates: CatalogTemplate[] } | null = null;

export function loadCatalog() {
  if (cache) return cache;

  const categories: Category[] = dirs(join(ROOT, "categories"))
    .map((d) => ({ ...readJson<Category>(join(ROOT, "categories", d, "category.json")) }))
    .filter((c) => c.status === "active")
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const slugs = new Set(categories.map((c) => c.slug));

  const templates: CatalogTemplate[] = [];
  const admin = adminPrices();
  for (const d of dirs(join(ROOT, "templates"))) {
    if (d === "ref-test" && !INCLUDE_REF_TEST) continue; // never shown publicly
    const dir = join(ROOT, "templates", d);
    const parsed = manifestSchema.safeParse(readJson(join(dir, "manifest.json")));
    if (!parsed.success)
      throw new Error(
        `Template ${d}: manifest.json is invalid: ${JSON.stringify(parsed.error.issues)}`,
      );
    const manifest = parsed.data as TemplateManifest;
    // R-70: the build refuses a template whose category does not exist.
    if (!slugs.has(manifest.category))
      throw new Error(
        `Template ${d} names category "${manifest.category}" which does not exist or is hidden.`,
      );
    const filePricing = readJson<TemplatePricing>(join(dir, "pricing.json"));
    const fromAdmin = verifiedOptions(admin.get(d) ?? []);
    const pricing: TemplatePricing = fromAdmin.length
      ? { ...filePricing, options: fromAdmin }
      : filePricing;
    const prices = verifiedOptions(pricing.options).map((o) => o.price);
    const fixturesEn = readJson<Record<string, unknown>>(join(dir, "fixtures", "en.json"));
    templates.push({
      slug: manifest.slug,
      manifest,
      pricing,
      category: manifest.category,
      fixtures: {
        en: fixturesEn,
        hi: readJson(join(dir, "fixtures", "hi.json")),
      },
      tone: TONES[templates.length % TONES.length] ?? "rose",
      previews: previewUrls(manifest.slug),
      screen: screenUrl(manifest.slug),
      demoName: String((fixturesEn as Record<string, unknown>).title ?? manifest.name.en),
      startingPrice: prices.length ? Math.min(...prices) : null,
    });
  }
  cache = { categories, templates };
  return cache;
}

export const templatesIn = (category: string) =>
  loadCatalog().templates.filter((t) => t.category === category);
export const categoryName = (slug: string) =>
  loadCatalog().categories.find((c) => c.slug === slug)?.name.en ?? slug;
