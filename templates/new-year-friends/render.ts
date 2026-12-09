import { escapeAttr, escapeHtml } from "@utsav/shared";

export interface RenderInput {
  data: Record<string, unknown>;
  media: Record<string, { displayPath: string; thumbPath: string; alt: string; width: number; height: number }>;
  lang: "en" | "hi";
  ctx: { siteId: string; buildTime: string; templateVersion: string };
}

// All fixed copy lives here, keyed by language. V1 ships English only;
// a future translation only needs a new key in COPY (and in the manifest).
const COPY = {
  en: {
    envTo: "TO: MY FAVOURITE IDIOTS",
    envFrom: "FROM: THE ONE WHO SURVIVED YOU ALL YEAR",
    envBtn: "OPEN THE EVIDENCE",
    envTap: "Tap the envelope",
    letterDefault: "Congratulations! You made it through another year without getting blocked by each other.",
    letterBtn: "START THE CAMERA",
    clickWord: "CLICK!",
    mainTitle: "ONE MORE YEAR OF NONSENSE.",
    rollLabel: "THE FRIENDSHIP ROLL",
    developBtn: "DEVELOP OUR MEMORIES",
    skip: "Skip intro",
    prev: "Back",
    next: "Next",
    frame: "FRAME",
    frames: "All frames",
    close: "Close",
    tagline: "SAME IDIOTS. NEW YEAR. MORE STORIES.",
    f: {
      roll: ["THE CAMERA ROLL", "Our year in photos", "Proof that we should never be left unsupervised."],
      guess: ["GUESS THE IDIOT", "Who is behind the blur?", "Tap a name. Be honest."],
      evidence: ["THE EMBARRASSING EVIDENCE", "Please don't show these photos to anyone else.", "Tap a photo to read the case note."],
      likely: ["WHO'S MOST LIKELY TO?", "Pick one name per question.", "No appeals. The jury has spoken."],
      awards: ["FRIENDSHIP AWARDS", "Official certificates. Nobody asked for them.", "Tap a sealed certificate to open it."],
      quiz: ["THE FRIENDSHIP QUIZ", "How well do you know this group?", "No cheating. We will know."],
      predict: ["PREDICT YOUR FRIENDS", "The machine sees everything.", "Tap the button. Accept your fate."],
      openwhen: ["OPEN WHEN...", "Four envelopes. Open them in order or don't.", "Tap an envelope."],
      scratch: ["SCRATCH THE SECRET", "Rub the card with your finger.", "Something is hiding under there."],
      bucket: ["OUR NEW YEAR BUCKET LIST", "Promises we will probably half-keep.", "Tick them off when they actually happen."],
      booth: ["THE MESSAGE BOOTH", "Write a wish or a promise for the new year.", ""],
      game: ["CATCH THE CHAOS", "Catch rolls and stars. Dodge the broken cameras.", "30 seconds. Slide your finger to move."],
      mixtape: ["OUR FRIENDSHIP MIXTAPE", "Press play. Music starts only when you tap.", ""],
      last: ["THE LAST FRAME", "One more photo before the roll runs out.", ""],
      finale: ["HAPPY NEW YEAR, IDIOTS", "", ""]
    },
    rollEmpty: "Empty frame. Save it for a photo you haven't taken yet.",
    open: "Open",
    reveal: "REVEAL",
    again: "PLAY AGAIN",
    guessWho: "Who is this?",
    guessRight: "Correct.",
    guessWrong: "Nope. Try again.",
    guessScore: "Score",
    guessDone: "Roll finished.",
    guessNext: "NEXT PHOTO",
    guessNoNames: "Not enough names to play.",
    caseNote: "CASE NOTE",
    transcript: "GROUP CHAT TRANSCRIPT (UNEDITED)",
    likelyVotes: "votes",
    likelyResult: "Most likely",
    likelyQ: [
      "Who is always late?",
      "Who disappears when the bill arrives?",
      "Who will become rich first?",
      "Who will forget their New Year resolution first?"
    ],
    likelyJoke: [
      "Surprise: no one is surprised.",
      "Magic trick. Wallet vanishes.",
      "Please invest in us then.",
      "Expected before January 3rd."
    ],
    likelySummary: "The jury has spoken.",
    likelyReplay: "VOTE AGAIN",
    awardList: [
      ["CEO of Being Late", "Has never arrived on time. Has several excuses, all of them fresh."],
      ["Professional Overthinker", "Can turn a one-word reply into a three-day investigation."],
      ["Human Food Detector", "Finds the best food place within seconds. Cannot find the exit."],
      ["Biggest Drama Department", "Has a plot twist ready for every ordinary day."],
      ["Most Likely to Disappear", "Present at the plan. Absent at the plan."],
      ["Group's Free Therapist", "Listens to everyone. Charges nothing. Needs a holiday."]
    ],
    awardWinner: "AWARDED TO",
    awardSeal: "OFFICIAL. PROBABLY.",
    awardNoName: "The committee",
    awardNote: "Winner names come from the friend list, in order, unless the creator picked them.",
    quizScoreWord: "Score",
    quizRight: "Correct. Annoying, but correct.",
    quizWrong: "Wrong. The right answer was",
    quizNext: "NEXT QUESTION",
    quizFinish: "SEE RESULT",
    quizTiers: [
      "Stranger with a group chat invite.",
      "Acquaintance. Needs more snacks with us.",
      "Solid friend. Mildly dangerous.",
      "Certified idiot. Welcome home."
    ],
    quizReplay: "TRY AGAIN",
    predictBtn: "PRINT A PREDICTION",
    predictAgain: "ANOTHER ONE",
    predictHead: "PREDICTION RECEIPT",
    predictFoot: "NO REFUNDS. NO APPEALS.",
    predictions: [
      "{n} will say 'five minutes' and mean forty.",
      "{n} will start a diet on Monday and end it on Monday.",
      "{n} will reply to this message in three business days.",
      "{n} will say 'I'm not hungry' and then eat half of your plate.",
      "{n} will cancel plans and ask what happened.",
      "{n} will find a new favourite song and play it 400 times.",
      "{n} will say 'this is the last one' and order another.",
      "{n} will take twelve photos and look like a stranger in all of them.",
      "{n} will promise to wake up early on 1 January.",
      "{n} will get lost with the map open.",
      "{n} will say 'I told you so' at least twice.",
      "{n} will vanish when the bill arrives. Again."
    ],
    openWhenTitles: ["when you're missing us", "when life gets annoying", "when you need a laugh", "when you think nobody cares"],
    openWhenDefaults: [
      "Look at the camera roll. Then message the group. We will pretend we were busy.",
      "Breathe. Complain to us. We have time and snacks.",
      "Go to the Embarrassing Evidence. Every single photo is still legal.",
      "You are on this roll. That alone means we looked for you."
    ],
    openWhenFrom: "from",
    openWhenClose: "FOLD IT BACK",
    scratchHint: "Scratch here",
    scratchBtn: "REVEAL IT FOR ME",
    scratchDone: "Revealed.",
    bucketDefaults: [
      "One group trip.",
      "One midnight food adventure.",
      "One proper group photograph.",
      "One day without cancelling plans.",
      "One memory we haven't made yet."
    ],
    bucketCount: "done",
    bucketAllDone: "All done. We lied. Make a new list.",
    bucketSaved: "Ticks are saved on this device only.",
    boothBanner: "SAVED ON THIS DEVICE ONLY. Nobody else can see these messages. They are not sent or shared anywhere.",
    boothName: "Your name (optional)",
    boothMsg: "Your wish or promise",
    boothSave: "SAVE ON THIS DEVICE",
    boothSaved: "Saved on this device only. Not shared with anyone.",
    boothEmpty: "Nothing saved yet. Write something first.",
    boothList: "SAVED ON THIS DEVICE",
    boothDelete: "Delete",
    boothNone: "No messages saved yet.",
    boothDraft: "Your draft is kept here until you save it.",
    boothAnon: "Someone",
    gameStart: "START (30s)",
    gameScore: "Score",
    gameTime: "Time",
    gameOver: "TIME UP",
    gameDefaults: [
      "{score}. Even the broken camera is embarrassed.",
      "{score}. Respectable, for this group.",
      "{score}. Okay, show-off."
    ],
    gameMove: "Use arrow keys or drag to move",
    mixHouse: "No songs were picked, so these are three Utsav house tunes (synthesized melodies, not real songs).",
    mixHouseTag: "UTSAV HOUSE TUNE",
    mixPlay: "PLAY",
    mixStop: "STOP",
    mixNow: "Now playing",
    mixMute: "MUTE",
    mixUnmute: "UNMUTE",
    mixSide: "SIDE A",
    mixMemoryDefault: "A tune from our tape.",
    lastDevelop: "TAP TO DEVELOP",
    lastDevelopTap: "TAP TO DEVELOP",
    lastLine: "We didn't have a perfect year. But at least we had each other to make it worse.",
    lastEmpty: "The last frame is still empty. Go make a memory and shoot it.",
    lastCaption: "inside joke",
    finaleKicker: "MIDNIGHT IN",
    finaleDays: "DAYS",
    finaleHours: "HRS",
    finaleMins: "MIN",
    finaleSecs: "SEC",
    finaleHappy: "HAPPY NEW YEAR, IDIOTS",
    finaleEarly: "SEE IT EARLY",
    finaleReplay: "REPLAY OUR YEAR",
    finaleSigned: "Signed,",
    sheetTitle: "Contact sheet",
    lightClose: "Close photo",
    lightPrev: "Previous photo",
    lightNext: "Next photo",
    photoAlt: "Friends photo",
    noscript: "This film needs JavaScript to run. All frames are listed below."
  }
} as const;

