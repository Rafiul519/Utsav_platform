import { spawnSync } from "node:child_process";
import { readEntries } from "./lib/registry-build";
import { planUploads } from "./lib/template-assets";

/**
 * Uploads each template's css, js and assets/ to the published bucket, where Delivery serves them
 * at /_t/<template>/<version>/<file>.
 *   npm run upload-assets                       prints the plan (dry run)
 *   npm run upload-assets -- --run [--bucket utsav-published-staging]
 */
const root = process.cwd();
const versions = new Map(readEntries(root).map((e) => [e.slug, e.version]));
const { items, skipped } = planUploads(root, (s) => versions.get(s) ?? "0.0.0");
const run = process.argv.includes("--run");
const bi = process.argv.indexOf("--bucket");
const bucket = bi >= 0 ? (process.argv[bi + 1] ?? "utsav-published") : "utsav-published";
for (const s of skipped) console.log(`skip (file type not served): ${s}`);
let failed = 0;
for (const it of items) {
  console.log(`${run ? "put " : "plan"} ${bucket}/${it.key}  (${it.contentType})`);
  if (!run) continue;
  const r = spawnSync(
    "npx",
    ["wrangler", "r2", "object", "put", `${bucket}/${it.key}`, "--file", it.file, "--content-type", it.contentType, "--remote"],
    { stdio: "inherit" },
  );
  if (r.status !== 0) failed++;
}
if (failed) {
  console.error(`${failed} upload(s) failed`);
  process.exit(1);
}
console.log(run ? "Done." : "Dry run only. Add --run to upload.");
