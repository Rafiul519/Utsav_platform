import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { manifestSchema, manifestToZod, type TemplateManifest } from "@utsav/shared";
import { describe, expect, it } from "vitest";

// The shared contract test (ADR-A7). It runs on EVERY folder inside templates/,
// so a new template needs no new test code.

const ROOT = join(import.meta.dirname, "..", "..");
const TEMPLATES = join(ROOT, "templates");
const CATEGORIES = join(ROOT, "categories");

const slugs = readdirSync(TEMPLATES).filter((d) => statSync(join(TEMPLATES, d)).isDirectory());
const categories = readdirSync(CATEGORIES).filter((d) =>
  existsSync(join(CATEGORIES, d, "category.json")),
);

const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"));

describe.each(slugs)("template contract: %s", (slug) => {
  const dir = join(TEMPLATES, slug);

  it("1. manifest is valid, field keys are unique, features are known", () => {
    const r = manifestSchema.safeParse(readJson(join(dir, "manifest.json")));
    expect(r.success, JSON.stringify(r.success ? "" : r.error.issues)).toBe(true);
  });

  it("2. pricing.json is valid and lists at least one option", () => {
    const p = readJson(join(dir, "pricing.json"));
    expect(Array.isArray(p.options)).toBe(true);
    expect(p.options.length).toBeGreaterThanOrEqual(1);
    for (const o of p.options) {
      expect(typeof o.label).toBe("string");
      expect(Number.isInteger(o.days) && o.days >= 1).toBe(true);
      expect(Number.isInteger(o.price) && o.price >= 0).toBe(true);
    }
    expect(Array.isArray(p.addons)).toBe(true);
  });

  it("3. the category slug exists in categories/", () => {
    const m = readJson(join(dir, "manifest.json"));
    expect(categories).toContain(m.category);
  });

  it("4. fixtures validate, render in English and Hindi, and render twice identically", async () => {
    const manifest = readJson(join(dir, "manifest.json")) as TemplateManifest;
    const validator = manifestToZod(manifest);
    const { render } = await import(join(dir, "render.ts"));
    for (const lang of ["en", "hi"] as const) {
      const data = readJson(join(dir, "fixtures", `${lang}.json`));
      expect(validator.safeParse(data).success).toBe(true);
      const media = {
        "11111111-1111-4111-8111-111111111111": {
          displayPath: "m/11111111-display.webp",
          thumbPath: "m/11111111-thumb.webp",
          alt: 'A "photo" <of> us',
          width: 1200,
          height: 800,
        },
      };
      const input = {
        data,
        media,
        lang,
        ctx: { siteId: "x", buildTime: "2026-01-01T00:00:00Z", templateVersion: manifest.version },
      };
      const a = render(input);
      const b = render(input);
      expect(a).toEqual(b);
      expect(a["index.html"]).toContain(`<html lang="${lang}">`);
    }
  });

  it("5. hostile text comes out escaped", async () => {
    const manifest = readJson(join(dir, "manifest.json")) as TemplateManifest;
    const { render } = await import(join(dir, "render.ts"));
    const data = {
      ...readJson(join(dir, "fixtures", "en.json")),
      title: `<script>alert(1)</script>"'`,
    };
    const out = render({
      data,
      media: {},
      lang: "en",
      ctx: { siteId: "x", buildTime: "t", templateVersion: manifest.version },
    });
    expect(out["index.html"]).not.toContain("<script>alert(1)");
    expect(out["index.html"]).toContain("&lt;script&gt;");
  });

  it("6. output follows the customer-site rules: no external addresses, no inline scripts or styles", async () => {
    const manifest = readJson(join(dir, "manifest.json")) as TemplateManifest;
    const { render } = await import(join(dir, "render.ts"));
    const out = render({
      data: readJson(join(dir, "fixtures", "en.json")),
      media: {},
      lang: "en",
      ctx: { siteId: "x", buildTime: "t", templateVersion: manifest.version },
    });
    const html: string = out["index.html"];
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i); // only external script files
    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(Buffer.byteLength(html)).toBeLessThanOrEqual(60 * 1024); // HTML budget (Architecture 9.3)
    const css = statSync(join(dir, "template.css")).size + statSync(join(dir, "template.js")).size;
    expect(css).toBeLessThanOrEqual(100 * 1024);
  });

  it("7. the template does not read files outside its own folder or the shared package (R-74)", () => {
    for (const f of ["render.ts", "template.js"]) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src).not.toMatch(/from\s+["']\.\.\//); // no ../ imports
      expect(src).not.toMatch(/templates\/(?!ref-test)/);
      for (const m of src.matchAll(/from\s+["']([^"']+)["']/g)) {
        expect(m[1] === "@utsav/shared" || (m[1] ?? "").startsWith("./")).toBe(true);
      }
      expect(src).not.toMatch(/\b(fetch|XMLHttpRequest|node:fs|readFile)\b/);
    }
  });
});
