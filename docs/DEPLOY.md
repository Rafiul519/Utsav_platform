# Utsav: pehli baar deploy ka checklist (staging pehle, production baad mein)

Ye steps ek baar karne hain. Har step ke baad ruk kar check karein. **Kuch bhi "chal gaya" tab maanein jab uska check pass ho.**
Ye poori list abhi tak asli Cloudflare account par chalayi nahi gayi hai: pehli baar kuch step fail ho sakta hai. Error aaye to wahi error mujhe bhej dein.

Neeche `-staging` wale naam staging ke hain. Production ke liye wahi steps bina `-staging` ke.

## 1. Cloudflare par cheezein banao (ek baar)

```bash
npx wrangler login
npx wrangler d1 create utsav-core-db-staging
npx wrangler d1 create utsav-intake-db-staging
```
**Files (photos aur websites) abhi Tigris mein rakhi jaati hain, Cloudflare R2 mein nahi.** Tigris ke steps neeche "1b" mein hain.
Har `d1 create` ek `database_id` deta hai. Use `apps/admin/wrangler.jsonc` (env.staging) aur `apps/intake/wrangler.jsonc` (env.staging) mein `REPLACE_WITH_STAGING_ID` ki jagah daalo.
Production ke liye `utsav-core-db` aur `utsav-intake-db` banao aur upar wale (staging ke bahar wale) `REPLACE_WITH_ID` badlo.

Wrangler files mein `example.com` wale addresses bhi apne asli addresses se badlo.

## 1b. Tigris (files ki jagah)

1. tigrisdata.com par signup karo (card nahi chahiye). Free: 5 GB aur har mahine 10,000 write aur 100,000 read requests.
2. 2 buckets banao, dono **private**: staging ke liye `utsav-private-staging` aur `utsav-published-staging`. Bucket ke naam poori duniya mein unique hote hain: naam le liya gaya ho to apna kuch jodo (jaise `utsav-rafiul-private-staging`) aur wahi naam `apps/admin/wrangler.jsonc` (staging, `TIGRIS_PRIVATE_BUCKET`, `TIGRIS_PUBLISHED_BUCKET`) aur `apps/delivery/wrangler.jsonc` (staging, `TIGRIS_PUBLISHED_BUCKET`) mein likho.
3. **2 access keys** banao (jo options dashboard dikhaye, wahi chuno):
   - **Admin key**: dono buckets par padhna aur likhna (Editor).
   - **Delivery key**: sirf `published` bucket par **sirf padhna** (ReadOnly). Isse customer-wala Worker kuch likh hi nahi sakta.
   Secret sirf ek baar dikhta hai. Safe jagah save karo, kisi ko mat bhejo.
4. Endpoint `https://t3.storage.dev` hai (wrangler files mein pehle se likha hai).
5. Wapas R2 par jaana ho to: Cloudflare mein R2 on karo, buckets banao, `apps/admin/wrangler.jsonc` aur `apps/delivery/wrangler.jsonc` mein comment kiya hua `r2_buckets` block wapas kholo, `TIGRIS_*` lines hata do. **Code badalne ki zaroorat nahi:** Cloudflare binding hone par code usi ko use karta hai.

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
npx wrangler secret put TIGRIS_KEY_ID --env staging       # Tigris Admin key ki id
npx wrangler secret put TIGRIS_SECRET --env staging       # Tigris Admin key ka secret
# Baad mein (backup aur alerts): TELEGRAM_BOT_TOKEN, ALERT_CHAT_ID, HEALTHCHECK_URL, B2_KEY_ID, B2_APP_KEY, BACKUP_KEY
cd ../delivery
npx wrangler secret put COOKIE_KEYS --env staging
npx wrangler secret put TIGRIS_KEY_ID --env staging       # Tigris READ-ONLY key ki id
npx wrangler secret put TIGRIS_SECRET --env staging       # us ka secret
cd ../intake
npx wrangler secret put TURNSTILE_SECRET --env staging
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

Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `STAGING_TIGRIS_KEY_ID`, `STAGING_TIGRIS_SECRET` (Admin key, template files upload ke liye), `TIGRIS_KEY_ID`, `TIGRIS_SECRET` (production), `ADMIN_EXPORT_URL` (poora address, jaise `https://admin.example.com/export/site-content`), `BUILD_TOKEN` (Admin wale se SAME), `STAGING_ADMIN_EXPORT_URL`, `STAGING_BUILD_TOKEN`.
Variables: `TIGRIS_ENDPOINT` (`https://t3.storage.dev`), `TIGRIS_PUBLISHED_BUCKET`, `STAGING_TIGRIS_PUBLISHED_BUCKET`, `PUBLIC_SITE_ORIGIN`, `PUBLIC_API_ORIGIN`, `CUSTOMER_ORIGIN`, `PUBLIC_TURNSTILE_SITEKEY`, `PUBLIC_WHATSAPP_DIGITS`, aur `STAGING_SITE_ORIGIN`, `STAGING_API_ORIGIN`, `STAGING_CUSTOMER_ORIGIN`, `STAGING_TURNSTILE_SITEKEY`.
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

- Cloudflare par deploy, Access bypass path, Images binding
- Tigris asli service par: signing, endpoint, conditional writes (If-Match / If-None-Match), list. Tests mein sirf nakli Tigris server hai. Pehle staging par check karo.
- Delivery ab har page par Tigris se 1 pointer read + file read karta hai; R2 se thoda dheema ho sakta hai. Staging par `npm run load-test` se naapo.
- Backblaze B2, Telegram, Healthchecks.io
- GitHub Actions workflows (YAML sahi hai, par chalaye nahi gaye)
- Cron ka 5-minute schedule CPU limit ke andar (assumption A-11)
