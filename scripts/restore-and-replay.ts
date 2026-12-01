import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { restoreLatest, restorePhotos } from "./lib/restore";

/**
 * Disaster recovery (Architecture 14.6). This is the part that runs on YOUR computer:
 *   B2_ENDPOINT=... B2_BUCKET=... B2_KEY_ID=... B2_APP_KEY=... BACKUP_KEY=... npm run restore
 *   add  -- --photos   to also decrypt the master photos (only if the private bucket was lost)
 * It writes restore/core.sql and restore/intake.sql and prints the remaining steps.
 * It never touches Cloudflare. The files hold customer data: keep them private and delete them after.
 */
const out = join(process.cwd(), "restore");
mkdirSync(out, { recursive: true });
const env = process.env;
const now = new Date();

for (const label of ["core", "intake"] as const) {
  const r = await restoreLatest(env, label, now);
  writeFileSync(join(out, `${label}.sql`), r.sql, { mode: 0o600 });
  console.log(
    `${label}: ${r.rows} rows in ${Object.keys(r.tables).length} tables, backup taken ${r.takenAt} (${r.backupKey})`,
  );
}
if (process.argv.includes("--photos")) {
  const n = await restorePhotos(env, now, (rel, bytes) => {
    const p = join(out, "photos", rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, bytes, { mode: 0o600 });
  });
  console.log(`photos: ${n} files decrypted into restore/photos/`);
}

console.log(`
Ab ye steps (har step ke baad ruk kar check karein):
 1. Naye KHALI D1 banao:   npx wrangler d1 create utsav-core-db-restored
                           npx wrangler d1 create utsav-intake-db-restored
 2. Data daalo:            npx wrangler d1 execute utsav-core-db-restored --remote --file restore/core.sql
                           npx wrangler d1 execute utsav-intake-db-restored --remote --file restore/intake.sql
 3. apps/admin aur apps/intake ki wrangler.jsonc mein database_id naye wale par badlo, phir deploy karo.
 4. Admin kholo -> Health -> "Restore ke baad: erasures dobara lagao" -> REPLAY likho -> Replay dabao.
    (Ye B2 ledger padh kar jo orders pehle erase hue the unhe dobara erase karta hai.)
 5. Check: kisi erase hue order ka purana customer link kholo: 404 aana chahiye.
 6. restore/ folder delete kar do (usme customer data hai).
`);
