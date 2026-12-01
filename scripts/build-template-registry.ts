import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildRegistrySource } from "./lib/registry-build";

/**
 * npm run registry          writes apps/admin/src/lib/registry.generated.ts
 * npm run registry -- --check   exits 1 if that file is out of date (used by CI)
 */
const root = process.cwd();
const target = join(root, "apps", "admin", "src", "lib", "registry.generated.ts");
const next = buildRegistrySource(root);

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    // missing file counts as out of date
  }
  if (current !== next) {
    console.error("registry.generated.ts is out of date. Run: npm run registry");
    process.exit(1);
  }
  console.log("registry.generated.ts is up to date.");
} else {
  writeFileSync(target, next);
  console.log(`Wrote ${target}`);
}
