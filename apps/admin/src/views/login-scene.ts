/**
 * The sign-in page's hand-drawn 2D ink-wash siege (pure SVG + CSS keyframes, no images, no script,
 * no style="" attributes, so the strict CSP stays as it is). One 14 second loop:
 *   0 - 3.5s   an army marches in, the first wave hits the fortress gate (it holds)
 *   3 - 7.5s   second wave, a fire-breathing dragon, camera zooms in, cracks spread
 *   7.5 - 9.2s the crest heals every crack, a golden dome knocks everyone back
 *   9.2 - 14s  camera zooms out, flaming arrows wipe the invaders out, the scene resets
 * Where an element sits in the still picture (reduced motion) is its normal position; the animations
 * only move it away from there and back, so "no animation" shows a finished, crisp composition.
 */

const LOOP = 14;

/** A tiny deterministic wobble so the drawn lines do not look machine-made. */
const wob = (i: number, n: number): number => Math.sin(i * 12.9898 + n * 78.233) * 0.5 + 0.5;

const helmet = (plume = false): string =>
  `<path d="M-5.6 -42.5 Q0 -52 5.6 -42.5 Z"/>${plume ? `<path class="gold" d="M-1 -50 Q-7 -60 -13 -52 Q-6 -52 -1 -46Z"/>` : ""}`;

const body = (): string =>
  `<circle cx="0" cy="-40" r="5"/><path d="M-6.5 -35 L6.5 -35 L7.5 -17 L-7.5 -17Z"/><path d="M-7 -17 L-9 0 L-3.5 0 L0 -12 L3.5 0 L9 0 L7 -17Z"/>`;

function soldier(
  x: number,
  kind: "spear" | "axe" | "shield" | "banner" | "champion",
  phase: 0 | 1 | 2,
): string {
  const d = `d${phase}`;
  let gear = "";
  let scale = 1;
  if (kind === "spear")
    gear = `<g class="thrust ${d}"><path class="line" d="M3 -27 H34"/><path d="M34 -30.5 L45 -27 L34 -23.5Z"/></g>`;
  else if (kind === "axe" || kind === "champion") {
    if (kind === "champion") scale = 1.3;
    gear = `<g class="swing ${d}"><path class="line" d="M4 -30 L15 -62"/><path d="M11 -66 Q27 -68 22 -51 Q16 -55 11 -66Z"/></g>`;
  } else if (kind === "shield")
    gear = `<path d="M7 -35 L19 -32 L19 -17 Q13 -9 7 -17Z"/><g class="swing short ${d}"><path class="line" d="M4 -28 L13 -52"/><path d="M10 -55 Q22 -56 19 -44 Q14 -47 10 -55Z"/></g>`;
  else
    gear = `<path class="line" d="M5 -30 V-92"/><g class="flutter ${d}"><path class="flag" d="M5 -92 Q20 -99 37 -90 Q27 -83 37 -76 Q21 -83 5 -75Z"/></g>`;
  const tf = scale === 1 ? `translate(${x} 300)` : `translate(${x} 300) scale(${scale})`;
  return `<g transform="${tf}">${body()}${helmet(kind === "banner" || kind === "champion")}${gear}</g>`;
}

function horizonArmy(): string {
  let s = "";
  for (let i = 0; i < 74; i++) {
    const x = 8 + i * 5.9 + wob(i, 1) * 3;
    const h = 38 + wob(i, 2) * 30;
    const y = 296 - wob(i, 3) * 4;
    s += `<path class="line" d="M${x.toFixed(1)} ${y.toFixed(1)} V${(y - h).toFixed(1)}"/><path d="M${(x - 2).toFixed(1)} ${(y - h + 5).toFixed(1)} L${x.toFixed(1)} ${(y - h - 6).toFixed(1)} L${(x + 2).toFixed(1)} ${(y - h + 5).toFixed(1)}Z"/>`;
    s += `<circle cx="${x.toFixed(1)}" cy="${(y - 14).toFixed(1)}" r="3.4"/>`;
    if (i % 11 === 5)
      s += `<path class="flag" d="M${x.toFixed(1)} ${(y - h).toFixed(1)} q14 -5 24 2 q-9 5 0 11 q-12 -6 -24 -2Z"/>`;
  }
  return s;
}

