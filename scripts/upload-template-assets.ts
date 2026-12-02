import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tigrisBucket, tigrisConfig } from "../packages/shared/src/storage/tigris";
import { readEntries } from "./lib/registry-build";
import { planUploads } from "./lib/template-assets";

/**
 * Uploads each template's css, js and assets/ to the published bucket, where Delivery serves them
 * at /_t/<template>/<version>/<file>.
 *   npm run upload-assets                       prints the plan (dry run)
 *   npm run upload-assets -- --run [--bucket utsav-published-staging]
 * Where it uploads:
 *   - TIGRIS_ENDPOINT, TIGRIS_KEY_ID, TIGRIS_SECRET and TIGRIS_PUBLISHED_BUCKET (or --bucket) set: Tigris.
 *   - Otherwise: a Cloudflare R2 bucket through wrangler (needs R2 turned on in your account).
 */
const root = process.cwd();
const versions = new Map(readEntries(root).map((e) => [e.slug, e.version]));
const { items, skipped } = planUploads(root, (s) => versions.get(s) ?? "0.0.0");
const run = process.argv.includes("--run");
const bi = process.argv.indexOf("--bucket");
const tigrisEnv = {
  TIGRIS_ENDPOINT: process.env.TIGRIS_ENDPOINT,
  TIGRIS_KEY_ID: process.env.TIGRIS_KEY_ID,
  TIGRIS_SECRET: process.env.TIGRIS_SECRET,
  TIGRIS_PUBLISHED_BUCKET: bi >= 0 ? process.argv[bi + 1] : process.env.TIGRIS_PUBLISHED_BUCKET,
};
const tigris = tigrisConfig(tigrisEnv, "PUBLISHED");
const bucket =
  tigris?.bucket ?? (bi >= 0 ? (process.argv[bi + 1] ?? "utsav-published") : "utsav-published");
const store = tigris ? tigrisBucket(tigris) : null;
console.log(store ? `Storage: Tigris (${bucket})` : `Storage: Cloudflare R2 (${bucket})`);
for (const s of skipped) console.log(`skip (file type not served): ${s}`);
let failed = 0;
for (const it of items) {
  console.log(`${run ? "put " : "plan"} ${bucket}/${it.key}  (${it.contentType})`);
  if (!run) continue;
  if (store) {
    try {
      await store.put(it.key, new Uint8Array(readFileSync(it.file)), {
        httpMetadata: { contentType: it.contentType },
      });
    } catch {
      failed++;
    }
    continue;
  }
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
