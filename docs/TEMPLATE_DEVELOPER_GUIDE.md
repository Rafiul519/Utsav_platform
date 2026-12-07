# Utsav Template Developer Guide

Yeh ek file hi kaafi hai. Aapko poora repo nahi chahiye. Is guide + `check-template.mjs` (saath mein di gayi) se aap ek naya template (aur zaroorat ho to naya occasion) bana sakte ho jo platform par bina error chalega. Aakhir mein ek zip dena hai: uska exact naksha section 10 mein hai.

**Aap kya banaoge:** ek folder `templates/<slug>/` jisme 7 files hongi. **Aap kya nahi karoge:** koi server code, database, API call, deploy. Woh platform ka kaam hai.

---

## 1. Kaise kaam karta hai (2 minute)

1. Customer order deta hai. Admin form mein woh fields dikhte hain jo aapke `manifest.json` mein likhe hain (labels, examples, limits sab wahi se aate hain).
2. Admin details bharta hai + photos upload karta hai.
3. "Preview banao" dabane par platform aapka `render()` function chalata hai. Woh ek `index.html` deta hai. Platform us HTML ke saath `template.css` aur `template.js` customer ki site par daal deta hai.
4. Publish ke baad customer ko link milta hai.

Aapka code **sirf data le kar HTML string wapas karta hai**. Kuch aur nahi.

---

## 2. Folder structure (exactly yeh 7 files)

```
templates/<slug>/
  manifest.json        fields, limits, music list, features
  render.ts            render() function: data -> HTML
  template.css         design
  template.js          animations/buttons (browser mein chalta hai)
  pricing.json         price presets
  fixtures/en.json     demo data (English)
  fixtures/hi.json     demo data (Hindi)
```

Optional: `assets/` folder (images/fonts template ki apni). Folder ka naam = `slug` = manifest ka `slug`. Slug: chhote letters, numbers, dash (`baby-shower`).

---

## 3. manifest.json

**Strict hai.** Sirf yeh top-level keys, na kam na zyada: `slug, name, category, version, languages, platformApi, fields, features, media, themes, whatsappChecklist`.

| Key | Rule |
|---|---|
| slug | folder naam ke barabar, `a-z 0-9 -` |
| name | `{ "en": "...", "hi": "..." }` dono bharna zaroori |
| category | `birthday`, `baby`, `anniversary` mein se ek. Naya occasion chahiye to section 11 padho: wo bhi aap hi zip mein bhej sakte ho |
| version | `1.0.0` jaisa. **Har baar CSS/JS/render badlo to version badhao** (naya version = naya folder customer site par, purana cache nahi atakta) |
| languages | `["en"]`, `["hi"]` ya `["en","hi"]` |
| platformApi | abhi `1` |
| features | optional true/false: `passwordAllowed`, `music`, `countdown`, `languageSwitch` |
| media | `{ "photoMin": 1, "photoMax": 13, "musicTracks": ["music-box"] }` (photoMax <= 30) |
| themes | list (khali `[]` bhi chalega) |
| whatsappChecklist | `{ "en": "...", "hi": "..." }` customer ko bheje jaane wali checklist ka text |

### Field ka format

```json
{
  "key": "title",
  "type": "text",
  "label":   { "en": "Birthday person's name", "hi": "जन्मदिन वाले का नाम" },
  "help":    { "en": "Shown big on the page",   "hi": "पेज पर बड़ा दिखेगा" },
  "example": { "en": "Aarav", "hi": "आरव" },
  "required": true,
  "maxLength": 40,
  "checklistLine": "Names"
}
```

- `key`: letter se shuru, letters/digits/`_`. Har key unique.
- `required` hamesha true ya false likho.
- `help`, `example`, `maxLength`, `checklistLine`, `options`, `min`, `max` optional. Koi aur property **mat** likho (error aayega).
- **`example` zaroor likho** (non-photo fields mein). Admin form ka placeholder yahi se banta hai.
- **Ek field ka key `title` hona zaroori hai** aur page par dikhna zaroori hai (security test isi se chalta hai).