function fortress(): string {
  const cren = (x0: number, x1: number, y: number) => {
    let d = "";
    for (let x = x0; x < x1; x += 14) d += `M${x} ${y} v-8 h8 v8Z`;
    return `<path d="${d}"/>`;
  };
  return `<g class="wall">
<rect x="478" y="150" width="162" height="150"/>${cren(478, 640, 150)}
<rect x="466" y="108" width="48" height="192"/>${cren(466, 514, 108)}
<rect x="594" y="108" width="46" height="192"/>${cren(594, 640, 108)}
<path class="slit" d="M486 140 v18 M502 140 v18 M610 140 v18 M624 140 v18"/>
<path class="door" d="M524 300 V242 Q555 202 586 242 V300Z"/>
<path class="woodline" d="M555 214 V300 M538 232 V300 M572 232 V300"/>
<path class="goldline" d="M524 300 V242 Q555 202 586 242 V300"/>
<circle class="goldfill" cx="545" cy="268" r="2.2"/><circle class="goldfill" cx="565" cy="268" r="2.2"/>
<path class="goldfill" d="M555 160 L572 168 V186 Q555 202 538 186 V168Z"/>
<path class="flame" d="M555 166 Q563 178 555 192 Q547 178 555 166Z"/>
</g>
<g class="archers"><g transform="translate(490 108) scale(.62)">${body()}${helmet()}<path class="line" d="M10 -44 Q22 -30 10 -14"/></g>
<g transform="translate(620 108) scale(.62)">${body()}${helmet()}<path class="line" d="M10 -44 Q22 -30 10 -14"/></g>
<g transform="translate(538 150) scale(.55)">${body()}${helmet()}</g><g transform="translate(578 150) scale(.55)">${body()}${helmet()}</g></g>`;
}

const CRACKS = [
  "M541 226 L546 240 L538 252 L548 266 L541 282 L544 300",
  "M569 224 L563 238 L572 250 L564 264 L571 280 L567 300",
  "M555 214 L558 232 L551 246 L559 258 L553 272",
];

function dragon(): string {
  return `<g transform="translate(300 70)"><g class="dragon"><g class="boil">
<g class="wing far"><path d="M-8 -8 Q-22 -58 -62 -76 Q-44 -46 -48 -14 Q-34 -40 -24 -32 Q-22 -18 -8 -8Z"/></g>
<path d="M-46 4 Q-20 -14 12 -8 L30 -14 Q40 -22 52 -14 L58 -6 L40 -2 Q20 14 -10 10 Q-34 10 -66 30 Q-52 12 -46 4Z"/>
<path d="M30 -14 L50 -26 L46 -12Z M40 -16 L58 -22 L52 -10Z"/>
<path d="M34 -14 Q48 -26 62 -14 L68 -8 L58 -4Z"/><circle class="goldfill" cx="46" cy="-14" r="1.8"/>
<g class="wing"><path d="M-8 -8 Q-30 -62 -78 -72 Q-52 -44 -54 -14 Q-38 -42 -26 -34 Q-24 -20 -8 -8Z"/></g>
</g></g></g>
<g class="fire"><path class="firebody" d="M364 60 C412 70 482 128 536 212 L562 238 C492 176 428 112 368 76Z"/>
<path class="firecore" d="M366 66 C410 76 470 128 524 210 L540 224 C480 168 420 110 368 72Z"/></g>`;
}

