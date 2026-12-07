import { escapeAttr, escapeHtml } from "@utsav/shared";

export interface MediaItem {
  displayPath: string;
  thumbPath: string;
  alt: string;
  width: number;
  height: number;
}

export interface RenderInput {
  data: Record<string, unknown>;
  media: Record<string, MediaItem>;
  lang: "en" | "hi";
  ctx: { siteId: string; buildTime: string; templateVersion: string };
}

interface ParsedTimeline {
  year: string;
  title: string;
  story: string;
  photo?: MediaItem;
}

interface ParsedQuiz {
  q: string;
  opts: [string, string, string];
  ans: number;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" && v.trim() ? v.trim() : fallback;
}

function lines(v: unknown): string[] {
  if (typeof v !== "string") return [];
  return v
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseTimeline(raw: unknown, photos: MediaItem[]): ParsedTimeline[] {
  const rows = lines(raw);
  return rows.slice(0, 6).map((row, idx) => {
    const parts = row.split("|").map((p) => p.trim());
    return {
      year: parts[0] || `0${idx + 1}`,
      title: parts[1] || "",
      story: parts[2] || parts[1] || row,
      photo: photos[idx],
    };
  });
}

function parseQuiz(raw: unknown, lang: "en" | "hi"): ParsedQuiz[] {
  const rows = lines(raw);
  const parsed: ParsedQuiz[] = [];
  for (const row of rows.slice(0, 5)) {
    const parts = row.split("|").map((p) => p.trim());
    if (parts.length >= 4) {
      const idx = Number.parseInt(parts[4] || "1", 10);
      parsed.push({
        q: parts[0],
        opts: [parts[1], parts[2], parts[3]],
        ans: idx >= 1 && idx <= 3 ? idx - 1 : 0,
      });
    }
  }
  if (parsed.length > 0) return parsed;
  return lang === "hi"
    ? [
        { q: "बर्थडे स्टार की सबसे बड़ी खासियत क्या है?", opts: ["हर महफिल में चमक लाना", "हमेशा शाही अंदाज में देर से आना", "हर बहस मुस्कुराकर जीतना"], ans: 0 },
        { q: "आधी रात को सबसे पसंदीदा दावत क्या है?", opts: ["डार्क चॉकलेट ट्रफल", "इलायची चाय और गरमागरम स्नैक्स", "शाही दावत"], ans: 0 },
        { q: "उनके व्यक्तित्व का सबसे सटीक वर्णन क्या है?", opts: ["शाही और सौम्य", "अजेय और साहसी", "उपरोक्त दोनों"], ans: 2 },
      ]
    : [
        { q: "What is the birthday star's secret superpower?", opts: ["Turning ordinary moments into gold", "Arriving fashionably late", "Winning every debate"], ans: 0 },
        { q: "Which midnight indulgence wins every time?", opts: ["Dark chocolate ganache", "Cardamom chai & warm treats", "A grand midnight feast"], ans: 0 },
        { q: "Which phrase captures their presence best?", opts: ["Quiet luxury & warmth", "Bold & unforgettable", "All of the above"], ans: 2 },
      ];
}

export function render(input: RenderInput): Record<string, string> {
  const { data, media, lang, ctx } = input;
  const isHi = lang === "hi";
  const base = `/_t/midnight-soiree/${ctx.templateVersion}`;

  const title = str(data.title, isHi ? "शाही अतिथि" : "Honoured Guest");
  const sender = str(data.senderName, isHi ? "आपका अपना" : "With Warmest Regards");
  const greeting = str(
    data.birthdayGreeting,
    isHi ? "आपके जीवन का एक शाही उत्सव" : "A Royal Celebration of Your Life"
  );
  const secretMessage = str(
    data.secretMessage,
    isHi
      ? "आज की रात पूरी तरह आपकी है। इन सुनहरे दरवाजों के पीछे आपके सम्मान में सजाई गई एक खास दुनिया है।"
      : "Tonight belongs entirely to you. Behind these gilded doors lies a celebration crafted in your honour."
  );
  const emotionalLetter = str(
    data.emotionalLetter,
    isHi
      ? "आपके जीवन में एक और सुंदर वर्ष जुड़ गया है। आपकी उपस्थिति हर पल को खास बनाती है। यह नया अध्याय आपके हर सपने को साकार करे।"
      : "Another year graces your journey, bringing deeper wisdom, quiet strength, and unmistakable warmth. May this new chapter reward every dream you carry."
  );
  const scratchReveal = str(
    data.scratchReveal,
    isHi
      ? "एक कैंडललाइट डिनर और विशेष सरप्राइज आपका इंतजार कर रहा है!"
      : "A Candlelight Dinner & Bespoke Surprise Awaits You!"
  );

  const defaultBalloons = isHi
    ? [
        "आपकी मुस्कान सबसे अंधेरी रात को रोशन कर देती है",
        "अतुलनीय शालीनता और सहज आकर्षण",
        "हर महफिल की सबसे समझदार शख्सियत",
        "हमेशा उदार, हमेशा अविस्मरणीय",
        "आपके सबसे शानदार अध्याय के नाम",
        "आप साधारण दिनों को भी सोना बना देते हैं",
      ]
    : [
        "Your smile lights up the darkest midnight",
        "Unmatched grace and effortless charm",
        "The wisest soul in every gathering",
        "Always generous, forever unforgettable",
        "Here is to your boldest chapter yet",
        "You turn ordinary days into gold",
      ];
  const rawBalloons = lines(data.balloonNotes);
  const balloonNotes = (rawBalloons.length > 0 ? rawBalloons : defaultBalloons).slice(0, 6);

  const giftPhotoId = str(data.giftImage);
  const giftPhoto = giftPhotoId ? media[giftPhotoId] : undefined;
  const giftMessage = str(
    data.giftMessage,
    isHi
      ? "आज की रात के नाम एक अनमोल स्मृति—क्योंकि आपके साथ बिताया हर पल खास है।"
      : "A timeless keepsake dedicated to tonight—because every moment with you is priceless."
  );

  const galleryIds = Array.isArray(data.galleryPhotos)
    ? data.galleryPhotos.filter((id): id is string => typeof id === "string")
    : [];
  const galleryItems: MediaItem[] = [];
  for (const id of galleryIds) {
    if (media[id]) galleryItems.push(media[id]);
  }
  const captions = lines(data.galleryCaptions);

  const timelinePhotoIds = Array.isArray(data.timelinePhotos)
    ? data.timelinePhotos.filter((id): id is string => typeof id === "string")
    : [];
  const timelinePhotos: MediaItem[] = [];
  for (const id of timelinePhotoIds) {
    if (media[id]) timelinePhotos.push(media[id]);
  }
  const defaultTimelineRaw = isHi
    ? "2021 | खूबसूरत शुरुआत | जहाँ एक अविस्मरणीय रिश्ते की नींव पड़ी।\n2023 | सुनहरा पड़ाव | जीत और बड़े सपनों का जश्न।\n2025 | अदम्य उत्साह | शालीनता और हिम्मत के साथ नई ऊंचाइयों की ओर।\n2026 | शाही महफिल | आज की रात आने वाले सुनहरे कल के नाम।"
    : "2021 | The Beginning | Where an unforgettable bond first took shape.\n2023 | Golden Milestone | Celebrating triumphs and bold dreams.\n2025 | Unstoppable Spirit | Rising higher with quiet dignity and grace.\n2026 | The Royal Soirée | Tonight we toast to everything ahead.";
  const timeline = parseTimeline(str(data.timelineEntries, defaultTimelineRaw), timelinePhotos);

  const quiz = parseQuiz(data.quizQuestions, lang);

  const puzzlePhotoId = str(data.puzzleImage);
  const puzzlePhoto = puzzlePhotoId ? media[puzzlePhotoId] : undefined;
  const puzzleSecret = str(
    data.puzzleSecret,
    isHi
      ? "आपकी वजह से जीवन का हर पहलू और भी खूबसूरत हो जाता है।"
      : "Every piece of this story fits together beautifully because of you."
  );


  const defaultWishes = isHi
    ? [
        "आपके सबसे बड़े सपने सहजता से हकीकत बनें।",
        "शांति, ऊर्जा और उत्तम स्वास्थ्य हर कदम पर आपके साथ रहें।",
        "साल भर आपके घर में खुशियों की गूंज बनी रहे।",
        "आपको हमेशा आप जैसे सच्चे लोगों का साथ मिले।",
        "समृद्धि नए रूपों में आपके जीवन में आए।",
        "हर नई सुबह मुस्कुराने की एक नई वजह लेकर आए।",
      ]
    : [
        "May your boldest ambitions unfold into effortless reality.",
        "May peace, vitality, and good health guard your every step.",
        "May warm laughter echo through your home all year long.",
        "May you always be surrounded by hearts as loyal as yours.",
        "May prosperity find you in unexpected ways.",
        "May every sunrise bring a fresh reason to smile.",
      ];
  const rawWishes = lines(data.starWishes);
  const starWishes = (rawWishes.length > 0 ? rawWishes : defaultWishes).slice(0, 7);

  const gameReward = str(
    data.gameReward,
    isHi
      ? "आपने आधिकारिक तौर पर मेरी ओर से एक विशेष इच्छा पूरी होने का अधिकार जीत लिया है!"
      : "You have officially unlocked one unconditional wish granted by me!"
  );
  const finalMessage = str(
    data.finalMessage,
    isHi
      ? "जन्मदिन की हार्दिक शुभकामनाएं। यह वर्ष आपके जीवन की सबसे शानदार कृति बने।"
      : "Happy Birthday once again. May this year be your brightest, boldest masterpiece yet."
  );
  const musicTrack = str(data.musicTrack);

  const t = {
    enterBtn: isHi ? "उत्सव में प्रवेश करें" : "ENTER THE CELEBRATION",
    gatePrelude: isHi ? "एक विशेष रात्रि निमंत्रण" : "A PRIVATE MIDNIGHT INVITATION",
    act1Tag: isHi ? "अध्याय ०१ — शुभारंभ" : "ACT 01 — THE BEGINNING",
    act2Tag: isHi ? "अध्याय ०२ — उत्सव" : "ACT 02 — THE CELEBRATION",
    act3Tag: isHi ? "अध्याय ०३ — स्मृतियाँ और आनंद" : "ACT 03 — MEMORIES & FUN",
    act4Tag: isHi ? "अध्याय ०४ — भव्य समापन" : "ACT 04 — THE GRAND FINALE",
    envTitle: isHi ? "एक गुप्त लिफाफा" : "A Secret Envelope",
    envHint: isHi ? "लिफाफा खोलने के लिए सुनहरी मोहर पर टैप करें" : "Tap the golden wax seal to break it open",
    envContinue: isHi ? "हृदय के पत्र की ओर बढ़ें" : "Continue to Letter",
    letterTitle: isHi ? "दिल से लिखा एक पत्र" : "A Letter From The Heart",
    letterFor: isHi ? `प्रिय ${title},` : `Dearest ${title},`,
    letterSign: isHi ? `स्नेह सहित, ${sender}` : `Forever yours, ${sender}`,
    letterRevealAll: isHi ? "पूरा पत्र पढ़ें" : "Reveal Full Letter",
    letterNext: isHi ? "उत्सव की ओर बढ़ें" : "Proceed to Act II",
    cakeTitle: isHi ? "एक मनोकामना मांगें" : "Make A Wish",
    cakeHint: isHi ? "मोमबत्तियाँ जलाने के लिए बाती पर टैप करें" : "Tap the wicks to light the golden candles",
    cakeWishPrompt: isHi ? "आँखें बंद करें, अपनी इच्छा मांगें और मोमबत्तियाँ बुझाएं" : "Close your eyes, make a wish, and extinguish the flames",
    cakeBlowBtn: isHi ? "मोमबत्तियाँ बुझाएं" : "Blow Out Candles",
    cakeMicBtn: isHi ? "माइक से फूंक मारें" : "Use Microphone",
    cakeDone: isHi ? "आपकी मनोकामना सितारों तक पहुँच गई है!" : "Your wish has ascended to the stars!",
    scratchTitle: isHi ? "अपना सरप्राइज खुरचें" : "Scratch Your Surprise",
    scratchHint: isHi ? "सुनहरी परत को उंगली या माउस से खुरचें" : "Rub across the antique gold foil to reveal your surprise",
    balloonTitle: isHi ? "गुब्बारे फोड़ें" : "Pop The Balloons",
    balloonHint: isHi ? "हर गुब्बारे में आपके लिए एक खास संदेश छिपा है" : "Tap each burgundy & gold balloon to reveal a hidden note",
    giftTitle: isHi ? "अपना उपहार खोलें" : "Open Your Gift",
    giftHint: isHi ? "सुनहरा रिबन खोलने के लिए बॉक्स पर टैप करें" : "Tap the royal burgundy box to untie the golden ribbon",
    galleryTitle: isHi ? "यादों की गलियाँ" : "Memory Lane",
    galleryHint: isHi ? "तस्वीरें स्वाइप करें या बड़ा देखने के लिए टैप करें" : "Swipe through cherished frames or tap any portrait to enlarge",
    timelineTitle: isHi ? "खूबसूरत पल" : "Beautiful Moments",
    quizTitle: isHi ? "शाही बर्थडे क्विज़" : "Birthday Quiz",
    quizHint: isHi ? "पाँच सवाल — देखते हैं आप इस शाम के सितारे को कितना जानते हैं" : "Five questions — test how well you know tonight's guest of honour",
    puzzleTitle: isHi ? "रहस्य अनलॉक करें" : "Unlock The Secret",
    puzzleHint: isHi ? "सही क्रम में लगाने के लिए किन्हीं दो टुकड़ों पर टैप करें" : "Tap any two tiles to swap them into place",
    wishWallTitle: isHi ? "विश वॉल — सितारों की महफिल" : "The Wish Wall",
    wishWallHint: isHi ? "हर चमकते सितारे को छूकर एक दुआ पढ़ें" : "Tap each glowing star in the midnight sky to unveil a wish",
    gameTitle: isHi ? "कैच द हार्ट्स — मिनी गेम" : "Catch The Hearts",
    gameHint: isHi ? "३० सेकंड में सुनहरे दिल इकट्ठा करें (+१० अंक) और टूटे दिलों से बचें" : "Gather golden hearts (+10 pts) in 30s while avoiding dark broken hearts",
    diffEasy: isHi ? "सौम्य" : "Gentle",
    diffMed: isHi ? "शाही" : "Royal",
    diffHard: isHi ? "तीव्र" : "Grandmaster",
    startGame: isHi ? "खेल शुरू करें" : "Start 30s Challenge",
    playAgain: isHi ? "पुनः खेलें" : "Play Again",
    scoreLbl: isHi ? "अंक" : "Score",
    timeLbl: isHi ? "समय" : "Time",
    finaleTag: isHi ? "भव्य समापन" : "THE GRAND FINALE",
    finaleReplay: isHi ? "फिर से आतिशबाजी देखें" : "Celebrate Again",
    musicLabel: isHi ? "संगीत" : "Music",
    sfxLabel: isHi ? "ध्वनि" : "SFX",
    closeModal: isHi ? "बंद करें" : "Close",
    backTop: isHi ? "ऊपर जाएं" : "Back to Top",
  };

  const letterParagraphs = emotionalLetter
    .split(/\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p class="letter-para">${escapeHtml(p)}</p>`)
    .join("");

  const balloonHtml = balloonNotes
    .map((note, idx) => {
      const tone = idx % 3 === 0 ? "b-burgundy" : idx % 3 === 1 ? "b-gold" : "b-wine";
      return `<div class="balloon-slot">
        <button type="button" class="balloon-btn ${tone}" data-balloon="${idx}" aria-label="Balloon ${idx + 1}">
          <span class="balloon-sheen"></span>
          <span class="balloon-knot"></span>
          <span class="balloon-string"></span>
        </button>
        <div class="balloon-reveal" id="balloon-msg-${idx}" hidden>
          <p>${escapeHtml(note)}</p>
        </div>
      </div>`;
    })
    .join("");

  const galleryHtml =
    galleryItems.length > 0
      ? `<section class="act-card" id="sec-gallery" data-reveal>
          <span class="act-eyebrow">${escapeHtml(t.act3Tag)}</span>
          <h2 class="sec-title">${escapeHtml(t.galleryTitle)}</h2>
          <p class="sec-sub">${escapeHtml(t.galleryHint)}</p>
          <div class="polaroid-rail" id="polaroid-rail">
            ${galleryItems
              .map((item, idx) => {
                const cap = captions[idx] || item.alt || `${title} — 0${idx + 1}`;
                return `<figure class="polaroid-card" tabindex="0" role="button" data-zoom-src="${escapeAttr(item.displayPath)}" data-zoom-cap="${escapeAttr(cap)}">
                  <div class="polaroid-frame">
                    <img src="${escapeAttr(item.displayPath)}" alt="${escapeAttr(cap)}" width="${Number(item.width) || 800}" height="${Number(item.height) || 1000}" loading="lazy">
                  </div>
                  <figcaption class="polaroid-cap">${escapeHtml(cap)}</figcaption>
                </figure>`;
              })
              .join("")}
          </div>
          <div class="rail-controls">
            <button type="button" class="btn-outline btn-sm" id="rail-prev" aria-label="Previous">&#8592;</button>
            <button type="button" class="btn-outline btn-sm" id="rail-next" aria-label="Next">&#8594;</button>
          </div>
        </section>`
      : "";

  const timelineHtml = timeline
    .map((item, idx) => {
      const side = idx % 2 === 0 ? "tl-left" : "tl-right";
      const imgBlock = item.photo
        ? `<div class="tl-photo"><img src="${escapeAttr(item.photo.displayPath)}" alt="${escapeAttr(item.title)}" width="${Number(item.photo.width) || 800}" height="${Number(item.photo.height) || 600}" loading="lazy"></div>`
        : "";
      return `<article class="tl-item ${side}" data-reveal>
        <div class="tl-dot"></div>
        <div class="tl-box">
          <span class="tl-year">${escapeHtml(item.year)}</span>
          <h3 class="tl-head">${escapeHtml(item.title)}</h3>
          ${imgBlock}
          <p class="tl-desc">${escapeHtml(item.story)}</p>
        </div>
      </article>`;
    })
    .join("");

  const quizHtml = quiz
    .map((item, qIdx) => {
      const opts = item.opts
        .map(
          (opt, oIdx) =>
            `<button type="button" class="quiz-opt" data-q="${qIdx}" data-o="${oIdx}" data-correct="${oIdx === item.ans ? "1" : "0"}">${escapeHtml(opt)}</button>`
        )
        .join("");
      return `<div class="quiz-card" data-q-card="${qIdx}">
        <p class="quiz-q"><span class="quiz-num">0${qIdx + 1}.</span> ${escapeHtml(item.q)}</p>
        <div class="quiz-opts">${opts}</div>
        <p class="quiz-fb" id="quiz-fb-${qIdx}" aria-live="polite"></p>
      </div>`;
    })
    .join("");

  const starPositions = [
    "star-p1",
    "star-p2",
    "star-p3",
    "star-p4",
    "star-p5",
    "star-p6",
    "star-p7",
  ];
  const starsHtml = starWishes
    .map((wish, idx) => {
      const pos = starPositions[idx % starPositions.length];
      return `<button type="button" class="wish-star ${pos}" data-star="${idx}" data-wish="${escapeAttr(wish)}" aria-label="Star ${idx + 1}">
        <span class="star-core"></span>
        <span class="star-rays"></span>
      </button>`;
    })
    .join("");

  const giftImgHtml = giftPhoto
    ? `<div class="gift-photo-wrap"><img src="${escapeAttr(giftPhoto.displayPath)}" alt="${escapeAttr(giftPhoto.alt || title)}" width="${Number(giftPhoto.width) || 800}" height="${Number(giftPhoto.height) || 800}" loading="lazy"></div>`
    : `<div class="gift-crest" aria-hidden="true">
        <svg viewBox="0 0 120 120" class="crest-svg">
          <circle cx="60" cy="60" r="52" fill="none" stroke="#C5A15A" stroke-width="1.5"/>
          <circle cx="60" cy="60" r="44" fill="none" stroke="#D6B46A" stroke-width="0.8" stroke-dasharray="3 3"/>
          <path d="M60 22 L68 46 L94 46 L73 61 L81 86 L60 71 L39 86 L47 61 L26 46 L52 46 Z" fill="none" stroke="#D6B46A" stroke-width="1.6"/>
        </svg>
      </div>`;

  const puzzleImgAttr = puzzlePhoto ? escapeAttr(puzzlePhoto.displayPath) : "";

  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — ${escapeHtml(greeting)}</title>
<link rel="stylesheet" href="${base}/template.css">
<script src="${base}/template.js" defer></script>
</head>
<body class="luxury-dark" data-lang="${lang}" data-music="${musicTrack ? "1" : "0"}" data-track="${escapeAttr(musicTrack)}">

<canvas id="ambient-dust" class="ambient-canvas" aria-hidden="true"></canvas>

<header class="top-hud" id="top-hud">
  <div class="hud-brand">
    <span class="hud-monogram">${escapeHtml(title.slice(0, 1))}</span>
    <span class="hud-name">${escapeHtml(title)}</span>
  </div>
  <div class="hud-progress" aria-hidden="true">
    <div class="hud-progress-fill" id="hud-progress-fill"></div>
  </div>
  <div class="hud-controls">
    ${
      musicTrack
        ? `<button type="button" class="hud-pill" id="btn-music" aria-pressed="false" title="${escapeAttr(t.musicLabel)}">
            <span class="hud-dot"></span><span>${escapeHtml(t.musicLabel)}</span>
          </button>`
        : ""
    }
    <button type="button" class="hud-pill is-on" id="btn-sfx" aria-pressed="true" title="${escapeAttr(t.sfxLabel)}">
      <span class="hud-dot"></span><span>${escapeHtml(t.sfxLabel)}</span>
    </button>
  </div>
</header>

<section class="grand-gate" id="grand-gate" aria-label="Grand Entrance">
  <div class="gate-glow" aria-hidden="true"></div>
  <div class="gate-doors" aria-hidden="true">
    <div class="gate-door gate-door-left">
      <div class="door-arch"></div>
      <div class="door-panel door-panel-top">
        <svg viewBox="0 0 120 120" class="door-ornament">
          <circle cx="60" cy="60" r="46" fill="none" stroke="#C5A15A" stroke-width="1.2"/>
          <path d="M60 18 C75 40, 80 45, 102 60 C80 75, 75 80, 60 102 C45 80, 40 75, 18 60 C40 45, 45 40, 60 18 Z" fill="none" stroke="#D6B46A" stroke-width="1.2"/>
          <circle cx="60" cy="60" r="10" fill="none" stroke="#C5A15A" stroke-width="1.2"/>
        </svg>
      </div>
      <div class="door-panel door-panel-bottom"></div>
      <div class="door-handle door-handle-left"></div>
    </div>
    <div class="gate-door gate-door-right">
      <div class="door-arch"></div>
      <div class="door-panel door-panel-top">
        <svg viewBox="0 0 120 120" class="door-ornament">
          <circle cx="60" cy="60" r="46" fill="none" stroke="#C5A15A" stroke-width="1.2"/>
          <path d="M60 18 C75 40, 80 45, 102 60 C80 75, 75 80, 60 102 C45 80, 40 75, 18 60 C40 45, 45 40, 60 18 Z" fill="none" stroke="#D6B46A" stroke-width="1.2"/>
          <circle cx="60" cy="60" r="10" fill="none" stroke="#C5A15A" stroke-width="1.2"/>
        </svg>
      </div>
      <div class="door-panel door-panel-bottom"></div>
      <div class="door-handle door-handle-right"></div>
    </div>
  </div>

  <div class="gate-content" id="gate-content">
    <p class="gate-prelude">${escapeHtml(t.gatePrelude)}</p>
    <h1 class="gate-title">${escapeHtml(title)}</h1>
    <p class="gate-subtitle">${escapeHtml(greeting)}</p>
    <div class="gate-divider" aria-hidden="true"><span>&#10022;</span></div>
    <button type="button" class="btn-gold gate-enter-btn" id="btn-enter-gate">
      ${escapeHtml(t.enterBtn)}
    </button>
  </div>
</section>

<main class="story-shell" id="story-shell">

  <!-- ACT 01: SECRET ENVELOPE -->
  <section class="act-card" id="sec-envelope" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act1Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.envTitle)}</h2>
    <p class="sec-sub">${escapeHtml(t.envHint)}</p>

    <div class="envelope-stage" id="envelope-stage">
      <div class="luxury-envelope" id="luxury-envelope">
        <div class="env-back"></div>
        <div class="env-card" id="env-card">
          <span class="env-card-mark">&#10022;</span>
          <p class="env-secret-text">${escapeHtml(secretMessage)}</p>
          <span class="env-from">— ${escapeHtml(sender)}</span>
        </div>
        <div class="env-pocket"></div>
        <div class="env-flap"></div>
        <button type="button" class="wax-seal" id="btn-wax-seal" aria-label="Break Wax Seal">
          <span class="wax-ring"></span>
          <span class="wax-initial">${escapeHtml(title.slice(0, 1))}</span>
        </button>
      </div>
    </div>

    <div class="sec-actions">
      <a href="#sec-letter" class="btn-outline">${escapeHtml(t.envContinue)}</a>
    </div>
  </section>

  <!-- ACT 01: A LETTER FROM THE HEART -->
  <section class="act-card" id="sec-letter" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act1Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.letterTitle)}</h2>

    <article class="ivory-parchment" id="ivory-parchment">
      <div class="parchment-corner pc-tl" aria-hidden="true"></div>
      <div class="parchment-corner pc-tr" aria-hidden="true"></div>
      <div class="parchment-corner pc-bl" aria-hidden="true"></div>
      <div class="parchment-corner pc-br" aria-hidden="true"></div>
      <p class="letter-salutation">${escapeHtml(t.letterFor)}</p>
      <div class="letter-body" id="letter-body">
        ${letterParagraphs}
      </div>
      <p class="letter-signature">${escapeHtml(t.letterSign)}</p>
    </article>

    <div class="sec-actions">
      <button type="button" class="btn-outline btn-sm" id="btn-reveal-letter">${escapeHtml(t.letterRevealAll)}</button>
      <a href="#sec-cake" class="btn-gold">${escapeHtml(t.letterNext)}</a>
    </div>
  </section>

  <!-- ACT 02: MAKE A WISH -->
  <section class="act-card" id="sec-cake" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act2Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.cakeTitle)}</h2>
    <p class="sec-sub" id="cake-status">${escapeHtml(t.cakeHint)}</p>

    <div class="cake-stage" id="cake-stage">
      <div class="candles-row" id="candles-row">
        <button type="button" class="candle" data-candle="0" aria-label="Candle 1">
          <span class="flame"></span><span class="wick"></span><span class="wax-body"></span>
        </button>
        <button type="button" class="candle" data-candle="1" aria-label="Candle 2">
          <span class="flame"></span><span class="wick"></span><span class="wax-body"></span>
        </button>
        <button type="button" class="candle" data-candle="2" aria-label="Candle 3">
          <span class="flame"></span><span class="wick"></span><span class="wax-body"></span>
        </button>
      </div>
      <div class="cake-tier tier-top">
        <div class="gold-drip"></div>
      </div>
      <div class="cake-tier tier-bottom">
        <div class="cake-filigree"></div>
      </div>
      <div class="cake-pedestal"></div>
    </div>

    <div class="sec-actions" id="cake-controls">
      <button type="button" class="btn-gold" id="btn-blow-candles" disabled>${escapeHtml(t.cakeBlowBtn)}</button>
      <button type="button" class="btn-outline" id="btn-mic-blow" disabled>${escapeHtml(t.cakeMicBtn)}</button>
    </div>
    <p class="wish-banner" id="wish-banner" data-wish-prompt="${escapeAttr(t.cakeWishPrompt)}" data-wish-done="${escapeAttr(t.cakeDone)}" hidden></p>
  </section>

  <!-- ACT 02: SCRATCH YOUR SURPRISE -->
  <section class="act-card" id="sec-scratch" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act2Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.scratchTitle)}</h2>
    <p class="sec-sub">${escapeHtml(t.scratchHint)}</p>

    <div class="scratch-box" id="scratch-box">
      <div class="scratch-underlay">
        <span class="scratch-badge">&#10022; VIP SURPRISE &#10022;</span>
        <p class="scratch-secret">${escapeHtml(scratchReveal)}</p>
      </div>
      <canvas id="scratch-canvas" class="scratch-canvas" width="520" height="220"></canvas>
    </div>
  </section>

  <!-- ACT 02: POP THE BALLOONS -->
  <section class="act-card" id="sec-balloons" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act2Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.balloonTitle)}</h2>
    <p class="sec-sub">${escapeHtml(t.balloonHint)}</p>
    <div class="balloon-grid" id="balloon-grid">
      ${balloonHtml}
    </div>
  </section>

  <!-- ACT 02: OPEN YOUR GIFT -->
  <section class="act-card" id="sec-gift" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act2Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.giftTitle)}</h2>
    <p class="sec-sub">${escapeHtml(t.giftHint)}</p>

    <div class="gift-stage" id="gift-stage">
      <button type="button" class="gift-box" id="btn-open-gift" aria-expanded="false">
        <span class="gift-lid">
          <span class="ribbon-bow"></span>
        </span>
        <span class="gift-base">
          <span class="ribbon-v"></span>
          <span class="ribbon-h"></span>
        </span>
      </button>

      <div class="gift-reveal" id="gift-reveal" hidden>
        ${giftImgHtml}
        <p class="gift-msg">${escapeHtml(giftMessage)}</p>
      </div>
    </div>
  </section>

  <!-- ACT 03: MEMORY LANE -->
  ${galleryHtml}

  <!-- ACT 03: BEAUTIFUL MOMENTS TIMELINE -->
  <section class="act-card" id="sec-timeline" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act3Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.timelineTitle)}</h2>
    <div class="timeline-track">
      ${timelineHtml}
    </div>
  </section>

  <!-- ACT 03: BIRTHDAY QUIZ -->
  <section class="act-card" id="sec-quiz" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act3Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.quizTitle)}</h2>
    <p class="sec-sub">${escapeHtml(t.quizHint)}</p>
    <div class="quiz-list" id="quiz-list">
      ${quizHtml}
    </div>
    <div class="quiz-summary" id="quiz-summary" hidden></div>
  </section>

  <!-- ACT 03: UNLOCK THE SECRET (6-PIECE PUZZLE) -->
  <section class="act-card" id="sec-puzzle" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act3Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.puzzleTitle)}</h2>
    <p class="sec-sub">${escapeHtml(t.puzzleHint)}</p>

    <div class="puzzle-board" id="puzzle-board" data-img="${puzzleImgAttr}" data-initial="${escapeAttr(title.slice(0, 1))}"></div>

    <div class="puzzle-reward" id="puzzle-reward" hidden>
      <span class="puzzle-unlocked-tag">&#10022; UNLOCKED &#10022;</span>
      <p class="puzzle-secret-text">${escapeHtml(puzzleSecret)}</p>
    </div>
  </section>

  <!-- ACT 04: THE WISH WALL -->
  <section class="act-card wish-sky-card" id="sec-wishes" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act4Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.wishWallTitle)}</h2>
    <p class="sec-sub">${escapeHtml(t.wishWallHint)}</p>

    <div class="wish-sky" id="wish-sky">
      ${starsHtml}
    </div>
    <div class="wish-readout" id="wish-readout" aria-live="polite">
      <p class="wish-readout-text" id="wish-readout-text">&#10022;</p>
    </div>
  </section>

  <!-- ACT 04: CATCH THE HEARTS MINI GAME -->
  <section class="act-card" id="sec-game" data-reveal>
    <span class="act-eyebrow">${escapeHtml(t.act4Tag)}</span>
    <h2 class="sec-title">${escapeHtml(t.gameTitle)}</h2>
    <p class="sec-sub">${escapeHtml(t.gameHint)}</p>

    <div class="game-difficulty" role="group" aria-label="Difficulty">
      <button type="button" class="diff-btn is-active" data-diff="1">${escapeHtml(t.diffEasy)}</button>
      <button type="button" class="diff-btn" data-diff="2">${escapeHtml(t.diffMed)}</button>
      <button type="button" class="diff-btn" data-diff="3">${escapeHtml(t.diffHard)}</button>
    </div>

    <div class="game-hud">
      <div class="game-stat"><span>${escapeHtml(t.scoreLbl)}</span><strong id="game-score">0</strong></div>
      <div class="game-stat"><span>${escapeHtml(t.timeLbl)}</span><strong id="game-timer">30s</strong></div>
    </div>

    <div class="game-arena-wrap">
      <canvas id="game-canvas" class="game-canvas" width="540" height="360"></canvas>
      <div class="game-overlay" id="game-overlay">
        <button type="button" class="btn-gold" id="btn-start-game">${escapeHtml(t.startGame)}</button>
      </div>
    </div>

    <div class="game-result" id="game-result" hidden>
      <p class="game-final-score" id="game-final-score"></p>
      <p class="game-reward-msg">${escapeHtml(gameReward)}</p>
      <button type="button" class="btn-outline btn-sm" id="btn-replay-game">${escapeHtml(t.playAgain)}</button>
    </div>
  </section>

  <!-- ACT 04: THE FINAL SURPRISE -->
  <section class="finale-stage" id="sec-finale" data-reveal>
    <canvas id="fireworks-canvas" class="fireworks-canvas" aria-hidden="true"></canvas>
    <div class="finale-inner">
      <span class="act-eyebrow">${escapeHtml(t.finaleTag)}</span>
      <h2 class="finale-title">${escapeHtml(title)}</h2>
      <p class="finale-msg">${escapeHtml(finalMessage)}</p>
      <p class="finale-sign">— ${escapeHtml(sender)}</p>
      <div class="sec-actions">
        <button type="button" class="btn-gold" id="btn-finale-burst">${escapeHtml(t.finaleReplay)}</button>
        <a href="#grand-gate" class="btn-outline">${escapeHtml(t.backTop)}</a>
      </div>
    </div>
  </section>

</main>

<div class="lightbox" id="lightbox" hidden role="dialog" aria-modal="true">
  <div class="lightbox-card">
    <img id="lightbox-img" src="" alt="">
    <p id="lightbox-cap"></p>
    <button type="button" class="btn-outline btn-sm" id="lightbox-close">${escapeHtml(t.closeModal)}</button>
  </div>
</div>

</body>
</html>`;

  return { "index.html": html };
}
