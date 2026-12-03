# Naya template banane ki guide (Hinglish)

Reference: `templates/birthday-party/` (poora kaam karta hua example). Naya template = us folder ki copy + badlav.

## Folder structure (ye files hi chahiye)
```
templates/<slug>/
  manifest.json     form ke fields, features, languages (Admin isse customer form banata hai)
  render.ts         data -> HTML (pure function)
  template.css      design
  template.js       animation / countdown / music (optional kaam, par file honi chahiye)
  pricing.json      sirf guide price. "[PRESET NAME]" aur 0 = abhi price nahi
  fixtures/en.json  demo data (English)  -> showroom ka demo page isse banta hai
  fixtures/hi.json  demo data (Hindi)
  assets/           (optional) .webp .png .jpg .woff2 .mp3 files
```
`<slug>` chhote akshar, number, `-`. Folder ka naam = manifest ka `slug`.

## Zaroori rules (tests inhe jaanchte hain)
1. Har template mein `title` naam ka text field **zaroor** ho aur render mein dikhe (test 5 isi se escape check karta hai).
2. `category` `categories/` mein maujood ho (birthday, baby, anniversary).
3. Customer ka har text `escapeHtml(...)` / `escapeAttr(...)` se guzare (`@utsav/shared` se import). Seedha `${data.x}` kabhi nahi.
4. `render()` pure ho: Date.now, Math.random, network nahi. Same input = same output.
5. Customer page par ye **nahi** chalega (CSP): `http(s)://` address, inline `<script>`, `style="..."`, `onclick="..."`, outside fonts/images. Sab kuch apni files se: `<link href=".../template.css">`, `<script src=".../template.js">`. SVG inline likho par `xmlns="http://..."` mat likho.
6. Size: HTML 60 KB tak, css+js milakar 100 KB tak.
7. `render.ts` / `template.js` mein `fetch`, `XMLHttpRequest`, `../` import nahi. Import sirf `@utsav/shared` ya `./`.
8. Fields ke type: text, textarea, date, time, choice(options), photo, photos(min,max), music. Music ka naam `media.musicTracks` mein hona chahiye.
9. Hindi (`hi`) text har label mein zaroori. Fixtures dono manifest ke hisaab se valid hon.
10. Features sirf: passwordAllowed, music, countdown, languageSwitch.

## render() ko kya milta hai
`{ data, media, lang, ctx }`. `data` = customer ke bhare fields. `media[id]` = `{ displayPath, thumbPath, alt, width, height }` (photo id se). Photo na ho (showroom demo) to bhi page sundar dikhna chahiye. Asset ka address: `/_t/<slug>/<version>/<file>`.

## Naya template jodne ke steps
1. `templates/birthday-party` ki copy karke naya folder banao, `slug` badlo.
2. `npm run registry` (Admin ki list update hoti hai).
3. `npm test` (contract tests har template par khud chalte hain).
4. Commit + push. Deploy ke baad Admin, Templates, **Sync**, phir **Chalu karo**.
5. Template ki files (css/js/assets) Delivery ke bucket mein jaani chahiye: `npm run upload-assets -- --run` (Tigris keys env mein). Version badalne par naya version number do (1.0.1), purani live sites purani files se bani hain.
6. Showroom khud rebuild hota hai aur `/demo/<slug>/` page banata hai.

## Birthday template mein kya hai
Gift screen (tap se khulta hai, tabhi music chalta hai), confetti, balloons, bunting, age badge, polaroid photo frame, countdown, "mannat maango" cake (candles bujhao), date/jagah card, gallery + zoom, music-box wali Happy Birthday dhun (browser khud banata hai, mp3 file nahi chahiye), 2 style (party, royal), English + Hindi, reduced-motion ka dhyan.