function arrows(): { svg: string; css: string } {
  let svg = "";
  let css = "";
  const n = 44;
  for (let i = 0; i < n; i++) {
    const sx = 486 + wob(i, 4) * 150;
    const sy = 114 + wob(i, 5) * 36;
    const ex = 30 + wob(i, 6) * 400;
    const ey = 296 + wob(i, 7) * 4;
    const dx = ex - sx;
    const dy = ey - sy;
    const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    const dist = Math.hypot(dx, dy);
    svg += `<g transform="translate(${sx.toFixed(1)} ${sy.toFixed(1)}) rotate(${ang.toFixed(1)})"><g class="arrow ar${i}"><path class="line" d="M-16 0 H8"/><path d="M8 -2.4 L14 0 L8 2.4Z"/><path class="firetip" d="M-16 0 Q-22 -4 -28 0 Q-22 4 -16 0Z"/></g></g>`;
    css += `.ar${i}{--d:${dist.toFixed(0)}px;animation-delay:${(-(LOOP - (0.02 + wob(i, 10) * 1.0))).toFixed(2)}s}`;
  }
  let dust = "";
  for (let i = 0; i < 12; i++) {
    const x = 50 + i * 34 + wob(i, 8) * 10;
    dust += `<circle class="dust du${i}" cx="${x.toFixed(1)}" cy="296" r="${(9 + wob(i, 9) * 8).toFixed(1)}"/>`;
    css += `.du${i}{transform-origin:${x.toFixed(1)}px 296px;animation-delay:${(-(LOOP - (0.3 + i * 0.07))).toFixed(2)}s}`;
  }
  return { svg: `<g class="arrows">${svg}</g><g class="dusts">${dust}</g>`, css };
}

const ARR = arrows();

export const SCENE_SVG = `<svg class="scene" viewBox="0 0 640 384" role="img" aria-label="Ink-wash illustration: the Utsav fortress gate holds against an invading army" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f8d7dc" stop-opacity=".85"/><stop offset=".55" stop-color="#fbf1f0" stop-opacity=".55"/><stop offset="1" stop-color="#e9a5b3" stop-opacity=".25"/></linearGradient>
<linearGradient id="earth" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a1118" stop-opacity=".5"/><stop offset="1" stop-color="#240509" stop-opacity=".12"/></linearGradient>
<linearGradient id="fireg" gradientUnits="userSpaceOnUse" x1="364" y1="60" x2="560" y2="238"><stop offset="0" stop-color="#ffe59e"/><stop offset=".45" stop-color="#d8a556"/><stop offset="1" stop-color="#b3202c"/></linearGradient>
<radialGradient id="domeg" cx=".5" cy=".5" r=".5"><stop offset=".55" stop-color="#ffe59e" stop-opacity="0"/><stop offset=".9" stop-color="#ffe59e" stop-opacity=".55"/><stop offset="1" stop-color="#d8a556" stop-opacity=".9"/></radialGradient>
</defs>
<rect width="640" height="384" fill="url(#sky)"/>
<circle class="sun" cx="150" cy="82" r="30"/>
<path class="hills" d="M0 270 Q70 214 150 250 T300 238 T470 252 T640 226 V300 H0Z"/>
<rect y="300" width="640" height="84" fill="url(#earth)"/>
<g class="cam"><g class="shake">
<g class="boil"><path class="ground" d="M0 301 Q80 297 160 301 T320 300 T480 302 T640 300"/></g>
<g class="ink army hz"><g class="boil">${horizonArmy()}</g></g>
<g class="ink army w2"><g class="boil">${soldier(300, "shield", 1)}${soldier(334, "axe", 2)}${soldier(362, "shield", 0)}${soldier(388, "axe", 1)}</g></g>
<g class="ink army w1"><g class="boil">${soldier(404, "banner", 0)}${soldier(428, "spear", 1)}${soldier(450, "spear", 2)}${soldier(474, "champion", 0)}</g></g>
<g class="ink keep"><g class="boil">${fortress()}</g>
<g class="cracks">${CRACKS.map((d) => `<path class="crack" pathLength="1" d="${d}"/>`).join("")}</g></g>
<path class="heal" d="M524 300 V242 Q555 202 586 242 V300Z"/>
<g class="ink">${dragon()}</g>
${ARR.svg}
<circle class="dome" cx="555" cy="250" r="150"/><circle class="ring" cx="555" cy="250" r="150"/>
</g></g>
<rect class="flash" width="640" height="384"/>
</svg>`;

