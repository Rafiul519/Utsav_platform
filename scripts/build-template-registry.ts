import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { buildRegistrySource, readEntries } from "./lib/registry-build";
import { DELIVERY_ASSET_HEADERS, deliveryAssetFiles } from "./lib/template-assets";

/**
 * npm run registry          writes apps/admin/src/lib/registry.generated.ts
 *                           and apps/delivery/public/ (each template's css, js and assets for Delivery)
 * npm run registry -- --check   exits 1 if either is out of date (used by CI)
 */
const root = process.cwd();
const target = join(root, "apps", "admin", "src", "lib", "registry.generated.ts");
const publicDir = join(root, "apps", "delivery", "public");
const next = buildRegistrySource(root);

const versions = new Map(readEntries(root).map((e) => [e.slug, e.version]));
const wanted = deliveryAssetFiles(root, (s) => versions.get(s) ?? "0.0.0");
wanted.set("_headers", Buffer.from(DELIVERY_ASSET_HEADERS));

function currentPublic(): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out.set(relative(publicDir, p).split("\\").join("/"), readFileSync(p));
    }
  };
  walk(publicDir);
  return out;
}

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    // missing file counts as out of date
  }
  const have = currentPublic();
  let publicOk = have.size === wanted.size;
  for (const [k, v] of wanted) if (!have.get(k)?.equals(v)) publicOk = false;
  if (current !== next) {
    console.error("registry.generated.ts is out of date. Run: npm run registry");
    process.exit(1);
  }
  if (!publicOk) {
    console.error("apps/delivery/public is out of date. Run: npm run registry");
    process.exit(1);
  }
  console.log("registry.generated.ts and apps/delivery/public are up to date.");
} else {
  writeFileSync(target, next);
  console.log(`Wrote ${target}`);
  rmSync(publicDir, { recursive: true, force: true });
  for (const [k, v] of wanted) {
    const f = join(publicDir, k);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, v);
  }
  console.log(`Wrote ${wanted.size} file(s) into ${publicDir}`);
}
