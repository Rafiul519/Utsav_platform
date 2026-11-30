import { defineConfig } from "astro/config";
import { redirectsIntegration } from "./src/integrations/redirects.ts";
import { templateAssetsIntegration } from "./src/integrations/template-assets.ts";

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
  integrations: [redirectsIntegration(), templateAssetsIntegration()],
});