export const SCENE_CSS = `
.stage{position:relative;width:100%;aspect-ratio:5/3;border-radius:14px;overflow:hidden;border:1px solid rgba(74,17,24,.18);background:linear-gradient(180deg,rgba(248,215,220,.55),rgba(251,241,240,.2));box-shadow:inset 0 0 40px rgba(74,17,24,.12)}
.scene{display:block;width:100%;height:100%;overflow:hidden}
.ink,.ink path,.ink circle,.ink rect{fill:#1f0408;stroke:none}
.ink .line,.ground{fill:none;stroke:#1f0408;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.ground{stroke-width:3}
.ink .gold,.ink .goldfill{fill:#d8a556}
.ink .goldline{fill:none;stroke:#d8a556;stroke-width:2.2}
.ink .flag{fill:#4a1118;stroke:#d8a556;stroke-width:1}
.ink .flame{fill:#4a1118}
.ink .wall{fill:#3a0d14;stroke:#1f0408;stroke-width:1.5}
.ink .wall path{fill:#3a0d14}
.ink .wall .slit{fill:none;stroke:#1f0408;stroke-width:3}
.ink .wall .door{fill:#1f0408}
.ink .wall .woodline{fill:none;stroke:#4a1118;stroke-width:1.6}
.ink .wall .goldline{fill:none;stroke:#d8a556}
.ink .wall .goldfill{fill:#d8a556}
.ink .wall .flame{fill:#4a1118}
.sun{fill:#ffe59e;opacity:.5}
.hills{fill:#4a1118;opacity:.1}
.army.hz{opacity:.42}
.ink .crack{fill:none;stroke:#ffe59e;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:.45}
.heal{fill:#ffe59e;opacity:0}
.dome{fill:url(#domeg);opacity:0;transform-origin:555px 250px;transform:scale(.05)}
.ring{fill:none;stroke:#ffe59e;stroke-width:3;opacity:0;transform-origin:555px 250px;transform:scale(.05)}
.flash{fill:#fff3c4;opacity:0}
.fire{opacity:1;transform-origin:364px 66px}
.ink .firebody{fill:url(#fireg)}
.ink .firecore{fill:#fff3c4;opacity:.7}
.dragon .wing{transform-origin:-8px -8px}
.arrow{opacity:0;transform:translateX(0)}
.arrow .line{fill:none;stroke:#1f0408;stroke-width:2}
.arrow path{fill:#1f0408}
.arrow .firetip{fill:#d8a556}
.dust{fill:#1f0408;opacity:0}
.cam{transform-origin:470px 230px}

.boil{animation:boil .25s steps(1,end) infinite}
.swing{transform-origin:4px -30px;animation:swing .9s steps(3) infinite alternate}
.swing.short{animation-duration:.7s}
.thrust{animation:thrust .7s steps(3) infinite alternate}
.flutter{transform-origin:5px -90px;animation:flutter .5s steps(3) infinite alternate}
.d1{animation-delay:-.25s}.d2{animation-delay:-.5s}
.dragon .wing{animation:flap .5s steps(2) infinite alternate}
.dragon .wing.far{animation-delay:-.2s}
.fire{animation:fire ${LOOP}s linear infinite}
.fire .firebody{animation:flick .35s steps(3) infinite alternate;transform-origin:364px 66px}
.army.hz{animation:hz ${LOOP}s linear infinite}
.army.w1{animation:w1 ${LOOP}s linear infinite}
.army.w2{animation:w2 ${LOOP}s linear infinite}
.dragon{animation:dragon ${LOOP}s linear infinite}
.cam{animation:cam ${LOOP}s ease-in-out infinite}
.shake{animation:shake ${LOOP}s steps(1,end) infinite}
.crack{animation:crack ${LOOP}s linear infinite}
.heal{animation:heal ${LOOP}s linear infinite}
.dome{animation:dome ${LOOP}s linear infinite}
.ring{animation:ring ${LOOP}s linear infinite}
.flash{animation:flash ${LOOP}s steps(1,end) infinite}
.arrow{animation:arrow ${LOOP}s linear infinite}
.dust{animation:dust ${LOOP}s linear infinite}
${ARR.css}

@keyframes boil{0%{transform:translate(0,0) rotate(0)}34%{transform:translate(.7px,-.5px) rotate(.12deg)}67%{transform:translate(-.6px,.6px) rotate(-.1deg)}}
@keyframes swing{from{transform:rotate(-62deg)}to{transform:rotate(42deg)}}
@keyframes thrust{from{transform:translateX(-5px)}to{transform:translateX(7px)}}
@keyframes flutter{from{transform:skewY(-7deg) scaleX(1)}to{transform:skewY(8deg) scaleX(.9)}}
@keyframes flap{from{transform:rotate(-16deg)}to{transform:rotate(20deg)}}
@keyframes flick{from{transform:scale(1,1)}to{transform:scale(1.05,1.14)}}
@keyframes hz{0%{transform:translateX(-420px);opacity:0}1%{transform:translateX(-420px);opacity:.42}25%{transform:translateX(0)}64%{transform:translateX(0);opacity:.42}74%{opacity:0}100%{transform:translateX(-420px);opacity:0}}
@keyframes w1{0%{transform:translateX(-340px);opacity:0}1.5%{transform:translateX(-340px);opacity:1}24%{transform:translateX(0)}53%{transform:translateX(0);opacity:1}56%{transform:translateX(-50px)}67%{transform:translateX(-50px);opacity:1}75%{transform:translateX(-50px);opacity:0}100%{transform:translateX(-340px);opacity:0}}
@keyframes w2{0%{transform:translateX(-340px);opacity:0}15%{transform:translateX(-340px);opacity:1}42%{transform:translateX(0)}53%{transform:translateX(0);opacity:1}56%{transform:translateX(-56px)}67%{transform:translateX(-56px);opacity:1}76%{transform:translateX(-56px);opacity:0}100%{transform:translateX(-340px);opacity:0}}
@keyframes dragon{0%{transform:translate(-430px,-40px);opacity:0}17%{transform:translate(-430px,-40px);opacity:1}36%{transform:translate(0,0)}52%{transform:translate(0,-4px);opacity:1}55%{transform:translate(-70px,-30px);opacity:1}63%{transform:translate(-330px,-120px);opacity:0}100%{transform:translate(-430px,-40px);opacity:0}}
@keyframes fire{0%,37%{opacity:0}38%{opacity:1}51%{opacity:1}53%,100%{opacity:0}}
@keyframes cam{0%,20%{transform:scale(1)}40%{transform:scale(1.15)}53%{transform:scale(1.15)}66%,100%{transform:scale(1)}}
@keyframes shake{0%,39%{transform:translate(0,0)}41%{transform:translate(2px,1px)}43%{transform:translate(-2px,-1px)}45%{transform:translate(1px,2px)}47%{transform:translate(-2px,0)}49%{transform:translate(2px,-1px)}51%{transform:translate(-1px,1px)}53%,100%{transform:translate(0,0)}}
@keyframes crack{0%,25%{stroke-dashoffset:1;opacity:1}40%{stroke-dashoffset:.78;opacity:1}52%{stroke-dashoffset:.45;opacity:1}54%{stroke-dashoffset:.45;opacity:1}56%{stroke-dashoffset:.45;opacity:0}57%,100%{stroke-dashoffset:1;opacity:0}}
@keyframes heal{0%,53%{opacity:0}55%{opacity:.85}60%{opacity:.25}64%,100%{opacity:0}}
@keyframes dome{0%,53%{transform:scale(.05);opacity:0}54%{opacity:1}60%{transform:scale(1);opacity:.9}67%{transform:scale(1.08);opacity:0}100%{transform:scale(.05);opacity:0}}
@keyframes ring{0%,53%{transform:scale(.05);opacity:0}54%{opacity:1}63%{transform:scale(1.5);opacity:0}100%{transform:scale(.05);opacity:0}}
@keyframes flash{0%,40%{opacity:0}41%{opacity:.5}42%{opacity:0}46%{opacity:0}47%{opacity:.4}48%{opacity:0}53%{opacity:0}54%{opacity:.6}55%,100%{opacity:0}}
@keyframes arrow{0%,66%{transform:translateX(0);opacity:0}67%{transform:translateX(0);opacity:1}75%{transform:translateX(var(--d));opacity:1}76%,100%{transform:translateX(var(--d));opacity:0}}
@keyframes dust{0%,68%{transform:scale(.2);opacity:0}72%{transform:scale(1);opacity:.55}82%{transform:scale(1.9);opacity:0}100%{transform:scale(.2);opacity:0}}

@media (prefers-reduced-motion:reduce){
.stage *{animation:none !important}
}
`;
