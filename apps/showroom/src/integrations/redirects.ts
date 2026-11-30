// Writes dist/_redirects from the Admin export (replaces the old pages/_redirects.ts idea).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { loadSiteContent } from "../lib/admin-export";

const MAX_STATIC_REDIRECTS = 2000; // Cloudflare static redirect limit; verify against current docs.

export function redirectsIntegration(): AstroIntegration {
  return {
    name: "utsav-redirects",
    hooks: {
      "astro:build:done": async ({ dir }) => {
        const { redirects } = await loadSiteContent();
        if (redirects.length > MAX_STATIC_REDIRECTS) {
          throw new Error(
            `Too many redirects (${redirects.length}); Cloudflare allows ${MAX_STATIC_REDIRECTS}. Remove old ones in the admin.`,
          );
        }
        for (const r of redirects) {
          if (
            !r.from.startsWith("/") ||
            !r.to.startsWith("/") ||
            r.to.startsWith("//") ||
            /[\s?#]/.test(r.from)
          ) {
            throw new Error(`Unsafe redirect refused: ${r.from} -> ${r.to}`);
          }
        }
        const lines = redirects.map((r) => `${r.from} ${r.to} ${r.status}`).join("\n");
        writeFileSync(join(fileURLToPath(dir), "_redirects"), lines ? `${lines}\n` : "");
      },
    },
  };
}
