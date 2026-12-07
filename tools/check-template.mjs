// Utsav template checker. Runs OUTSIDE the main project: no repo, no database, no network.
//
//   npm install esbuild            (one time, in any folder)
//   node check-template.mjs path/to/templates/<slug>
//
// It runs the same rules the project's automatic tests run, in plain words, and writes a preview
// (preview/en.html, preview/hi.html + css/js) you can open with:  npx serve preview   (or python3 -m http.server -d preview)
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const dir = resolve(process.argv[2] ?? "");
if (!process.argv[2] || !existsSync(dir)) {
  console.error("Use: node check-template.mjs path/to/templates/<slug>");
  process.exit(2);
}
let esbuild;
try {
  esbuild = await import("esbuild");
} catch {
  console.error("esbuild missing. Run once:  npm install esbuild");
  process.exit(2);
}

// Occasions (categories) that already exist on the platform. A NEW occasion is allowed if the hand-over folder
// also contains categories/<slug>/category.json (see the developer guide, "Naya occasion"). That is checked at the end.
const CATEGORIES = ["birthday", "baby", "anniversary"];
const ROOT = dirname(dirname(dir)); // folder that holds templates/, and optionally categories/ and screens/
const shippedCats = existsSync(join(ROOT, "categories"))
  ? readdirSync(join(ROOT, "categories")).filter((d) => existsSync(join(ROOT, "categories", d, "category.json")))
  : [];
