// Makes the card slideshow pictures for the Showroom from each template's own demo.
//   node tools/make-previews.mjs <slug> [<slug> ...]      (needs: npm i esbuild playwright, and a Chromium)
// Output: apps/showroom/public/previews/<slug>/1.jpg .. 4.jpg
// To use your OWN pictures/GIFs instead, put them in templates/<slug>/previews/ (they win over these).
import { chromium } from "playwright";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const work = process.env.PREVIEW_WORK ?? join(root, ".preview-work");
mkdirSync(work, { recursive: true });
const b = await chromium.launch();
for (const slug of process.argv.slice(2)) {
  execFileSync("node", [join(root, "tools/check-template.mjs"), join(root, "templates", slug)], { cwd: work, stdio: "ignore" });
  const dir = join(work, "preview");
  // Sample photo for every photo id the demo uses (placeholder pictures; the real demo has none).
  execFileSync("python3", ["-c", `
from PIL import Image, ImageDraw
import glob,re,json,os
d=${JSON.stringify(dir)}
ids=set(re.findall(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',open(${JSON.stringify(join(root, "templates", slug, "fixtures/en.json"))}).read()))
os.makedirs(d+'/m',exist_ok=True)
for i in ids:
    im=Image.new('RGB',(1200,800)); px=im.load()
    for y in range(800):
        for x in range(1200):
            px[x,y]=(int(255-90*x/1200),int(170+40*y/800),int(190+50*x/1200))
    dr=ImageDraw.Draw(im); dr.ellipse((820,90,1060,330),fill=(255,236,170)); dr.polygon([(0,800),(420,360),(820,800)],fill=(120,170,150)); dr.polygon([(380,800),(800,440),(1200,800)],fill=(90,140,130))
    for k in ('display','thumb'): im.save(f'{d}/m/{i}-{k}.webp','WEBP',quality=80)
`]);
  const srv = spawn("python3", ["-m", "http.server", "8766", "-d", dir], { stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 800));
  const out = join(root, "apps/showroom/public/previews", slug);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const p = await b.newPage({ viewport: { width: 390, height: 700 }, deviceScaleFactor: 1 });
  await p.goto("http://localhost:8766/en.html");
  await p.waitForTimeout(1200);
  const shot = (n) => p.screenshot({ path: join(out, `${n}.jpg`), type: "jpeg", quality: 78 });
  await shot(1);
  const open = await p.$("#open, #start-btn, #enter, .open-btn");
  if (open) { await open.click(); await p.waitForTimeout(2600); }
  await shot(2);
  for (const [n, y] of [[3, 650], [4, 1350]]) {
    await p.evaluate((yy) => window.scrollTo(0, yy), y);
    await p.waitForTimeout(1400);
    await shot(n);
  }
  await p.close();
  srv.kill();
}
await b.close();
