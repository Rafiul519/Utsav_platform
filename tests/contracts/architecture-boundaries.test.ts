import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Fails the build when a Worker breaks the boundaries in Architecture 5 and Design section 3.

const ROOT = join(import.meta.dirname, "..", "..");

function walk(dir: string): string[] {
  const out: string[] = [];
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e === "node_modules" || e === ".wrangler" || e === "dist") continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx|astro|mjs)$/.test(e) && !/\.test\.ts$/.test(e)) out.push(p);
  }
  return out;
}

const read = (p: string) => readFileSync(p, "utf8");

describe("architecture boundaries", () => {
  it("Intake and Delivery never import Admin code", () => {
    for (const app of ["intake", "delivery"]) {
      for (const f of walk(join(ROOT, "apps", app))) {
        expect(read(f), f).not.toMatch(/from\s+["'][^"']*(apps\/admin|@utsav\/admin|\.\.\/admin)/);
      }
    }
  });

  it("Delivery never writes, deletes or lists R2 (it may only call get)", () => {
    for (const f of walk(join(ROOT, "apps", "delivery"))) {
      expect(read(f), f).not.toMatch(/PUBLISHED\s*\.\s*(put|delete|list|createMultipartUpload)\b/);
    }
  });

  it("Only Admin and Delivery know the storage keys (Intake and Showroom never see TIGRIS_*)", () => {
    for (const app of ["intake", "showroom"]) {
      for (const f of walk(join(ROOT, "apps", app))) expect(read(f), f).not.toMatch(/TIGRIS_/);
    }
  });

  it("Delivery's storage helper only ever hands out get", () => {
    const src = read(join(ROOT, "apps", "delivery", "src", "lib", "storage.ts"));
    expect(src).not.toMatch(/\.(put|delete|list)\s*\(/);
  });

  it("Delivery has no database binding, Intake has no bucket and no core_db", () => {
    for (const f of walk(join(ROOT, "apps", "delivery"))) {
      expect(read(f), f).not.toMatch(/\b(CORE_DB|INTAKE_DB|D1Database)\b/);
    }
    for (const f of walk(join(ROOT, "apps", "intake"))) {
      expect(read(f), f).not.toMatch(/\b(CORE_DB|R2Bucket|PRIVATE|PUBLISHED)\b/);
    }
  });

  it("Showroom and shared code have no database or bucket bindings and no secrets", () => {
    for (const dir of [
      join(ROOT, "apps", "showroom", "src"),
      join(ROOT, "packages", "shared", "src"),
    ]) {
      for (const f of walk(dir)) {
        expect(read(f), f).not.toMatch(/\b(D1Database|R2Bucket|CORE_DB|INTAKE_DB)\b/);
      }
    }
  });

  it("no innerHTML, eval or string-built SQL in app code (lint rule, double-checked here)", () => {
    for (const app of ["intake", "delivery", "showroom"]) {
      for (const f of walk(join(ROOT, "apps", app))) {
        const src = read(f);
        expect(src, f).not.toMatch(/\.innerHTML\s*=/);
        expect(src, f).not.toMatch(/\beval\s*\(/);
        expect(src, f).not.toMatch(/\.prepare\(\s*`[^`]*\$\{/); // template-literal SQL
        expect(src, f).not.toMatch(/\.prepare\(\s*["'][^"']*["']\s*\+/); // concatenated SQL
      }
    }
  });
});
