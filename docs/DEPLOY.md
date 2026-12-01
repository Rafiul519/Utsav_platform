# Utsav: pehli baar deploy ka checklist (staging pehle, production baad mein)

Ye steps ek baar karne hain. Har step ke baad ruk kar check karein. **Kuch bhi "chal gaya" tab maanein jab uska check pass ho.**
Ye poori list abhi tak asli Cloudflare account par chalayi nahi gayi hai: pehli baar kuch step fail ho sakta hai. Error aaye to wahi error mujhe bhej dein.

Neeche `-staging` wale naam staging ke hain. Production ke liye wahi steps bina `-staging` ke.

## 1. Cloudflare par cheezein banao (ek baar)

```bash
npx wrangler login
npx wrangler d1 create utsav-core-db-staging
npx wrangler d1 create utsav-intake-db-staging
npx wrangler r2 bucket create utsav-private-staging
npx wrangler r2 bucket create utsav-published-staging
```
Har `d1 create` ek `database_id` deta hai. Use `apps/admin/wrangler.jsonc` (env.staging) aur `apps/intake/wrangler.jsonc` (env.staging) mein `REPLACE_WITH_STAGING_ID` ki jagah daalo.
Production ke liye `utsav-core-db`, `utsav-intake-db`, `utsav-private`, `utsav-published` banao aur upar wale (staging ke bahar wale) `REPLACE_WITH_ID` badlo.

Wrangler files mein `example.com` wale addresses bhi apne asli addresses se badlo.

## 2. Database tables banao

```bash
npx wrangler d1 migrations apply utsav-core-db-staging --remote --env staging --config apps/admin/wrangler.jsonc
npx wrangler d1 migrations apply utsav-intake-db-staging --remote --env staging --config apps/intake/wrangler.jsonc
```
Check: `npx wrangler d1 execute utsav-core-db-staging --remote --env staging --config apps/admin/wrangler.jsonc --command "select count(*) from staff_users"` jawab mein `0` aana chahiye.

## 3. Secrets (har Worker ke liye, staging mein `--env staging` lagao)

```bash
cd apps/admin
npx wrangler secret put FORM_TOKEN_KEY --env staging      # koi lamba random text, 32+ akshar
npx wrangler secret put COOKIE_KEYS --env staging         # "naya,purana": delivery wale se SAME
npx wrangler secret put BUILD_TOKEN --env staging         # 32+ akshar. Showroom build isi se export padhta hai
npx wrangler secret put GITHUB_DISPATCH_TOKEN --env staging   # GitHub token (neeche 6 dekho)
# Baad mein (backup aur alerts): TELEGRAM_BOT_TOKEN, ALERT_CHAT_ID, HEALTHCHECK_URL, B2_KEY_ID, B2_APP_KEY, BACKUP_KEY
cd ../delivery && npx wrangler secret put COOKIE_KEYS --env staging
cd ../intake && npx wrangler secret put TURNSTILE_SECRET --env staging
```
Random text banane ke liye: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
**BACKUP_KEY kho diya to saare backups bekaar.** Uski ek copy dono owners ke paas rakho.

## 4. Cloudflare Access (admin ka darwaza)

1. Zero Trust, Access, Applications, naya "Self-hosted" application: admin ka address.
2. Policy 1 (Allow): sirf staff ke email.
3. **Policy 2 (Bypass) sirf is path ke liye: `admin.<aapka-domain>/export/site-content`.** Showroom ka build GitHub se aata hai, uske paas staff login nahi hota. Ye path `BUILD_TOKEN` se khud protected hai (galat token = 401).
4. Application ka "AUD tag" copy karke `ACCESS_AUD` mein daalo (wrangler vars).

## 5. Pehla Owner banao

