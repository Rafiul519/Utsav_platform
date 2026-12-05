// Demo pages link to /_t/<template>/<version>/template.css and .js. On the customer host (c) those come from R2;
// on www the demo needs its own copy, so the build copies each catalog template's files into dist/_t/.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { loadCatalog } from "../lib/catalog";

export function templateAssetsIntegration(): AstroIntegration {
  return {
    name: "utsav-template-assets",
    hooks: {
      "astro:build:done": ({ dir }) => {
        const root = process.env.REPO_ROOT
          ? resolve(process.env.REPO_ROOT)
          : resolve(process.cwd(), "..", "..");
        for (const t of loadCatalog().templates) {
          const target = join(fileURLToPath(dir), "_t", t.slug, t.manifest.version);
          mkdirSync(target, { recursive: true });
          for (const f of ["template.css", "template.js"])
            cpSync(join(root, "templates", t.slug, f), join(target, f));
          // Your own card pictures/GIFs (templates/<slug>/previews/) go to /previews/<slug>/.
          const own = join(root, "templates", t.slug, "previews");
          if (existsSync(own))
            cpSync(own, join(fileURLToPath(dir), "previews", t.slug), { recursive: true });
          const assets = join(root, "templates", t.slug, "assets");
          if (existsSync(assets)) cpSync(assets, join(target, "assets"), { recursive: true });
        }
      },
    },
  };
}