for (const c of shippedCats) if (!CATEGORIES.includes(c)) CATEGORIES.push(c);
const FIELD_TYPES = ["text", "textarea", "date", "time", "choice", "photo", "photos", "music"];
const FEATURES = ["passwordAllowed", "music", "countdown", "languageSwitch"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEMVER = /^\d+\.\d+\.\d+$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

let fails = 0;
const ok = (m) => console.log(`  PASS  ${m}`);
const bad = (m) => {
  fails++;
  console.log(`  FAIL  ${m}`);
};
const check = (cond, pass, fail) => (cond ? ok(pass) : bad(fail));
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

console.log(`\nChecking: ${dir}\n`);
for (const f of ["manifest.json", "render.ts", "template.css", "template.js", "pricing.json", "fixtures/en.json", "fixtures/hi.json"])
  check(existsSync(join(dir, f)), `file exists: ${f}`, `MISSING FILE: ${f}`);
if (fails) process.exit(1);

// ---------- 0. hidden characters ----------
console.log("0. hidden characters");
for (const f of ["manifest.json", "render.ts", "template.css", "template.js", "pricing.json", "fixtures/en.json", "fixtures/hi.json"]) {
  const t = readFileSync(join(dir, f), "utf8");
  const n = (t.match(/[\u200B\u200C\u200D\u2060\uFEFF\u00A0]/g) ?? []).length;
  check(n === 0, `${f}: no hidden characters`, `${f}: ${n} hidden invisible character(s) (zero-width space etc., usually from copy-paste). They silently break CSS. Delete and retype those lines`);
}

// ---------- 1. manifest ----------
console.log("\n1. manifest.json");
const m = readJson(join(dir, "manifest.json"));
const TOP = ["slug", "name", "category", "version", "languages", "platformApi", "fields", "features", "media", "themes", "whatsappChecklist"];
const extra = Object.keys(m).filter((k) => !TOP.includes(k));
const lack = TOP.filter((k) => !(k in m));
check(!extra.length && !lack.length, "top-level keys are exactly the allowed ones", `top-level keys wrong. Extra: [${extra}] Missing: [${lack}]`);
const bi = (o) => o && typeof o.en === "string" && o.en && typeof o.hi === "string" && o.hi;
check(SLUG.test(m.slug ?? "") && m.slug === dir.split(/[\\/]/).pop(), "slug is valid and equals the folder name", `slug "${m.slug}" must be lowercase-with-dashes and equal the folder name`);
check(bi(m.name), "name has en and hi", "name needs non-empty en and hi");
check(CATEGORIES.includes(m.category), `category "${m.category}" exists`, `category "${m.category}" is not one of ${CATEGORIES}`);
check(SEMVER.test(m.version ?? ""), `version ${m.version}`, "version must look like 1.0.0");
check(Array.isArray(m.languages) && m.languages.length && m.languages.every((l) => l === "en" || l === "hi"), "languages ok", "languages must be a list of en and/or hi");
check(Number.isInteger(m.platformApi) && m.platformApi >= 1, "platformApi ok", "platformApi must be a whole number >= 1");
check(bi(m.whatsappChecklist), "whatsappChecklist has en and hi", "whatsappChecklist needs en and hi");
check(Array.isArray(m.themes), "themes is a list", "themes must be a list");
const fields = Array.isArray(m.fields) ? m.fields : [];
check(fields.length > 0, `${fields.length} fields`, "fields must have at least one entry");
const seen = new Set();
for (const f of fields) {
  const where = `field "${f.key}"`;
  check(/^[a-zA-Z][a-zA-Z0-9_]*$/.test(f.key ?? ""), `${where}: key ok`, `${where}: key must start with a letter, letters/digits/_ only`);
  check(!seen.has(f.key), `${where}: unique`, `${where}: DUPLICATE key`);
  seen.add(f.key);
  check(FIELD_TYPES.includes(f.type), `${where}: type ${f.type}`, `${where}: unknown type "${f.type}". Allowed: ${FIELD_TYPES}`);
  check(bi(f.label), `${where}: label en+hi`, `${where}: label needs en and hi`);
  if (f.help) check(bi(f.help), `${where}: help en+hi`, `${where}: help needs en and hi`);
  if (f.example) check(bi(f.example), `${where}: example en+hi`, `${where}: example needs en and hi`);
  check(typeof f.required === "boolean", `${where}: required is true/false`, `${where}: required must be true or false`);
  if (f.type === "choice") check(Array.isArray(f.options) && f.options.length > 0, `${where}: options listed`, `${where}: a choice field needs options`);
  if (f.maxLength !== undefined) check(Number.isInteger(f.maxLength) && f.maxLength >= 1 && f.maxLength <= 2000, `${where}: maxLength ok`, `${where}: maxLength must be 1..2000`);
  const allowed = ["key", "type", "label", "help", "example", "required", "checklistLine", "maxLength", "options", "min", "max"];
  const unk = Object.keys(f).filter((k) => !allowed.includes(k));
  check(!unk.length, `${where}: no unknown properties`, `${where}: unknown properties [${unk}]`);
}
check(fields.some((f) => f.key === "title"), 'a field named "title" exists (REQUIRED by the escape test)', 'there must be a field with key "title" and the page must show it');
check(Object.entries(m.features ?? {}).every(([k, v]) => FEATURES.includes(k) && typeof v === "boolean"), "features known", `features must be among ${FEATURES} with true/false`);
const media = m.media ?? {};
check(Number.isInteger(media.photoMin) && Number.isInteger(media.photoMax) && media.photoMin >= 0 && media.photoMax <= 30 && media.photoMin <= media.photoMax, "media photoMin/photoMax ok (max 30)", "media.photoMin/photoMax: whole numbers, photoMin <= photoMax <= 30");
check(Array.isArray(media.musicTracks), "media.musicTracks is a list", "media.musicTracks must be a list (can be empty)");

// ---------- 2. pricing ----------
console.log("\n2. pricing.json");
const p = readJson(join(dir, "pricing.json"));
check(Array.isArray(p.options) && p.options.length >= 1 && p.options.every((o) => typeof o.label === "string" && Number.isInteger(o.days) && o.days >= 1 && Number.isInteger(o.price) && o.price >= 0), "options ok", "pricing.options: at least one {label, days (whole >=1), price (whole >=0)}");
check(Array.isArray(p.addons), "addons is a list", "pricing.addons must be a list (can be empty)");

// ---------- 3. fixtures ----------
console.log("\n3. fixtures (demo data)");
const validateData = (data) => {
  const errs = [];
  const keys = new Set(fields.map((f) => f.key));
  for (const k of Object.keys(data)) if (!keys.has(k)) errs.push(`unknown key "${k}"`);
  for (const f of fields) {
    const v = data[f.key];
    if (v === undefined) {
      if (f.required) errs.push(`${f.key}: missing (required)`);
      continue;
    }
    const s = typeof v === "string";
    if (f.type === "text" && !(s && v.length >= 1 && v.length <= (f.maxLength ?? 80))) errs.push(`${f.key}: text 1..${f.maxLength ?? 80} characters`);
    if (f.type === "textarea" && !(s && v.length >= 1 && v.length <= (f.maxLength ?? 600))) errs.push(`${f.key}: text 1..${f.maxLength ?? 600} characters`);
    if (f.type === "date") {
      const d = s && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null;
      if (!d || Number.isNaN(d.getTime()) || !d.toISOString().startsWith(v)) errs.push(`${f.key}: must be a real date like 2027-03-14`);
    }
    if (f.type === "time" && !(s && /^([01]\d|2[0-3]):[0-5]\d$/.test(v))) errs.push(`${f.key}: time like 17:30`);
    if (f.type === "choice" && !(s && (f.options ?? []).includes(v))) errs.push(`${f.key}: must be one of ${f.options}`);
    if (f.type === "photo" && !(s && UUID.test(v))) errs.push(`${f.key}: must be a uuid`);
    if (f.type === "photos") {
      const mn = typeof f.min === "number" ? f.min : media.photoMin;
      const mx = Math.min(typeof f.max === "number" ? f.max : media.photoMax, 30);
      if (!(Array.isArray(v) && v.every((x) => typeof x === "string" && UUID.test(x)) && v.length >= (f.required ? Math.max(mn, 1) : 0) && v.length <= mx)) errs.push(`${f.key}: list of uuids, ${mn}..${mx} items`);
    }
    if (f.type === "music" && !(s && (media.musicTracks ?? []).includes(v))) errs.push(`${f.key}: must be one of musicTracks ${media.musicTracks}`);
  }
  return errs;
};
const fixtures = {};
for (const lang of ["en", "hi"]) {
  fixtures[lang] = readJson(join(dir, `fixtures/${lang}.json`));
  const errs = validateData(fixtures[lang]);
  check(!errs.length, `fixtures/${lang}.json is valid`, `fixtures/${lang}.json: ${errs.join("; ")}`);
}

// ---------- 7 (source rules) ----------
console.log("\n7. source rules (render.ts / template.js)");
for (const f of ["render.ts", "template.js"]) {
  const src = readFileSync(join(dir, f), "utf8");
  check(!/from\s+["']\.\.\//.test(src), `${f}: no ../ imports`, `${f}: must not import from ../`);
  check(!/templates\/(?!ref-test)/.test(src), `${f}: no "templates/" path text`, `${f}: contains the text "templates/" (not allowed, even in comments)`);
  const imports = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((x) => x[1]);
  check(imports.every((i) => i === "@utsav/shared" || i.startsWith("./")), `${f}: imports only @utsav/shared or ./`, `${f}: imports not allowed: ${imports.filter((i) => i !== "@utsav/shared" && !i.startsWith("./"))}`);
  const w = src.match(/\b(fetch|XMLHttpRequest|node:fs|readFile)\b/);
  check(!w, `${f}: no network/file words`, `${f}: contains the forbidden word "${w?.[0]}" (even in a comment)`);
}

// ---------- render ----------
console.log("\n4-6. render and customer-site rules");
const work = join(tmpdir(), `utsav-check-${Date.now()}`);
mkdirSync(work, { recursive: true });
const shim = join(work, "shared-shim.mjs");
writeFileSync(shim, `const MAP={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};
export function escapeHtml(v){return String(v??"").replace(/[&<>"']/g,c=>MAP[c]);}
export function escapeAttr(v){return escapeHtml(v).replace(/\`/g,"&#96;");}
`);
const out = join(work, "render.mjs");
try {
  await esbuild.build({ entryPoints: [join(dir, "render.ts")], bundle: true, platform: "node", format: "esm", outfile: out, logLevel: "silent", alias: { "@utsav/shared": shim } });
} catch (e) {
  bad(`render.ts does not compile: ${String(e.message ?? e).split("\n")[0]}`);
  process.exit(1);
}
const { render } = await import(pathToFileURL(out).href);
const uuids = (obj) => JSON.stringify(obj).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
const fakeMedia = (data) => Object.fromEntries([...new Set(uuids(data))].map((id) => [id, { displayPath: `m/${id}-display.webp`, thumbPath: `m/${id}-thumb.webp`, alt: "photo", width: 1200, height: 800 }]));
const previewDir = resolve("preview");
rmSync(previewDir, { recursive: true, force: true });
mkdirSync(join(previewDir, "_t", m.slug, m.version), { recursive: true });
for (const f of ["template.css", "template.js"]) copyFileSync(join(dir, f), join(previewDir, "_t", m.slug, m.version, f));
if (existsSync(join(dir, "assets"))) {
  const walk = (a, b) => {
    mkdirSync(b, { recursive: true });
    for (const e of readdirSync(a, { withFileTypes: true })) e.isDirectory() ? walk(join(a, e.name), join(b, e.name)) : copyFileSync(join(a, e.name), join(b, e.name));
  };
  walk(join(dir, "assets"), join(previewDir, "_t", m.slug, m.version, "assets"));
}
for (const lang of ["en", "hi"]) {
  const data = fixtures[lang];
  const input = { data, media: fakeMedia(data), lang, ctx: { siteId: "check", buildTime: "2026-01-01T00:00:00Z", templateVersion: m.version } };
  let a, b;
  try {
    a = render(input);
    b = render(input);
  } catch (e) {
    bad(`${lang}: render() threw: ${e.message}`);
    continue;
  }
  const html = a["index.html"];
  check(typeof html === "string", `${lang}: render returns index.html`, `${lang}: render() must return {"index.html": "..."}`);
  if (typeof html !== "string") continue;
  check(JSON.stringify(a) === JSON.stringify(b), `${lang}: same input gives same output`, `${lang}: output differs between two runs (do not use Date.now/Math.random in render)`);
  check(html.includes(`<html lang="${lang}">`), `${lang}: <html lang="${lang}">`, `${lang}: the page must start with <html lang="${lang}">`);
  try {
    render({ ...input, media: {} });
    ok(`${lang}: also renders with NO photos (like the showroom demo)`);
  } catch (e) {
    bad(`${lang}: render() throws when there are no photos: ${e.message}`);
  }
  check(!/https?:\/\//.test(html), `${lang}: no http(s):// address`, `${lang}: the page contains an http(s):// address (also inside inline SVG xmlns: remove it)`);
  check(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `${lang}: no inline script`, `${lang}: inline <script> found. Use <script src=...> with template.js`);
  check(!/\sstyle\s*=/i.test(html), `${lang}: no style="..." attribute`, `${lang}: a style="..." attribute found. Use classes in template.css`);
  check(!/\son[a-z]+\s*=/i.test(html), `${lang}: no onclick/onload... attributes`, `${lang}: an on...= attribute found. Use addEventListener in template.js`);
  check(Buffer.byteLength(html) <= 60 * 1024, `${lang}: HTML size ${Math.round(Buffer.byteLength(html) / 1024)} KB (max 60)`, `${lang}: HTML is over 60 KB`);
  writeFileSync(join(previewDir, `${lang}.html`), html);
}
const cssJs = statSync(join(dir, "template.css")).size + statSync(join(dir, "template.js")).size;
check(cssJs <= 100 * 1024, `css + js = ${Math.round(cssJs / 1024)} KB (max 100)`, `css + js is over 100 KB`);
// hostile text
const hostile = `<script>alert(1)</script>"'`;
try {
  const hd = { ...fixtures.en, title: hostile };
  const o = render({ data: hd, media: fakeMedia(hd), lang: "en", ctx: { siteId: "check", buildTime: "2026-01-01T00:00:00Z", templateVersion: m.version } })["index.html"];
  check(!o.includes("<script>alert(1)") && o.includes("&lt;script&gt;"), "hostile text in title is escaped (and title is shown)", "hostile text in `title` is NOT escaped or title is not shown on the page");
} catch (e) {
  bad(`hostile text test: render threw: ${e.message}`);
}
rmSync(work, { recursive: true, force: true });

// ---------- 8. new occasion (only if shipped) and homepage screen photo ----------
console.log("\n8. occasion and homepage screen photo");
for (const c of shippedCats) {
  const cdir = join(ROOT, "categories", c);
  let cj;
  try {
    cj = readJson(join(cdir, "category.json"));
  } catch (e) {
    bad(`categories/${c}/category.json is not valid JSON: ${e.message}`);
    continue;
  }
  const KEYS = ["slug", "name", "intro", "sortOrder", "coverImage", "status"];
  const ex = Object.keys(cj).filter((k) => !KEYS.includes(k));
  const lk = KEYS.filter((k) => !(k in cj));
  check(!ex.length && !lk.length, `categories/${c}: keys are exactly the allowed ones`, `categories/${c}/category.json keys wrong. Extra: [${ex}] Missing: [${lk}]`);
  check(cj.slug === c && SLUG.test(c), `categories/${c}: slug equals folder name`, `categories/${c}: "slug" must equal the folder name and be lowercase-with-dashes`);
  check(bi(cj.name) && bi(cj.intro), `categories/${c}: name and intro have en and hi`, `categories/${c}: name and intro need non-empty en and hi`);
  check(Number.isInteger(cj.sortOrder) && cj.sortOrder >= 1, `categories/${c}: sortOrder ${cj.sortOrder}`, `categories/${c}: sortOrder must be a whole number >= 1 (the order on the site)`);
  check(cj.status === "active" || cj.status === "hidden", `categories/${c}: status ${cj.status}`, `categories/${c}: status must be "active" or "hidden"`);
  check(typeof cj.coverImage === "string" && /\.(webp|jpe?g|png)$/i.test(cj.coverImage) && existsSync(join(cdir, cj.coverImage)), `categories/${c}: cover image file exists (${cj.coverImage})`, `categories/${c}: coverImage "${cj.coverImage}" is missing in the folder`);
}
if (!shippedCats.length) console.log("  (no new occasion shipped: using an existing one)");

// Homepage slideshow picture: screens/<slug>.jpg next to templates/, 16:9 (best 1600x900). Not required, but the homepage looks plainer without it.
const shot = ["jpg", "jpeg", "png", "webp"].map((x) => join(ROOT, "screens", `${m.slug}.${x}`)).find((f) => existsSync(f));
if (!shot) {
  console.log(`  WARN  no homepage screen photo. Add screens/${m.slug}.jpg (16:9, 1600x900). Without it the homepage slideshow shows a simpler design for this template.`);
} else {
  const b = readFileSync(shot);
  let w = 0, h = 0;
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) { w = b.readUInt32BE(16); h = b.readUInt32BE(20); }
  else if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) { i++; continue; }
      const mk = b[i + 1], len = b.readUInt16BE(i + 2);
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) { h = b.readUInt16BE(i + 5); w = b.readUInt16BE(i + 7); break; }
      i += 2 + len;
    }
  }
  if (w && h) {
    const r = w / h;
    check(Math.abs(r - 16 / 9) < 0.03 && w >= 1280, `screen photo ${w}x${h} is about 16:9`, `screen photo is ${w}x${h}. It must be 16:9 (best 1600x900, at least 1280 wide)`);
  } else ok("screen photo found (size not checked for this format)");
  check(b.length <= 400 * 1024, `screen photo size ${Math.round(b.length / 1024)} KB (max 400)`, `screen photo is ${Math.round(b.length / 1024)} KB. Keep it under 400 KB (compress it) so the homepage stays fast`);
}

console.log(fails ? `\n${fails} problem(s). Fix them and run again.\n` : `\nALL CHECKS PASSED. Preview written to: ${previewDir}\nOpen it:  npx serve preview   then visit /en.html and /hi.html\n(The customer page loads CSS/JS from /_t/<slug>/<version>/ which is already copied there.)\n`);
process.exit(fails ? 1 : 0);
