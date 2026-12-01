import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { listRegistry } from "../apps/admin/src/lib/registry";
import { buildSeedSql } from "./lib/seed-sql";

/**
 * npm run seed:local                 writes .wrangler/seed-local.sql and loads it into the LOCAL database
 * SEED_OWNER_EMAIL=you@x.com npm run seed:local
 * Add  -- --remote --i-know-this-is-not-production   to load into the STAGING database instead.
 * Run `npx wrangler d1 migrations apply utsav-core-db --local --config apps/admin/wrangler.jsonc` first.
 */
const args = process.argv.slice(2);
const remote = args.includes("--remote");
if (remote && !args.includes("--i-know-this-is-not-production")) {
  console.error("Refused: --remote needs --i-know-this-is-not-production (never seed production).");
  process.exit(1);
}
const fixture = JSON.parse(
  readFileSync(join(process.cwd(), "templates", "ref-test", "fixtures", "en.json"), "utf8"),
) as Record<string, unknown>;
const sql = buildSeedSql({
  templates: listRegistry().map((e) => ({
    slug: e.slug,
    version: e.version,
    name: e.name,
    category: e.category,
    manifest: e.manifest,
    contentHash: e.contentHash,
  })),
  fixtureData: fixture,
  ownerEmail: process.env.SEED_OWNER_EMAIL ?? "owner@example.invalid",
  now: new Date(),
});
mkdirSync(join(process.cwd(), ".wrangler"), { recursive: true });
const file = join(process.cwd(), ".wrangler", "seed-local.sql");
writeFileSync(file, sql);
console.log(`Wrote ${file}`);
const r = spawnSync(
  "npx",
  [
    "wrangler",
    "d1",
    "execute",
    "utsav-core-db",
    remote ? "--remote" : "--local",
    "--config",
    "apps/admin/wrangler.jsonc",
    "--file",
    file,
  ],
  { stdio: "inherit" },
);
process.exit(r.status ?? 1);
