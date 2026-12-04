import { escapeAttr, escapeHtml } from "@utsav/shared";

export interface RenderInput {
  data: Record<string, unknown>;
  media: Record<string, { displayPath: string; thumbPath: string; alt: string; width: number; height: number }>;
  lang: "en" | "hi";
  ctx: { siteId: string; buildTime: string; templateVersion: string };
}

export function render(input: RenderInput): Record<string, string> {
  const { data, media, lang, ctx } = input;
  const base = `/_t/birthday-wonderland/${ctx.templateVersion}`;

  const str = (k: string, fallback = ""): string => (typeof data[k] === "string" ? (data[k] as string) : fallback);

  const title = str("title");
  const subtitle = str("subtitle");
  const letterMessage = str("letterMessage");
  const senderName = str("senderName");
  const scratchSecret = str("scratchSecret");
  const giftReveal = str("giftReveal");
  const quizQuestion = str(
    "quizQuestion",
    lang === "hi" ? "आज किसका सबसे खास दिन है?" : "Who is the superstar of today?"
  );
  const quizAnswer = str("quizAnswer", title || (lang === "hi" ? "आप!" : "You!"));
  const starWish1 = str(
    "starWish1",
    lang === "hi" ? "आपकी मुस्कान हमेशा यूं ही चमकती रहे!" : "May your smile shine brighter every single year!"
  );
  const starWish2 = str(
    "starWish2",
    lang === "hi" ? "हर सपना सच हो और खुशियां कदम चूमें!" : "May every dream you chase turn into reality!"
  );
  const starWish3 = str(
    "starWish3",
    lang === "hi" ? "अच्छी सेहत और ढेर सारा प्यार हमेशा साथ रहे!" : "Wishing you endless health, peace, and love!"
  );
  const finalMessage = str("finalMessage");
  const hasMusic = str("song").length > 0 ? "1" : "0";

  const boothId = str("boothPhoto");
  const boothMedia = boothId ? media[boothId] : undefined;

  const memoryIds = Array.isArray(data.memories) ? data.memories.filter((id): id is string => typeof id === "string") : [];
  const validMemories = memoryIds.map((id) => media[id]).filter((m): m is NonNullable<typeof m> => Boolean(m));

  const t = {
    revealTag: lang === "hi" ? "एक जादुई जन्मदिन सरप्राइज" : "A Magical Birthday Experience",
    openBtn: lang === "hi" ? "जश्न शुरू करें ✨" : "Tap to Grand Reveal ✨",
    hbdBanner: lang === "hi" ? "जन्मदिन मुबारक हो!" : "Happy Birthday!",
    cakeTitle: lang === "hi" ? "1. एक विश मांगें (Make a Wish)" : "1. Make a Wish",
    cakeHint: lang === "hi" ? "मोमबत्तियों पर टैप करके उन्हें बुझाएं!" : "Tap each glowing candle to blow it out!",
    cakeDone: lang === "hi" ? "वाह! आपकी विश ज़रूर पूरी होगी! 🌟" : "Yay! Your birthday wish is on its way! 🌟",
    letterTitle: lang === "hi" ? "2. आपके लिए एक खास पत्र" : "2. A Personal Letter",
    letterTap: lang === "hi" ? "लिफाफा खोलने के लिए टैप करें 💌" : "Tap the sealed envelope to read 💌",
    memoryTitle: lang === "hi" ? "3. यादों की गली (Memory Lane)" : "3. Memory Lane",
    scratchTitle: lang === "hi" ? "4. स्क्रैच करें और जानें" : "4. Scratch & Discover",
    scratchHint: lang === "hi" ? "सुनहरे कार्ड को अपनी उंगली से घिसें" : "Rub the golden card to reveal your hidden message",
    giftTitle: lang === "hi" ? "5. अपना गिफ्ट खोलें" : "5. Open Your Gift",
    giftHint: lang === "hi" ? "सरप्राइज बॉक्स पर टैप करें!" : "Tap the gift box to unbox your surprise!",
    funTitle: lang === "hi" ? "6. फन ज़ोन (Fun Zone)" : "6. Fun Zone",
    tabQuiz: lang === "hi" ? "क्विज़" : "Quiz",
    tabPuzzle: lang === "hi" ? "पज़ल" : "Puzzle",
    tabWheel: lang === "hi" ? "स्पिन व्हील" : "Spin Wheel",
    quizRevealBtn: lang === "hi" ? "सही जवाब देखें" : "Reveal Answer",
    puzzleHint: lang === "hi" ? "टाइल्स पर टैप करके 1 से 8 तक सजाएं" : "Tap tiles next to the empty space to order 1–8",
    puzzleWin: lang === "hi" ? "शानदार! पज़ल हल हो गया! 🏆" : "Awesome! Puzzle Solved! 🏆",
    spinBtn: lang === "hi" ? "व्हील घुमाएं 🎡" : "Spin Now 🎡",
    gardenTitle: lang === "hi" ? "7. विश गार्डन (Wish Garden)" : "7. Wish Garden",
    gardenHint: lang === "hi" ? "चमकते सितारों पर टैप करके दुआएं पढ़ें" : "Tap the glowing stars to unlock hidden wishes",
    boothTitle: lang === "hi" ? "8. बर्थडे फोटो बूथ" : "8. Photo Booth",
    boothHint: lang === "hi" ? "अपनी पसंद का फ्रेम और स्टिकर चुनें" : "Customize your birthday frame & party props",
    frameGold: lang === "hi" ? "रॉयल गोल्ड" : "Royal Gold",
    frameNeon: lang === "hi" ? "पार्टी नियॉन" : "Party Neon",
    frameRose: lang === "hi" ? "रोज़ पिंक" : "Rose Glam",
    propCrown: lang === "hi" ? "👑 क्राउन" : "👑 Crown",
    propHat: lang === "hi" ? "🥳 पार्टी हैट" : "🥳 Party Hat",
    propShades: lang === "hi" ? "😎 कूल ग्लासेस" : "😎 Cool Shades",
    finalTitle: lang === "hi" ? "9. ग्रैंड फिनाले सरप्राइज" : "9. Final Surprise",
    fireworksBtn: lang === "hi" ? "आतिशबाजी चलाएं 🎆" : "Launch Fireworks 🎆",
    musicOn: lang === "hi" ? "संगीत: चालू" : "Music: On",
    musicOff: lang === "hi" ? "संगीत: बंद" : "Music: Off"
  };

  const memoryHtml = validMemories.length > 0
    ? `<section class="card section-block">
        <h2 class="sec-title">${escapeHtml(t.memoryTitle)}</h2>
        <div class="polaroid-grid">
          ${validMemories
            .map(
              (m, idx) => `<figure class="polaroid">
                <img src="${escapeAttr(m.thumbPath || m.displayPath)}" alt="${escapeAttr(m.alt || title)}" width="${Number(m.width)}" height="${Number(m.height)}" loading="lazy">
                <figcaption class="pol-cap">#${idx + 1}</figcaption>
              </figure>`
            )
            .join("")}
        </div>
      </section>`
    : "";

  const boothImgHtml = boothMedia
    ? `<img class="booth-img" src="${escapeAttr(boothMedia.displayPath)}" alt="${escapeAttr(boothMedia.alt || title)}" width="${Number(boothMedia.width)}" height="${Number(boothMedia.height)}">`
    : `<div class="booth-placeholder">
        <span class="booth-initial">${escapeHtml((title || "B").charAt(0).toUpperCase())}</span>
        <span class="booth-name">${escapeHtml(title)}</span>
       </div>`;

  const wheelItems = lang === "hi"
    ? "स्पेशल ट्रीट 🍕|बड़ा सा हग 🤗|डांस परफॉर्मेंस 💃|मनपसंद गिफ्ट 🎁|आइसक्रीम पार्टी 🍨|लकी स्टार ⭐"
    : "Free Treat 🍕|Big Warm Hug 🤗|Victory Dance 💃|Mystery Gift 🎁|Ice Cream Date 🍨|VIP Wish ⭐";

  const html = `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="${base}/template.css">
  <script src="${base}/template.js" defer></script>
</head>
<body data-music="${hasMusic}">
  <canvas id="fx-canvas" class="fx-canvas" aria-hidden="true"></canvas>

  <!-- 0. Welcome & Grand Reveal Overlay -->
  <div id="reveal-screen" class="reveal-screen">
    <div class="reveal-card">
      <div class="sparkle-badge">${escapeHtml(t.revealTag)}</div>
      <h2 class="reveal-name">${escapeHtml(title)}</h2>
      ${subtitle ? `<p class="reveal-sub">${escapeHtml(subtitle)}</p>` : ""}
      <button type="button" id="start-btn" class="btn-gold">${escapeHtml(t.openBtn)}</button>
    </div>
  </div>

  ${hasMusic === "1" ? `<button type="button" id="music-btn" class="music-pill" data-on="${escapeAttr(t.musicOn)}" data-off="${escapeAttr(t.musicOff)}">${escapeHtml(t.musicOff)}</button>` : ""}

  <main class="page-wrap">
    <!-- Hero Happy Birthday Animation -->
    <header class="hero-banner">
      <p class="hbd-animated">${escapeHtml(t.hbdBanner)}</p>
      <h1 class="hero-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="hero-sub">${escapeHtml(subtitle)}</p>` : ""}
    </header>

    <!-- 1. Make a Wish: Birthday Cake & Candles -->
    <section class="card section-block">
      <h2 class="sec-title">${escapeHtml(t.cakeTitle)}</h2>
      <p class="sec-hint" id="cake-status" data-done="${escapeAttr(t.cakeDone)}">${escapeHtml(t.cakeHint)}</p>
      <div class="cake-stage">
        <div class="candles-row" id="candles-row">
          <button type="button" class="candle" aria-label="Candle 1"><span class="flame"></span><span class="wick"></span><span class="wax"></span></button>
          <button type="button" class="candle" aria-label="Candle 2"><span class="flame"></span><span class="wick"></span><span class="wax"></span></button>
          <button type="button" class="candle" aria-label="Candle 3"><span class="flame"></span><span class="wick"></span><span class="wax"></span></button>
        </div>
        <div class="cake-top"></div>
        <div class="cake-body"></div>
        <div class="cake-plate"></div>
      </div>
    </section>

    <!-- 2. A Personal Letter -->
    <section class="card section-block">
      <h2 class="sec-title">${escapeHtml(t.letterTitle)}</h2>
      <div id="envelope-box" class="envelope-box" role="button" tabindex="0">
        <div class="envelope-front">
          <span class="seal-heart">❤</span>
          <p>${escapeHtml(t.letterTap)}</p>
        </div>
        <div class="letter-paper">
          <p class="letter-text">${escapeHtml(letterMessage)}</p>
          <p class="letter-sign">${escapeHtml(senderName)}</p>
        </div>
      </div>
    </section>

    <!-- 3. Memory Lane -->
    ${memoryHtml}

    <!-- 4. Scratch & Discover -->
    <section class="card section-block">
      <h2 class="sec-title">${escapeHtml(t.scratchTitle)}</h2>
      <p class="sec-hint">${escapeHtml(t.scratchHint)}</p>
      <div class="scratch-wrap">
        <div class="scratch-secret">
          <span class="secret-icon">🎉</span>
          <p>${escapeHtml(scratchSecret)}</p>
        </div>
        <canvas id="scratch-canvas" class="scratch-canvas" width="300" height="130"></canvas>
      </div>
    </section>

    <!-- 5. Open Your Gift -->
    <section class="card section-block">
      <h2 class="sec-title">${escapeHtml(t.giftTitle)}</h2>
      <p class="sec-hint">${escapeHtml(t.giftHint)}</p>
      <div id="gift-box" class="gift-box" role="button" tabindex="0">
        <div class="gift-lid"><div class="gift-bow"></div></div>
        <div class="gift-base"></div>
        <div class="gift-reward">
          <span class="reward-star">🎁</span>
          <p>${escapeHtml(giftReveal)}</p>
        </div>
      </div>
    </section>

    <!-- 6. Fun Zone: Quiz, Puzzle & Spin Wheel -->
    <section class="card section-block">
      <h2 class="sec-title">${escapeHtml(t.funTitle)}</h2>
      <div class="tab-bar">
        <button type="button" class="tab-btn active" data-tab="quiz">${escapeHtml(t.tabQuiz)}</button>
        <button type="button" class="tab-btn" data-tab="puzzle">${escapeHtml(t.tabPuzzle)}</button>
        <button type="button" class="tab-btn" data-tab="wheel">${escapeHtml(t.tabWheel)}</button>
      </div>

      <div id="pane-quiz" class="tab-pane active">
        <p class="quiz-q">${escapeHtml(quizQuestion)}</p>
        <button type="button" id="quiz-btn" class="btn-outline">${escapeHtml(t.quizRevealBtn)}</button>
        <p id="quiz-ans" class="quiz-ans hidden">${escapeHtml(quizAnswer)}</p>
      </div>

      <div id="pane-puzzle" class="tab-pane">
        <p class="sec-hint" id="puzzle-status" data-win="${escapeAttr(t.puzzleWin)}">${escapeHtml(t.puzzleHint)}</p>
        <div id="puzzle-grid" class="puzzle-grid"></div>
      </div>

      <div id="pane-wheel" class="tab-pane">
        <div class="wheel-wrap">
          <div class="wheel-pointer">▼</div>
          <div id="spin-wheel" class="spin-wheel" data-items="${escapeAttr(wheelItems)}"></div>
        </div>
        <button type="button" id="spin-btn" class="btn-gold small-btn">${escapeHtml(t.spinBtn)}</button>
        <p id="wheel-result" class="wheel-result"></p>
      </div>
    </section>

    <!-- 7. Wish Garden -->
    <section class="card section-block garden-card">
      <h2 class="sec-title">${escapeHtml(t.gardenTitle)}</h2>
      <p class="sec-hint">${escapeHtml(t.gardenHint)}</p>
      <div class="stars-sky">
        <button type="button" class="star-node" data-wish="${escapeAttr(starWish1)}">★</button>
        <button type="button" class="star-node" data-wish="${escapeAttr(starWish2)}">★</button>
        <button type="button" class="star-node" data-wish="${escapeAttr(starWish3)}">★</button>
      </div>
      <div id="star-wish-display" class="star-wish-box">${escapeHtml(starWish1)}</div>
    </section>

    <!-- 8. Photo Booth -->
    <section class="card section-block">
      <h2 class="sec-title">${escapeHtml(t.boothTitle)}</h2>
      <p class="sec-hint">${escapeHtml(t.boothHint)}</p>
      <div id="booth-frame" class="booth-frame frame-gold">
        <span id="booth-prop" class="booth-prop">👑</span>
        ${boothImgHtml}
        <div class="booth-banner">${escapeHtml(t.hbdBanner)} ${escapeHtml(title)}</div>
      </div>
      <div class="booth-controls">
        <button type="button" class="chip-btn active" data-frame="frame-gold">${escapeHtml(t.frameGold)}</button>
        <button type="button" class="chip-btn" data-frame="frame-neon">${escapeHtml(t.frameNeon)}</button>
        <button type="button" class="chip-btn" data-frame="frame-rose">${escapeHtml(t.frameRose)}</button>
      </div>
      <div class="booth-controls">
        <button type="button" class="prop-btn active" data-prop="👑">${escapeHtml(t.propCrown)}</button>
        <button type="button" class="prop-btn" data-prop="🥳">${escapeHtml(t.propHat)}</button>
        <button type="button" class="prop-btn" data-prop="😎">${escapeHtml(t.propShades)}</button>
      </div>
    </section>

    <!-- 9. Final Surprise: Fireworks & Final Message -->
    <footer class="card section-block finale-card">
      <h2 class="sec-title">${escapeHtml(t.finalTitle)}</h2>
      <p class="final-msg">${escapeHtml(finalMessage)}</p>
      <button type="button" id="fireworks-btn" class="btn-gold">${escapeHtml(t.fireworksBtn)}</button>
    </footer>
  </main>
</body>
</html>`;

  return { "index.html": html };
}