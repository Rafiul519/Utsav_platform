// Runs a TypeScript script: node scripts/run.mjs scripts/<name>.ts [args]
// It bundles the script with esbuild (already installed with wrangler and vite) and runs it with Node.
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [file, ...args] = process.argv.slice(2);
if (!file) {
  console.error("Usage: node scripts/run.mjs scripts/<name>.ts [args]");
  process.exit(2);
}
let esbuild;
try {
  esbuild = await import("esbuild");
} catch {
  console.error("esbuild nahi mila. Pehle `npm install` chalayein.");
  process.exit(2);
}
const out = join(mkdtempSync(join(tmpdir(), "utsav-script-")), "script.mjs");
await esbuild.build({
  entryPoints: [resolve(file)],
  outfile: out,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  logLevel: "error",
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
const r = spawnSync(process.execPath, [out, ...args], { stdio: "inherit" });
process.exit(r.status ?? 1);
