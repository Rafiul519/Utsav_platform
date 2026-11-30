# Utsav platform

Ek repository, chaar Workers (showroom, intake, delivery, admin), shared code, templates, migrations aur tests.

## Abhi kya bana hai (status)

| Hissa                                                                                                      | Status                          | Kaise check hua                                           |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------- |
| `packages/shared` (types, Zod schemas, escape, permissions, state machine, crypto, logger, blog sanitiser) | Bana                            | Tests pass + typecheck clean                              |
| `migrations/core` 0001-0004 (23 tables), `migrations/intake` 0001-0002 (5 tables)                          | Bane                            | Asli SQLite mein chalaye, table count sahi                |
| `categories/` (3 example), `templates/ref-test`                                                            | Bane                            | Template contract test pass                               |
| `apps/intake`                                                                                              | Bana                            | 18 integration tests (asli migrations par)                |
| `apps/delivery`                                                                                            | Bana                            | 19 negative/security tests                                |
| `apps/showroom` (Astro)                                                                                    | Likha hai, **build nahi chala** | Sirf data/SEO helper tests. `astro build` abhi nahi chala |
| `apps/admin`                                                                                               | **Abhi nahi bana**              | -                                                         |
| `.github/workflows`                                                                                        | Skeleton                        | Deploy steps adhoore (TODO likha hai)                     |

## Pehli baar chalana (Codespaces / Termux)

```bash
npm install
npm test
npm run typecheck
```

Intake ko local chalane ke liye:

```bash
cd apps/intake
cp ../../.dev.vars.example .dev.vars
npx wrangler d1 migrations apply utsav-intake-db --local
npx wrangler dev
```

Showroom (development, ref-test dikhane ke liye):

```bash
cd apps/showroom
cp .env.example .env
INCLUDE_REF_TEST=1 npx astro dev
```

## Jo documents mein mila (inhe suljhana hai)

1. **Mobile bottom bar order**: Home, Occasions, WhatsApp, Templates, More choose kiya (File Structure draft + PRD R-82). UI spec ko update karna hoga.
2. **`approved -> building` move**: PRD R-37 maangta hai, lekin Design 8.1 table mein nahi hai. Code mein add kiya, owner confirm kare.
3. **Pointer mein `googleVisible`**: Design 4.8 kehta hai Delivery pointer se value padhta hai, par Architecture 13.1 ke table mein field nahi. Add kiya.
4. **`_meta/sitemap.xml`**: Delivery bucket ko `list` nahi kar sakta, isliye Admin ek ready file likhega. Architecture ke bucket layout mein nahi hai.
5. **Enquiry ref `E-1042`**: counters table core_db mein hai, Intake sirf intake_db chhu sakta hai. Isliye Intake khud `MAX+1` se banata hai (pehla `E-1001`).
6. **"Published template slug" check**: Intake ko published templates nahi pata, isliye sirf slug ka shape check hota hai. `general` bhi chalta hai.
7. **Design 9.1 ka order**: Turnstile se pehle rate-limit aur Zod chalate hain (bots Turnstile calls na jalaen).
8. **File Structure mein "11 states"** likha hai, par DB mein 10 statuses hain.
9. **UI spec "animation CSS inline"** vs strict CSP (`style-src 'self'`): CSS external rakhi hai.
10. **`public/_headers`** mein `api.example.com` placeholder hai, asli host se badalna hai.
11. **Fonts**: `public/fonts/*.woff2` files abhi nahi hain (subset karke daalni hain).
12. `tests/e2e/` ki baaki list abhi bhi adhoori hai.