### Field types aur unki limits (data kaisa aata hai)

| type | Data ki shakal | Limit |
|---|---|---|
| `text` | string | 1 se `maxLength` (default 80) |
| `textarea` | string | 1 se `maxLength` (default 600), max 2000 |
| `date` | `"2027-03-14"` | asli date |
| `time` | `"17:30"` | 24-hour |
| `choice` | string | `options` list mein se ek |
| `photo` | ek photo id (uuid) | 1 photo |
| `photos` | photo ids ki list | `min`/`max` ya `media.photoMin/photoMax`, hard max 30 |
| `music` | string | `media.musicTracks` mein se ek |

Khali (optional) field ka data mein **key hota hi nahi** (undefined). Hamesha check karo: `typeof data.x === "string"`.

---

## 4. render.ts

```ts
import { escapeAttr, escapeHtml } from "@utsav/shared";

export interface RenderInput {
  data: Record<string, unknown>;
  media: Record<string, { displayPath: string; thumbPath: string; alt: string; width: number; height: number }>;
  lang: "en" | "hi";
  ctx: { siteId: string; buildTime: string; templateVersion: string };
}

export function render(input: RenderInput): Record<string, string> {
  const { data, media, lang, ctx } = input;
  // ... HTML banao ...
  return { "index.html": html };
}
```

**Rules:**
- Sirf do imports allowed: `@utsav/shared` (sirf `escapeHtml`, `escapeAttr`) ya `./` (aapki apni file).
- `../` import nahi.
- Customer ka **har text** `escapeHtml()` se, **har attribute** `escapeAttr()` se.
- Same input = same output. `Date.now()`, `Math.random()` render mein mat use karo.
- Photo: `media[photoId]` lo. Ho sakta hai `undefined` ho (showroom demo mein photo nahi hoti). **Photo na ho tab bhi page sundar dikhe aur crash na kare.**
- Photo ka `src` = `displayPath` (bada) ya `thumbPath` (chhota). `width`/`height` img par lagao.
- `<html lang="en">` / `<html lang="hi">` zaroor.
- CSS/JS ka link: `/_t/<slug>/${ctx.templateVersion}/template.css` aur `.../template.js`. (`<link rel="stylesheet" href="...">` aur `<script src="..."></script>` head mein).
- In shabdon ko **comment mein bhi** mat likho: `fetch`, `XMLHttpRequest`, `node:fs`, `readFile`, `templates/`.

### Customer page ke rules (CSP, sakht)

HTML mein **nahi** chalega:
- `http://` ya `https://` kuch bhi (inline SVG ka `xmlns="http://www.w3.org/2000/svg"` bhi hata do: inline SVG ko xmlns ki zaroorat nahi)
- inline `<script>...</script>` (sirf `<script src=...>`)
- `style="..."` attribute
- `onclick=`, `onload=` jaise `on...=` attribute
- external fonts, images, CDN, analytics

Iski jagah: design ke liye CSS classes (`template.css`), behavior ke liye `addEventListener` (`template.js`). JS se `element.style.setProperty("--x", "10px")` **chalta hai** (confetti jaise effects ke liye).

Size: HTML max 60 KB. `template.css` + `template.js` milake max 100 KB.

---

## 5. template.js

- Plain JavaScript, ek `(function(){ ... })();` mein.
- `fetch`, `XMLHttpRequest` ya koi network call nahi (platform block karta hai, aur test fail karega).
- `innerHTML` mat use karo. `textContent`, `createElement`, `replaceChildren` use karo.
- Page ready hone ka wait karo: `DOMContentLoaded`.
- `prefers-reduced-motion` ka dhyan rakho.
- **Sound:** browser bina user tap ke awaaz nahi bajane deta. Isliye "Open the gift" jaisa ek tap-button rakho aur usi click mein music shuru karo.

