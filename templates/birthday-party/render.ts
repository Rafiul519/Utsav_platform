import { escapeAttr, escapeHtml } from "@utsav/shared";

export interface RenderInput {
  data: Record<string, unknown>;
  /** Ready media keyed by media id, with paths inside the snapshot (for example m/<id>-display.webp). */
  media: Record<
    string,
    { displayPath: string; thumbPath: string; alt: string; width: number; height: number }
  >;
  lang: "en" | "hi";
  ctx: { siteId: string; buildTime: string; templateVersion: string };
}

type Words = Record<
  | "kicker"
  | "gateKicker"
  | "open"
  | "noteTitle"
  | "countTitle"
  | "d"
  | "h"
  | "m"
  | "s"
  | "today"
  | "past"
  | "wishTitle"
  | "wishBtn"
  | "wished"
  | "whenTitle"
  | "where"
  | "from"
  | "galleryTitle"
  | "musicOn"
  | "musicOff"
  | "close"
  | "heroAlt",
  string
>;

const WORDS: Record<"en" | "hi", Words> = {
  en: {
    kicker: "Happy Birthday",
    gateKicker: "A little surprise for",
    open: "Tap to open",
    noteTitle: "A note for you",
    countTitle: "Counting down to the party",
    d: "Days",
    h: "Hours",
    m: "Minutes",
    s: "Seconds",
    today: "It is party day! Let the fun begin.",
    past: "The party day has passed. We hope it was magical!",
    wishTitle: "Make a wish",
    wishBtn: "Blow the candles",
    wished: "Your wish is on its way. Happy Birthday!",
    whenTitle: "Save the date",
    where: "Where",
    from: "With love from",
    galleryTitle: "Sweet memories",
    musicOn: "Play music",
    musicOff: "Pause music",
    close: "Close",
    heroAlt: "Birthday photo",
  },
  hi: {
    kicker: "जन्मदिन मुबारक",
    gateKicker: "आपके लिए एक छोटा सा सरप्राइज़",
    open: "खोलने के लिए टैप करें",
    noteTitle: "आपके लिए संदेश",
    countTitle: "पार्टी में बाक़ी समय",
    d: "दिन",
    h: "घंटे",
    m: "मिनट",
    s: "सेकंड",
    today: "आज पार्टी का दिन है! मस्ती शुरू करते हैं।",
    past: "पार्टी का दिन बीत गया। उम्मीद है बहुत यादगार रहा!",
    wishTitle: "मन्नत माँगिए",
    wishBtn: "मोमबत्तियाँ बुझाइए",
    wished: "आपकी मन्नत पहुँच गई। जन्मदिन मुबारक!",
    whenTitle: "तारीख़ याद रखिए",
    where: "जगह",
    from: "प्यार के साथ",
    galleryTitle: "प्यारी यादें",
    musicOn: "संगीत चलाएँ",
    musicOff: "संगीत रोकें",
    close: "बंद करें",
    heroAlt: "जन्मदिन की फोटो",
  },
};

const MONTHS = {
  en: [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ],
  hi: [
    "जनवरी",
    "फ़रवरी",
    "मार्च",
    "अप्रैल",
    "मई",
    "जून",
    "जुलाई",
    "अगस्त",
    "सितंबर",
    "अक्टूबर",
    "नवंबर",
    "दिसंबर",
  ],
};
const DAYS = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  hi: ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"],
};

/** "2027-03-14" becomes "Sunday, 14 March 2027". Plain arithmetic, no clock and no locale, so the output never changes. */
function prettyDate(iso: string, lang: "en" | "hi"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return `${DAYS[lang][wd]}, ${d} ${MONTHS[lang][mo - 1]} ${y}`;
}