type Lang = keyof typeof COPY;

export function render(input: RenderInput): Record<string, string> {
  const { data, media, lang, ctx } = input;
  const C = COPY[(lang as Lang) in COPY ? (lang as Lang) : "en"];
  const base = `/_t/new-year-friends/${ctx.templateVersion}`;

  const str = (k: string): string => (typeof data[k] === "string" ? (data[k] as string).trim() : "");
  const lines = (k: string, max: number): string[] =>
    str(k)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, max);
  const ids = (k: string): string[] =>
    Array.isArray(data[k]) ? (data[k] as unknown[]).filter((v): v is string => typeof v === "string" && Boolean(media[v])) : [];
  const parts = (s: string): string[] => s.split("|").map((p) => p.trim());
  const E = escapeHtml;
  const A = escapeAttr;

  const groupName = str("title") || "The Group";
  const sender = str("senderName");
  const names = lines("friendNames", 8);
  if (names.length === 0) names.push("Friend one", "Friend two");

  // Year shown on the title card: December means the year that is about to start.
  const cd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str("countdownDate"));
  const buildYear = Number(String(ctx.buildTime).slice(0, 4)) || 2027;
  const year = cd ? (Number(cd[2]) === 12 ? Number(cd[1]) + 1 : Number(cd[1])) : buildYear;
  const cdTime = /^\d{2}:\d{2}$/.test(str("countdownTime")) ? str("countdownTime") : "00:00";
  const cdStamp = cd ? `${str("countdownDate")}T${cdTime}` : "";

  // ---------- Frame 1: roll ----------
  const rollIds = ids("photos");
  const caps = lines("photoCaptions", 40).map(parts);
  const rollItems = rollIds
    .map((id, i) => {
      const m = media[id];
      const cap = caps[i]?.[0] ?? "";
      const date = caps[i]?.[1] ?? "";
      return `<li><button type="button" class="shot" data-i="${i}" data-full="${A(m.displayPath)}" data-cap="${A(cap)}" data-date="${A(date)}" data-alt="${A(m.alt || C.photoAlt)}"><span class="shot-no">${String(i + 1).padStart(2, "0")}</span><img src="${A(m.thumbPath)}" width="${m.width}" height="${m.height}" alt="${A(m.alt || C.photoAlt)}" loading="lazy" decoding="async">${date ? `<span class="stamp">${E(date)}</span>` : ""}</button>${cap ? `<p class="shot-cap">${E(cap)}</p>` : ""}</li>`;
    })
    .join("");
  const rollHtml =
    rollIds.length > 0
      ? `<ul class="roll" id="roll">${rollItems}</ul>`
      : `<p class="empty-frame">${E(C.rollEmpty)}</p>`;

  // ---------- Frame 2: guess ----------
  const gIds = ids("guessPhotos");
  const gAns = lines("guessAnswers", 10).map(parts);
  const guessItems = gIds
    .map((id, i) => ({ id, who: gAns[i]?.[0] ?? "", roast: gAns[i]?.[1] ?? "" }))
    .filter((g) => g.who.length > 0);
  const guessOptions = [...names];
  for (const g of guessItems) if (!guessOptions.includes(g.who)) guessOptions.push(g.who);
  const hasGuess = guessItems.length > 0 && guessOptions.length >= 2;
  const guessHtml = hasGuess
    ? `<ol class="data" id="guess-data">${guessItems
        .map((g) => {
          const m = media[g.id];
          return `<li data-who="${A(g.who)}" data-roast="${A(g.roast)}" data-src="${A(m.thumbPath)}" data-w="${m.width}" data-h="${m.height}"></li>`;
        })
        .join("")}</ol><ul class="data" id="guess-names">${guessOptions.map((n) => `<li>${E(n)}</li>`).join("")}</ul>
      <div class="guess-stage" id="guess-stage"><div class="guess-photo" id="guess-photo"></div><p class="mono" id="guess-q">${E(C.guessWho)}</p><div class="chips" id="guess-chips"></div><p class="fb" id="guess-fb" aria-live="polite"></p><div class="row"><span class="mono" id="guess-score"></span><button type="button" class="btn" id="guess-next" hidden>${E(C.guessNext)}</button></div></div>`
    : "";

  // ---------- Frame 3: evidence ----------
  const eIds = ids("evidencePhotos");
  const eNotes = lines("evidenceNotes", 12);
  const quotes = lines("groupQuotes", 8);
  const hasEvidence = eIds.length > 0 || quotes.length > 0;
  const evHtml = hasEvidence
    ? `${
        eIds.length > 0
          ? `<ul class="sheet" id="evidence">${eIds
              .map((id, i) => {
                const m = media[id];
                const note = eNotes[i] ?? "";
                return `<li><button type="button" class="ev" data-note="${A(note)}" aria-pressed="false"><img src="${A(m.thumbPath)}" width="${m.width}" height="${m.height}" alt="${A(m.alt || C.photoAlt)}" loading="lazy" decoding="async"><span class="ev-note"><b>${E(C.caseNote)}</b> ${E(note || "Details classified.")}</span></button></li>`;
              })
              .join("")}</ul>`
          : ""
      }${
        quotes.length > 0
          ? `<div class="transcript"><p class="mono">${E(C.transcript)}</p><ul>${quotes.map((q) => `<li>${E(q)}</li>`).join("")}</ul></div>`
          : ""
      }`
    : "";

  // ---------- Frame 4: likely ----------
  const likelyHtml = `<ol class="data" id="likely-q">${C.likelyQ
    .map((q, i) => `<li data-q="${A(q)}" data-j="${A(C.likelyJoke[i] ?? "")}"></li>`)
    .join("")}</ol><ul class="data" id="likely-names">${names.map((n) => `<li>${E(n)}</li>`).join("")}</ul><div class="ballot" id="likely-stage"></div>`;

  // ---------- Frame 5: awards ----------
  const winners = lines("awardWinners", 6);
  const awardsHtml = `<ul class="certs" id="certs">${C.awardList
    .map((a, i) => {
      const w = winners[i] || names[i % names.length] || C.awardNoName;
      return `<li><button type="button" class="cert" aria-expanded="false"><span class="cert-sealed"><span class="mono">No. ${String(i + 1).padStart(2, "0")}</span><b>${E(C.open)}</b></span><span class="cert-paper"><span class="mono">${E(C.awardSeal)}</span><b class="cert-name">${E(a[0])}</b><span class="cert-to">${E(C.awardWinner)}</span><span class="cert-winner">${E(w)}</span><span class="cert-cite">${E(a[1])}</span></span></button></li>`;
    })
    .join("")}</ul>${winners.length < 6 ? `<p class="small">${E(C.awardNote)}</p>` : ""}`;

  // ---------- Frame 6: quiz ----------
  const quizRows = lines("quizQuestions", 10)
    .map(parts)
    .filter((p) => p.length >= 3 && p[0] && p[1] && p[2]);
  const hasQuiz = quizRows.length > 0;
  const quizHtml = hasQuiz
    ? `<ol class="data" id="quiz-data">${quizRows
        .map((p) => `<li data-q="${A(p[0])}" data-r="${A(p[1])}" data-w="${A(p.slice(2).filter(Boolean).join("|"))}"></li>`)
        .join("")}</ol><div class="exam" id="quiz-stage"></div>`
    : "";

  // ---------- Frame 7: predictions ----------
  const preds = [...C.predictions, ...lines("extraPredictions", 12)];
  const predictHtml = `<ol class="data" id="pred-data">${preds.map((p) => `<li>${E(p)}</li>`).join("")}</ol><ul class="data" id="pred-names">${names.map((n) => `<li>${E(n)}</li>`).join("")}</ul>
    <div class="machine"><div class="machine-slot" id="pred-slot" aria-live="polite"><p class="receipt" id="pred-receipt" hidden></p></div><button type="button" class="btn" id="pred-btn">${E(C.predictBtn)}</button></div>`;

  // ---------- Frame 8: open when ----------
  const letterKeys = ["letterMissing", "letterAnnoying", "letterLaugh", "letterNobody"];
  const openHtml = `<ul class="envs" id="envs">${letterKeys
    .map((k, i) => {
      const msg = str(k) || C.openWhenDefaults[i];
      return `<li><button type="button" class="env" aria-expanded="false"><span class="env-front"><span class="mono">${String(i + 1).padStart(2, "0")}</span><b>Open ${E(C.openWhenTitles[i])}</b></span><span class="env-letter"><span class="mono">${E(C.openWhenTitles[i])}</span><span class="env-msg">${E(msg)}</span>${sender ? `<span class="hand">${E(C.openWhenFrom)} ${E(sender)}</span>` : ""}</span></button></li>`;
    })
    .join("")}</ul>`;

  // ---------- Frame 9: scratch ----------
  const secret = str("scratchSecret");
  const hasScratch = secret.length > 0;
  const scratchHtml = hasScratch
    ? `<div class="scratch"><p class="scratch-secret" id="scratch-secret">${E(secret)}</p><canvas id="scratch-cv" class="scratch-cv" width="320" height="180" aria-label="${A(C.scratchHint)}"></canvas></div><button type="button" class="btn ghost" id="scratch-btn">${E(C.scratchBtn)}</button>`
    : "";

  // ---------- Frame 10: bucket ----------
  const bucket = lines("bucketList", 8);
  const bucketItems = bucket.length > 0 ? bucket : [...C.bucketDefaults];
  const bucketHtml = `<ul class="notebook" id="bucket">${bucketItems
    .map((b, i) => `<li><label><input type="checkbox" data-i="${i}"><span>${E(b)}</span></label></li>`)
    .join("")}</ul><p class="mono" id="bucket-count"></p><p class="small" id="bucket-done" hidden>${E(C.bucketAllDone)}</p><p class="small">${E(C.bucketSaved)}</p>`;

  // ---------- Frame 11: booth ----------
  const boothHtml = `<p class="local-banner" role="note">${E(C.boothBanner)}</p>
    <div class="booth"><label class="lbl" for="booth-name">${E(C.boothName)}</label><input id="booth-name" class="field" type="text" maxlength="40" autocomplete="off"><label class="lbl" for="booth-msg">${E(C.boothMsg)}</label><textarea id="booth-msg" class="field" rows="4" maxlength="240"></textarea><p class="small">${E(C.boothDraft)}</p><button type="button" class="btn" id="booth-save">${E(C.boothSave)}</button><p class="fb" id="booth-fb" aria-live="polite"></p></div>
    <p class="mono">${E(C.boothList)}</p><ul class="strip" id="booth-list"></ul><p class="small" id="booth-none">${E(C.boothNone)}</p>`;

  // ---------- Frame 12: game ----------
  const gr = lines("gameResults", 3);
  const gameLines = gr.length === 3 ? gr : [...C.gameDefaults];
  const gameHtml = `<ul class="data" id="game-lines">${gameLines.map((g) => `<li>${E(g)}</li>`).join("")}</ul>
    <div class="game"><div class="hudline mono"><span>${E(C.gameScore)}: <b id="game-score">0</b></span><span>${E(C.gameTime)}: <b id="game-time">30</b></span></div><canvas id="game-cv" class="game-cv" width="320" height="420" aria-label="${A(C.f.game[1])}"></canvas><p class="small">${E(C.gameMove)}</p><p class="fb" id="game-fb" aria-live="polite"></p><button type="button" class="btn" id="game-btn">${E(C.gameStart)}</button></div>`;

  // ---------- Frame 13: mixtape ----------
  const songKeys = ["song1", "song2", "song3", "song4", "song5", "song6"];
  const songNotes = lines("songNotes", 6);
  const chosen = songKeys.map((k, i) => ({ id: str(k), note: songNotes[i] ?? "" })).filter((s) => s.id.length > 0);
  const house = chosen.length === 0;
  const tracks = house ? ["confetti-pop", "nostalgia", "golden-hour"].map((id) => ({ id, note: "" })) : chosen;
  const pretty = (id: string): string => id.replace(/-/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());
  const mixHtml = `${house ? `<p class="small">${E(C.mixHouse)}</p>` : ""}<div class="cassette"><div class="cass-window"><span class="reel" id="reel-a"></span><span class="reel" id="reel-b"></span></div><p class="mono" id="mix-now">${E(C.mixSide)}</p></div>
    <ol class="tracks" id="tracks">${tracks
      .map(
        (t, i) =>
          `<li><span class="mono">${String(i + 1).padStart(2, "0")}</span><span class="trk"><b>${E(pretty(t.id))}</b><i>${E(t.note || C.mixMemoryDefault)}</i>${house ? `<em class="mono">${E(C.mixHouseTag)}</em>` : ""}</span><button type="button" class="btn small-btn" data-id="${A(t.id)}" data-name="${A(pretty(t.id))}">${E(C.mixPlay)}</button></li>`
      )
      .join("")}</ol><div class="row"><button type="button" class="btn ghost" id="mix-mute" aria-pressed="false">${E(C.mixMute)}</button><button type="button" class="btn ghost" id="mix-stop">${E(C.mixStop)}</button></div>`;

  // ---------- Frame 14: last frame ----------
  const finalId = ids("finalPhoto")[0] ?? rollIds[rollIds.length - 1] ?? "";
  const fm = finalId ? media[finalId] : undefined;
  const finalNote = str("finalNote");
  const finalDate = str("finalDate");
  const joke = str("insideJoke");
  const lastHtml = fm
    ? `<div class="last"><button type="button" class="last-photo" id="last-btn" aria-label="${A(C.lastDevelopTap)}"><img src="${A(fm.displayPath)}" width="${fm.width}" height="${fm.height}" alt="${A(fm.alt || C.photoAlt)}" loading="lazy" decoding="async">${finalDate ? `<span class="stamp">${E(finalDate)}</span>` : ""}<span class="develop mono" id="last-hint">${E(C.lastDevelop)}</span></button>${finalNote ? `<p class="hand big">${E(finalNote)}</p>` : ""}<p class="last-line" id="last-line">${E(C.lastLine)}</p>${joke ? `<p class="joke"><span class="mono">${E(C.lastCaption)}</span> ${E(joke)}</p>` : ""}</div>`
    : `<div class="last"><p class="empty-frame">${E(C.lastEmpty)}</p><p class="last-line">${E(C.lastLine)}</p>${joke ? `<p class="joke"><span class="mono">${E(C.lastCaption)}</span> ${E(joke)}</p>` : ""}</div>`;

  // ---------- Frame 15: finale ----------
  const greeting = str("finalGreeting");
  const finaleHtml = `<div class="finale" id="finale" data-at="${A(cdStamp)}"><p class="mono" id="fin-kicker">${E(C.finaleKicker)} ${year}</p><div class="clock" id="fin-clock"><span><b id="fin-d">--</b>${E(C.finaleDays)}</span><span><b id="fin-h">--</b>${E(C.finaleHours)}</span><span><b id="fin-m">--</b>${E(C.finaleMins)}</span><span><b id="fin-s">--</b>${E(C.finaleSecs)}</span></div><div class="fin-happy" id="fin-happy" hidden><h3>${E(C.finaleHappy)}</h3>${greeting ? `<p class="fin-greet">${E(greeting)}</p>` : ""}</div><p class="tag">${E(C.tagline)}</p>${sender ? `<p class="hand">${E(C.finaleSigned)} ${E(sender)}</p>` : ""}<div class="row"><button type="button" class="btn ghost" id="fin-early">${E(C.finaleEarly)}</button><button type="button" class="btn" id="fin-replay">${E(C.finaleReplay)}</button></div></div>`;

  // ---------- Frame registry (optional frames drop out and the count renumbers) ----------
  const defs: { key: string; body: string; cls: string }[] = [
    { key: "roll", body: rollHtml, cls: "roll-frame" },
    { key: "guess", body: guessHtml, cls: "guess-frame" },
    { key: "evidence", body: evHtml, cls: "ev-frame" },
    { key: "likely", body: likelyHtml, cls: "likely-frame" },
    { key: "awards", body: awardsHtml, cls: "awards-frame" },
    { key: "quiz", body: quizHtml, cls: "quiz-frame" },
    { key: "predict", body: predictHtml, cls: "pred-frame" },
    { key: "openwhen", body: openHtml, cls: "open-frame" },
    { key: "scratch", body: scratchHtml, cls: "scratch-frame" },
    { key: "bucket", body: bucketHtml, cls: "bucket-frame" },
    { key: "booth", body: boothHtml, cls: "booth-frame" },
    { key: "game", body: gameHtml, cls: "game-frame" },
    { key: "mixtape", body: mixHtml, cls: "mix-frame" },
    { key: "last", body: lastHtml, cls: "last-frame" },
    { key: "finale", body: finaleHtml, cls: "finale-frame" }
  ].filter((d) => d.body.length > 0);

  const total = defs.length;
  const pad = (n: number): string => String(n).padStart(2, "0");
  const framesHtml = defs
    .map((d, i) => {
      const f = C.f[d.key as keyof typeof C.f];
      const isFin = d.key === "finale";
      return `<section class="frame ${d.cls}" id="f-${d.key}" data-key="${d.key}" data-n="${i}" hidden><header class="fhead"><p class="mono flabel">${C.frame} ${pad(i + 1)} / ${pad(total)} &middot; ${E(f[0])}</p>${isFin ? "" : `<h2>${E(f[1])}</h2>${f[2] ? `<p class="sub">${E(f[2])}</p>` : ""}`}</header><div class="fbody">${d.body}</div></section>`;
    })
    .join("\n");

  const navList = defs
    .map((d, i) => `<li><button type="button" class="navb" data-go="${i}"><span class="mono">${pad(i + 1)}</span><span>${E(C.f[d.key as keyof typeof C.f][0])}</span></button></li>`)
    .join("");

  const i18n: [string, string][] = [
    ["right", C.guessRight],
    ["wrong", C.guessWrong],
    ["score", C.guessScore],
    ["gdone", C.guessDone],
    ["greplay", C.again],
    ["gnonames", C.guessNoNames],
    ["lres", C.likelyResult],
    ["lvotes", C.likelyVotes],
    ["lsum", C.likelySummary],
    ["lreplay", C.likelyReplay],
    ["qscore", C.quizScoreWord],
    ["qright", C.quizRight],
    ["qwrong", C.quizWrong],
    ["qnext", C.quizNext],
    ["qfinish", C.quizFinish],
    ["qreplay", C.quizReplay],
    ["qt0", C.quizTiers[0]],
    ["qt1", C.quizTiers[1]],
    ["qt2", C.quizTiers[2]],
    ["qt3", C.quizTiers[3]],
    ["phead", C.predictHead],
    ["pfoot", C.predictFoot],
    ["pagain", C.predictAgain],
    ["bdone", C.bucketCount],
    ["scdone", C.scratchDone],
    ["bsaved", C.boothSaved],
    ["bempty", C.boothEmpty],
    ["bdel", C.boothDelete],
    ["banon", C.boothAnon],
    ["gstart", C.gameStart],
    ["gagain", C.again],
    ["gover", C.gameOver],
    ["mplay", C.mixPlay],
    ["mstop", C.mixStop],
    ["mnow", C.mixNow],
    ["mmute", C.mixMute],
    ["munmute", C.mixUnmute],
    ["msidea", C.mixSide],
    ["ldev", C.lastDevelop],
    ["fhappy", C.finaleHappy]
  ];
  const i18nHtml = `<div class="data" id="i18n">${i18n.map(([k, v]) => `<span data-k="${k}">${E(v)}</span>`).join("")}</div>`;

  const envMsg = str("envelopeMessage") || C.letterDefault;

  const html = `<!doctype html>
<html lang="${lang === "hi" ? "hi" : "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${E(groupName)} - ${E(C.mainTitle)}</title>
<meta name="theme-color" content="#101216">
<link rel="stylesheet" href="${base}/template.css">
<script src="${base}/assets/music-lib.js" defer></script>
<script src="${base}/template.js" defer></script>
</head>
<body class="no-js" data-site="${A(ctx.siteId)}" data-total="${total}" data-base="${A(base)}">
<div class="grain" aria-hidden="true"></div>
<noscript><p class="noscript">${E(C.noscript)}</p></noscript>

<section id="intro" class="intro" aria-label="${A(C.mainTitle)}">
  <div class="stage" data-stage="envelope">
    <button type="button" class="envelope" id="env-btn" aria-label="${A(C.envBtn)}">
      <span class="env-flap"></span>
      <span class="env-paper"><span class="env-lines mono"><span>${E(C.envTo)}</span><span>${E(C.envFrom)}</span></span></span>
      <span class="env-body"><span class="env-stamp mono">${year}</span></span>
    </button>
    <p class="mono tap">${E(C.envTap)}</p>
  </div>
  <div class="stage" data-stage="letter" hidden>
    <div class="paper-note"><p class="letter-text">${E(envMsg)}</p>${sender ? `<p class="hand">- ${E(sender)}</p>` : ""}</div>
    <button type="button" class="btn" id="letter-btn">${E(C.letterBtn)}</button>
  </div>
  <div class="stage" data-stage="count" hidden>
    <p class="count-num" id="count-num" aria-live="assertive">3</p>
    <p class="mono" id="count-word" data-word="${A(C.clickWord)}"></p>
  </div>
  <div class="stage" data-stage="title" hidden>
    <p class="mono">${E(C.rollLabel)} - ${year}</p>
    <h1>${E(C.mainTitle)}</h1>
    <p class="group-name">${E(groupName)}</p>
    <button type="button" class="btn" id="develop-btn">${E(C.developBtn)}</button>
  </div>
  <button type="button" class="skip mono" id="skip-btn">${E(C.skip)}</button>
  <div class="flash" id="flash" aria-hidden="true"></div>
</section>

<div id="app" class="app" hidden>
  <nav class="rail" id="rail" aria-label="${A(C.frames)}"><p class="mono rail-title">${E(C.sheetTitle)}</p><ol>${navList}</ol></nav>
  <main class="stage-wrap" id="main">
    <div class="hud mono"><span id="hud-count">${C.frame} 01 / ${pad(total)}</span><span class="hud-name">${E(groupName)}</span><button type="button" class="navtoggle" id="sheet-btn" aria-expanded="false">${E(C.frames)}</button></div>
${framesHtml}
  </main>
  <div class="bar"><button type="button" class="barb" id="prev-btn">&larr; ${E(C.prev)}</button><span class="mono bar-count" id="bar-count">01 / ${pad(total)}</span><button type="button" class="barb" id="next-btn">${E(C.next)} &rarr;</button></div>
  <div class="sheet-pop" id="sheet-pop" hidden><button type="button" class="sheet-close" id="sheet-close">${E(C.close)}</button><ol>${navList}</ol></div>
</div>

<div class="lightbox" id="lightbox" hidden role="dialog" aria-modal="true" aria-label="${A(C.photoAlt)}">
  <button type="button" class="lb-close" id="lb-close">${E(C.lightClose)}</button>
  <button type="button" class="lb-prev" id="lb-prev" aria-label="${A(C.lightPrev)}">&larr;</button>
  <figure><img id="lb-img" alt=""><figcaption><span id="lb-cap"></span> <span class="mono" id="lb-date"></span></figcaption></figure>
  <button type="button" class="lb-next" id="lb-next" aria-label="${A(C.lightNext)}">&rarr;</button>
</div>
${i18nHtml}
</body>
</html>
`;

  return { "index.html": html };
}