### Music kaise hota hai
- Customer apna gaana upload **nahi** kar sakta. `music` field mein sirf `media.musicTracks` ki list mein se chuna ja sakta hai.
- Abhi template ke andar koi mp3 file nahi rakh sakte (size limit + copyright). Birthday template Web Audio se tune khud banata hai (`music-box`).
- Page par music tabhi bajna chahiye jab order mein music chuna gaya ho. Render mein `data.song` dekho aur `<body data-music="1">` jaisa flag lagao, JS usse padhe.

---

## 6. pricing.json

```json
{ "options": [ { "label": "Standard", "days": 30, "price": 0 } ], "addons": [] }
```
`days` whole >= 1, `price` whole >= 0. Asli price platform owner baad mein set karta hai; `0` rakho.

## 7. fixtures

`fixtures/en.json` aur `fixtures/hi.json`: ek poora demo data jo **manifest ke har rule ko pass kare**. Yahi showroom ka demo bhi banta hai.
- Har field ka `key` manifest se match.
- Photo ids ke liye koi bhi valid uuid (jaise `11111111-1111-4111-8111-111111111111`); `photos` ki list mein repeat chalta hai.
- `music` field ho to uski value `musicTracks` mein se.
- Hindi file mein text Hindi mein.

---

## 8. Platform ki limits (customer/admin ke taraf)

| Cheez | Limit |
|---|---|
| Photo type | JPEG, PNG, WebP (GIF, video, HEIC nahi) |
| Photo size | 15 MB har ek |
| Photos per field | max 30 |
| Photos per order | 300 MB total |
| Customer audio/video upload | nahi hota |
| Music | sirf `musicTracks` list se |

Isliye design aisa banao: "kam se kam `photoMin`, zyada se zyada `photoMax`" mein achha lage, aur demo/no-photo mein bhi.

---

## 9. Apna kaam jaanchne ka tareeka (bina repo ke)

```bash
mkdir check && cd check
npm install esbuild
# check-template.mjs yahan rakho, apna templates/<slug> folder bhi
node check-template.mjs templates/<slug>
```

(Checker `templates/` ke bagal wale `categories/` aur `screens/` folder bhi dekhta hai, agar aapne daale hon. Section 10 mein zip ka naksha hai.)

Yeh platform ke wahi rules chalata hai (manifest, fixtures, source rules, render, CSP, hostile-text) aur har galti simple bhasha mein batata hai. Last mein `preview/en.html` aur `preview/hi.html` banata hai. Dekhne ke liye:

```bash
npx serve preview     # phir browser mein /en.html aur /hi.html kholo
```

**Jab tak `ALL CHECKS PASSED` na aaye, hand-over mat karo.**

---

## 10. Hand-over (platform owner ko kya do)

**Ek hi zip dena, is naksha ke saath** (zip ke andar sidhe yeh folder dikhne chahiye):

```
templates/<slug>/            (7 files + optional assets/ + optional previews/)
categories/<naya-slug>/      (SIRF jab naya occasion bana rahe ho: section 11)
  category.json
  cover.webp
screens/<slug>.jpg           (homepage slideshow ki badi photo: section 12)
```

Saath mein yeh bhi bhejo:
1. Screenshot: desktop + mobile, English + Hindi
2. Ek line: kitne photos best lagte hain, kaun se fields zaroori hain
3. `check-template.mjs` ka output jisme `ALL CHECKS PASSED` ho. Koi `WARN` ho to wajah batao.

(Optional) Showroom card ke liye `templates/<slug>/previews/` folder mein 2-4 images ya GIF (jpg/png/webp/gif, mobile shape 390x700 best). Card mein yeh apne aap left-swipe slideshow ki tarah dikhengi. Folder na ho to platform demo se khud screenshots banata hai.

Platform owner/dev yeh karega (aapka kaam nahi):
- `templates/<slug>/` ko repo mein `templates/<slug>/` mein rakhna
- Naya occasion ho to `categories/<naya-slug>/` ko repo ke `categories/` mein rakhna
- `screens/<slug>.jpg` ko `apps/showroom/public/screens/<slug>.jpg` mein rakhna
- `npm run registry` (yeh `registry.generated.ts` aur `apps/delivery/public` banata hai)
- GitHub par push, CI green hone ka wait, deploy
- Admin mein order se Preview + Publish karke dekhna

