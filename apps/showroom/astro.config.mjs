import { defineConfig } from "astro/config";
import { loadSiteContent } from "./src/lib/admin-export.ts";
import { redirectsIntegration } from "./src/integrations/redirects.ts";
import { templateAssetsIntegration } from "./src/integrations/template-assets.ts";

// Admin price presets reach the pages through this variable (read by src/lib/catalog.ts).
// One fetch per build: loadSiteContent caches, so the offer/blog/redirects code does not fetch again.
process.env.UTSAV_ADMIN_PRICES = JSON.stringify((await loadSiteContent()).prices);

// Static HTML only, no React (UI/UX spec section 1). Hindi routing is Phase 7, behind ENABLE_HI_SHOWROOM.
export default defineConfig({
  output: "static",
  site: process.env.PUBLIC_SITE_ORIGIN ?? "https://www.example.com",
  trailingSlash: "always",
  build: {
    format: "directory",
    // The CSP forbids inline styles, so every stylesheet is an external file.
    inlineStylesheets: "never",
  },
  // The CSP forbids inline scripts too. Without this, Vite/Astro paste any script smaller than 4 KB straight into
  // the page (an inline script), the browser blocks it, and the form falls back to a plain post with raw JSON errors.
  vite: { build: { assetsInlineLimit: 0 } },
  integrations: [redirectsIntegration(), templateAssetsIntegration()],
});