```bash
npm run bootstrap:owner -- aap@example.com "Aapka Naam"            # sirf SQL dikhata hai
npm run bootstrap:owner -- aap@example.com "Aapka Naam" --run      # production database mein daalta hai
```
Ye sirf tab kaam karta hai jab koi owner na ho. Wohi email Access ki Allow policy mein bhi hona chahiye.

## 6. GitHub ke secrets aur variables

Repo, Settings, Secrets and variables, Actions.

Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ADMIN_EXPORT_URL` (poora address, jaise `https://admin.example.com/export/site-content`), `BUILD_TOKEN` (Admin wale se SAME), `STAGING_ADMIN_EXPORT_URL`, `STAGING_BUILD_TOKEN`.
Variables: `PUBLIC_SITE_ORIGIN`, `PUBLIC_API_ORIGIN`, `CUSTOMER_ORIGIN`, `PUBLIC_TURNSTILE_SITEKEY`, `PUBLIC_WHATSAPP_DIGITS`, aur `STAGING_SITE_ORIGIN`, `STAGING_API_ORIGIN`, `STAGING_CUSTOMER_ORIGIN`, `STAGING_TURNSTILE_SITEKEY`.
Environment: Settings, Environments, naya `production`, "Required reviewers" mein owner(s). Bina iske production deploy bina poochhe chal jayega.

**Admin ko GitHub bulane ke liye token** (`GITHUB_DISPATCH_TOKEN`): GitHub, Settings, Developer settings, Fine-grained token, sirf is repo par, permission "Contents: Read and write". Admin sirf `repository_dispatch` bhejta hai. Agar ye na ho to Blog screen ka "Rebuild showroom" button bolega ki rebuild haath se karo (GitHub, Actions, Showroom rebuild, Run workflow).

## 7. Deploy

`main` par push hote hi **staging** khud deploy hota hai (`.github/workflows/deploy-staging.yml`). Production: GitHub, Actions, "Deploy production", Run workflow, phir approve. Fail hone par ye khud pichhle version par wapas aa jata hai (database ke migrations wapas nahi hote, wo sirf cheezein jodte hain).

## 8. Deploy ke baad pehle kaam

1. Admin kholo, Templates, **Sync karo**. Naya template "retired" aata hai. Owner "Chalu karo" dabaye.
2. Pricing mein presets banao. Offers, Blog, Redirects jaise chahiye.
3. Ek test order banao, photo daalo, preview, approve, publish. Phir withdraw. (Asli customer se pehle.)
4. Health screen dekho: jobs chal rahe hain? Backup "set nahi" bole to B2 secrets baaki hain.

## 9. Naya template jodna

`templates/<naam>/` folder banao (manifest.json, render.ts, template.css, template.js), phir:
```bash
npm run registry          # Admin ke liye list update
npm test                  # contract tests
```
Commit aur push. Deploy ke baad Admin mein **Sync karo**. Purane version ki files badalni ho to **version number badhao**; warna Sync use "changed" bolkar chhod deta hai (live sites purani files se bani hain).

## 10. Disaster recovery (database kho jaye)

```bash
B2_ENDPOINT=... B2_BUCKET=... B2_KEY_ID=... B2_APP_KEY=... BACKUP_KEY=... npm run restore
```
Ye `restore/core.sql` aur `restore/intake.sql` banata hai aur aage ke steps chhapta hai. Sabse zaroori: restore ke baad Admin, Health, **Replay** dabana, taaki jo orders pehle erase ho chuke the unka data wapas na aaye.

## 11. Load test (staging par)

```bash
npm run load-test -- https://c-staging.example.com/<staging-site-slug>/
```
Pass: sab jawab 200 aur p95 400 ms ya kam.

## Abhi verify NAHI hua (asli services par)

- Cloudflare par deploy, Access bypass path, Images binding, R2 etag behaviour
- Backblaze B2, Telegram, Healthchecks.io
- GitHub Actions workflows (YAML sahi hai, par chalaye nahi gaye)
- Cron ka 5-minute schedule CPU limit ke andar (assumption A-11)