---

## 11. Naya occasion (category) banana

Occasion = homepage par "Choose your occasion" ka card (jaise Birthday, Anniversary, Baby welcome). Naya occasion aap folder se bana sakte ho, koi code nahi.

Folder: `categories/<naya-slug>/` (slug chhote letters, numbers, dash: `wedding`, `naming-ceremony`). Isme 2 cheezein:

`category.json` (sirf yeh 6 keys, na kam na zyada)
```json
{
  "slug": "wedding",
  "name":  { "en": "Wedding", "hi": "शादी" },
  "intro": { "en": "Wedding websites to share the events, photos and venue details with every guest.", "hi": "शादी की वेबसाइट: कार्यक्रम, फोटो और स्थान की जानकारी हर मेहमान तक।" },
  "sortOrder": 4,
  "coverImage": "cover.webp",
  "status": "active"
}
```

| Key | Rule |
|---|---|
| slug | folder naam ke barabar |
| name, intro | `en` aur `hi` dono bharna zaroori. Intro 1-2 line |
| sortOrder | poora number, 1 se. Chhota number pehle dikhta hai (birthday 1, anniversary 2, baby 3) |
| coverImage | usi folder ki file ka naam (`cover.webp` best) |
| status | `"active"` = dikhega, `"hidden"` = chhupa rahega (abhi tayari adhoori ho to) |

`cover.webp`: occasion ki chhoti photo/illustration (hamari purani covers 1-2 KB ki hain, bahut halki rakho; 100 KB se kam).

Phir apne template ke `manifest.json` mein `"category": "<naya-slug>"` likho.

**Kya apne aap hota hai:** naya occasion Showroom ke homepage ke occasion-stack mein, Templates page par, aur enquiry ke WhatsApp dropdown mein apne aap aa jaata hai. Kuch aur badalna nahi padta.

**Dhyan rakho:** homepage par max 6 occasions dikhte hain (sortOrder ke hisaab se pehle 6). Occasion mein 0 templates ho to card par "Coming soon" likha aata hai.

---

## 12. Homepage ki badi "screen" photo (slideshow ke liye)

Homepage ke upar ki slideshow mein har template ki ek badi 16:9 photo aati hai. Yeh **phone-preview (`previews/`) se alag** cheez hai.

- File: `screens/<slug>.jpg` (zip mein). Platform owner use `apps/showroom/public/screens/<slug>.jpg` mein rakhta hai.
- Format: jpg, jpeg, png ya webp.
- Size: **16:9, best 1600x900** (kam se kam 1280 chaudi). File 400 KB se chhoti rakho (compress karo).
- Kya dikhaye: template ka page desktop screen par, ya customer ke page ka sundar hissa. Photo ke neeche-baayen safed text aata hai (naam + title), isliye photo ka neecha hissa bahut halka/safed na ho.
- Slideshow mein sirf pehle 4 templates aate hain; baaki ke liye bhi photo do, jaise hi jagah banegi kaam aayegi.
- Photo na ho to bhi sab chalta hai: us slide par purana 3-phone wala design dikhta hai. Checker `WARN` dega, `FAIL` nahi.

---

## 13. Aam galtiyan

| Error | Wajah | Fix |
|---|---|---|
| `unknown properties [...]` | field/manifest mein extra key | hata do |
| `no field "title"` | `title` key nahi | `title` field banao aur render karo |
| `http(s):// address` | SVG xmlns ya link | hata do |
| `inline <script>` / `style=` / `on...=` | CSP | CSS class + addEventListener |
| `forbidden word "fetch"` | comment mein bhi aa gaya | shabd badlo |
| `render() throws when there are no photos` | `media[id].displayPath` bina check | `if (m)` check lagao |
| `output differs between two runs` | `Date.now` / `Math.random` render mein | hata do, JS mein karo |
| CSS kuch lagti hi nahi (file khulti hai par style nahi) | copy-paste se invisible zero-width space aa gaya (`\u200B`) | checker ka section 0 pakadta hai; file mein se hata do |
| Page bina CSS ke khulta hai | version badla par CSS/JS publish nahi hui | owner `npm run registry` + deploy kare |
| Music nahi bajta | order mein music chuna nahi / tap se pehle play | `data-music` flag + tap par `resume()` |