/** "17:30" becomes "5:30 PM". */
function prettyTime(t: string): string {
  const m = /^(\d{2}):(\d{2})$/.exec(t);
  if (!m) return t;
  const h = Number(m[1]);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** Bunting flags hung along a curved string. The numbers are fixed, so the picture is always identical. */
function bunting(): string {
  const flags: string[] = [];
  for (let i = 0; i < 11; i++) {
    const x = 18 + i * 36;
    const t = (x - 200) / 200;
    const y = 8 + 30 * (1 - t * t);
    flags.push(
      `<polygon class="f${i % 5}" points="${x - 14},${y.toFixed(1)} ${x + 14},${y.toFixed(1)} ${x},${(y + 34).toFixed(1)}"></polygon>`,
    );
  }
  return `<svg class="bunting" viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="string" d="M0 8 Q200 68 400 8" fill="none"></path>${flags.join("")}</svg>`;
}

const GIFT_SVG = `<svg class="gift" viewBox="0 0 120 120" aria-hidden="true" focusable="false"><g class="gift-lid"><rect class="g-lid" x="14" y="38" width="92" height="22" rx="4"></rect><rect class="g-rib" x="54" y="38" width="12" height="22"></rect><path class="g-bow" d="M60 38 C40 8 14 24 34 38 Z"></path><path class="g-bow" d="M60 38 C80 8 106 24 86 38 Z"></path></g><rect class="g-box" x="20" y="60" width="80" height="52" rx="4"></rect><rect class="g-rib" x="54" y="60" width="12" height="52"></rect></svg>`;

const CAKE_SVG = `<svg class="cake-svg" viewBox="0 0 240 200" aria-hidden="true" focusable="false">
<ellipse class="plate" cx="120" cy="186" rx="108" ry="10"></ellipse>
<rect class="tier-a" x="30" y="128" width="180" height="56" rx="10"></rect>
<path class="drip" d="M30 138 q15 18 30 0 q15 22 30 0 q15 18 30 0 q15 22 30 0 q15 18 30 0 q15 22 30 0 L210 128 L30 128 Z"></path>
<rect class="tier-b" x="62" y="88" width="116" height="42" rx="9"></rect>
<path class="drip-b" d="M62 96 q14 16 28 0 q14 20 28 0 q14 16 28 0 q14 20 32 0 L178 88 L62 88 Z"></path>
<g class="candles">
<rect class="candle c1" x="84" y="52" width="8" height="38" rx="2"></rect>
<rect class="candle c2" x="116" y="46" width="8" height="44" rx="2"></rect>
<rect class="candle c3" x="148" y="52" width="8" height="38" rx="2"></rect>
<path class="flame fl1" d="M88 50 C80 40 88 30 88 30 C88 30 96 40 88 50 Z"></path>
<path class="flame fl2" d="M120 44 C112 34 120 24 120 24 C120 24 128 34 120 44 Z"></path>
<path class="flame fl3" d="M152 50 C144 40 152 30 152 30 C152 30 160 40 152 50 Z"></path>
</g>
<circle class="dot d1" cx="62" cy="160" r="5"></circle>
<circle class="dot d2" cx="100" cy="164" r="5"></circle>
<circle class="dot d3" cx="140" cy="160" r="5"></circle>
<circle class="dot d4" cx="178" cy="164" r="5"></circle>
</svg>`;

/**
 * Pure function: same input always gives the same output.
 * No clock, no random numbers, no network. All customer text goes through escapeHtml / escapeAttr.
 * No inline script, no style attribute, no http address: the customer-site rules forbid them.
 */
export function render(input: RenderInput): Record<string, string> {
  const { data, media, lang, ctx } = input;
  const w = WORDS[lang] ?? WORDS.en;
  const base = `/_t/birthday-party/${ctx.templateVersion}`;

  const name = String(data.title ?? "");
  const age = typeof data.age === "string" ? data.age.trim() : "";
  const message = String(data.message ?? "");
  const fromName = typeof data.fromName === "string" ? data.fromName.trim() : "";
  const venue = typeof data.venue === "string" ? data.venue.trim() : "";
  const eventDate = typeof data.eventDate === "string" ? data.eventDate : "";
  const eventTime = typeof data.eventTime === "string" ? data.eventTime : "";
  const theme = data.style === "royal" ? "royal" : "party";
  const hero = typeof data.hero === "string" ? media[data.hero] : undefined;
  const gallery = (Array.isArray(data.gallery) ? (data.gallery as string[]) : [])
    .map((id) => media[id])
    .filter((m): m is NonNullable<typeof m> => Boolean(m));
  const musicOn = data.song === "music-box";

  // Photo frame. With no photo (the showroom demo) a gift box sits in the frame instead.
  const heroHtml = hero
    ? `<img class="hero-img" src="${escapeAttr(hero.displayPath)}" alt="${escapeAttr(hero.alt || w.heroAlt)}" width="${Number(hero.width)}" height="${Number(hero.height)}">`
    : `<div class="hero-ph" aria-hidden="true">${GIFT_SVG}</div>`;

  const ageHtml = age
    ? `<div class="age" aria-label="${escapeAttr(age)}"><span>${escapeHtml(age)}</span></div>`
    : "";

  const target = eventDate ? `${eventDate}T${eventTime || "00:00"}` : "";
  const countdown = eventDate
    ? `<section class="block countdown reveal" id="countdown" data-target="${escapeAttr(target)}" data-date="${escapeAttr(eventDate)}" data-today="${escapeAttr(w.today)}" data-past="${escapeAttr(w.past)}">
<h2>${escapeHtml(w.countTitle)}</h2>
<div class="clock" role="timer" aria-live="off">
<div class="unit"><b data-u="d">0</b><small>${escapeHtml(w.d)}</small></div>
<div class="unit"><b data-u="h">0</b><small>${escapeHtml(w.h)}</small></div>
<div class="unit"><b data-u="m">0</b><small>${escapeHtml(w.m)}</small></div>
<div class="unit"><b data-u="s">0</b><small>${escapeHtml(w.s)}</small></div>
</div>
<p class="count-note" id="count-note" hidden></p>
</section>`
    : "";

  const whenRows: string[] = [];
  if (eventDate)
    whenRows.push(
      `<li><span class="ico ico-date" aria-hidden="true"></span><span>${escapeHtml(prettyDate(eventDate, lang))}${eventTime ? `<br><strong>${escapeHtml(prettyTime(eventTime))}</strong>` : ""}</span></li>`,
    );
  if (venue)
    whenRows.push(
      `<li><span class="ico ico-pin" aria-hidden="true"></span><span><small>${escapeHtml(w.where)}</small><br>${escapeHtml(venue)}</span></li>`,
    );
  const when = whenRows.length
    ? `<section class="block when reveal"><h2>${escapeHtml(w.whenTitle)}</h2><ul class="when-list">${whenRows.join("")}</ul></section>`
    : "";

  const galleryHtml = gallery.length
    ? `<section class="block gallery-block reveal"><h2>${escapeHtml(w.galleryTitle)}</h2><ul class="gallery">${gallery
        .map(
          (m) =>
            `<li><button type="button" class="polaroid" data-full="${escapeAttr(m.displayPath)}" data-alt="${escapeAttr(m.alt)}"><img src="${escapeAttr(m.thumbPath)}" alt="${escapeAttr(m.alt)}" width="${Number(m.width)}" height="${Number(m.height)}" loading="lazy"></button></li>`,
        )
        .join("")}</ul></section>`
    : "";

  const music = musicOn
    ? `<button type="button" class="music" id="music" aria-pressed="false" data-on="${escapeAttr(w.musicOn)}" data-off="${escapeAttr(w.musicOff)}" aria-label="${escapeAttr(w.musicOn)}"><span class="note n1" aria-hidden="true"></span><span class="note n2" aria-hidden="true"></span></button>`
    : "";

  const balloons = [1, 2, 3, 4, 5, 6, 7, 8]
    .map((n) => `<span class="balloon bl${n}"></span>`)
    .join("");

  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(w.kicker)} ${escapeHtml(name)}</title>
<link rel="stylesheet" href="${base}/template.css">
<script src="${base}/template.js"></script>
</head>
<body class="theme-${theme}" data-music="${musicOn ? "1" : "0"}">
<div class="gate" id="gate" role="dialog" aria-label="${escapeAttr(w.gateKicker)} ${escapeAttr(name)}">
<div class="gate-card">
${GIFT_SVG}
<p class="gate-kicker">${escapeHtml(w.gateKicker)}</p>
<p class="gate-name">${escapeHtml(name)}</p>
<button type="button" class="btn" id="open">${escapeHtml(w.open)}</button>
</div>
</div>
<div class="sky" aria-hidden="true">${balloons}</div>
<div class="confetti" id="confetti" aria-hidden="true"></div>
<main class="page" id="page">
<header class="hero">
${bunting()}
<p class="kicker">${escapeHtml(w.kicker)}</p>
<h1 class="name">${escapeHtml(name)}</h1>
<div class="frame">
${ageHtml}
<div class="photo">${heroHtml}</div>
</div>
</header>
<section class="block note reveal">
<h2>${escapeHtml(w.noteTitle)}</h2>
<p class="msg">${escapeHtml(message)}</p>
${fromName ? `<p class="from">${escapeHtml(w.from)} <strong>${escapeHtml(fromName)}</strong></p>` : ""}
</section>
${countdown}
<section class="block cake reveal" id="cake" data-wished="${escapeAttr(w.wished)}">
<h2>${escapeHtml(w.wishTitle)}</h2>
${CAKE_SVG}
<button type="button" class="btn" id="wish">${escapeHtml(w.wishBtn)}</button>
<p class="wished" id="wished" hidden></p>
</section>
${when}
${galleryHtml}
</main>
${music}
<div class="lightbox" id="lightbox" hidden><button type="button" class="lb-close" id="lb-close" aria-label="${escapeAttr(w.close)}"></button><img id="lb-img" alt=""></div>
</body>
</html>
`;
  return { "index.html": html };
}
