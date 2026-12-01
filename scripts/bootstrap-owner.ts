import { spawnSync } from "node:child_process";
import { bootstrapOwnerSql } from "./lib/bootstrap-owner";

/**
 * Makes the FIRST owner (nobody can sign in to add one from the panel).
 *   npm run bootstrap:owner -- you@example.com "Your Name"            prints the SQL
 *   npm run bootstrap:owner -- you@example.com "Your Name" --run      runs it on the PRODUCTION database
 *   add --local to run it on the local database instead
 * It does nothing if an owner already exists. The email must also be allowed in Cloudflare Access.
 */
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const [email, name] = args;
if (!email || !name) {
  console.error('Usage: npm run bootstrap:owner -- you@example.com "Your Name" [--run] [--local]');
  process.exit(2);
}
const sql = bootstrapOwnerSql(email, name, new Date());
if (!process.argv.includes("--run")) {
  console.log(sql);
  process.exit(0);
}
const local = process.argv.includes("--local");
const r = spawnSync(
  "npx",
  [
    "wrangler",
    "d1",
    "execute",
    "utsav-core-db",
    local ? "--local" : "--remote",
    "--config",
    "apps/admin/wrangler.jsonc",
    "--command",
    sql.replace(/\n/g, " "),
  ],
  { stdio: "inherit" },
);
process.exit(r.status ?? 1);