---

## 14. Chhota starter (copy karke shuru karo)

`manifest.json`
```json
{
  "slug": "my-template",
  "name": { "en": "My Template", "hi": "मेरा टेम्पलेट" },
  "category": "birthday",
  "version": "1.0.0",
  "languages": ["en", "hi"],
  "platformApi": 1,
  "fields": [
    { "key": "title", "type": "text", "label": { "en": "Name", "hi": "नाम" }, "required": true, "maxLength": 40,
      "example": { "en": "Aarav", "hi": "आरव" } },
    { "key": "message", "type": "textarea", "label": { "en": "Message", "hi": "संदेश" }, "required": true, "maxLength": 600,
      "example": { "en": "Come celebrate with us!", "hi": "हमारे साथ जश्न मनाइए!" } },
    { "key": "hero", "type": "photo", "label": { "en": "Main photo", "hi": "मुख्य फोटो" }, "required": false }
  ],
  "features": {},
  "media": { "photoMin": 0, "photoMax": 1, "musicTracks": [] },
  "themes": [],
  "whatsappChecklist": { "en": "Please send the name, message and one photo.", "hi": "कृपया नाम, संदेश और एक फोटो भेजें।" }
}
```

`render.ts`
```ts
import { escapeAttr, escapeHtml } from "@utsav/shared";

export interface RenderInput {
  data: Record<string, unknown>;
  media: Record<string, { displayPath: string; thumbPath: string; alt: string; width: number; height: number }>;
  lang: "en" | "hi";
  ctx: { siteId: string; buildTime: string; templateVersion: string };
}

export function render(input: RenderInput): Record<string, string> {
  const { data, media, lang, ctx } = input;
  const title = typeof data.title === "string" ? data.title : "";
  const message = typeof data.message === "string" ? data.message : "";
  const hero = typeof data.hero === "string" ? media[data.hero] : undefined;
  const base = `/_t/my-template/${ctx.templateVersion}`;
  const img = hero
    ? `<img src="${escapeAttr(hero.displayPath)}" alt="${escapeAttr(hero.alt)}" width="${Number(hero.width)}" height="${Number(hero.height)}">`
    : "";
  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${base}/template.css">
<script src="${base}/template.js"></script>
</head>
<body>
<main class="wrap">
<h1>${escapeHtml(title)}</h1>
${img}
<p class="msg">${escapeHtml(message)}</p>
</main>
</body>
</html>`;
  return { "index.html": html };
}
```

`template.css`
```css
body { margin: 0; font-family: system-ui, sans-serif; background: #fff7ee; color: #2b1d12; }
.wrap { max-width: 640px; margin: 0 auto; padding: 32px 20px; text-align: center; }
h1 { font-size: 2.4rem; }
img { max-width: 100%; height: auto; border-radius: 16px; }
.msg { font-size: 1.1rem; line-height: 1.6; }
```

`template.js`
```js
(function () {
  "use strict";
  document.addEventListener("DOMContentLoaded", function () {
    document.body.classList.add("ready");
  });
})();
```

`pricing.json`
```json
{ "options": [ { "label": "Standard", "days": 30, "price": 0 } ], "addons": [] }
```

`fixtures/en.json`
```json
{ "title": "Aarav", "message": "Come celebrate with us!", "hero": "11111111-1111-4111-8111-111111111111" }
```

`fixtures/hi.json`
```json
{ "title": "आरव", "message": "हमारे साथ जश्न मनाइए!", "hero": "11111111-1111-4111-8111-111111111111" }
```
