// =====================================================================
// home-lux.ts : homepage ka JavaScript (browser mein chalta hai)
//
// HTML (index.astro) sirf dhancha banata hai. Yeh file use "zinda" banati hai:
//   1) Cinema slideshow: slides apne aap badalna (pill ki progress line bharte hi), tabs click, swipe,
//      aur photo ke rang se pill/glow ka rang
//   2) Cards ka side se slide-in hona
//   3) Feature card click par sunehri line
//   4) FAQ khulna/band hona
//   5) WhatsApp message occasion ke hisaab se badalna
//   6) Scroll ke saath photo ka halka sarakna + "How it works" rail ka bharna
//
// Zaroori niyam: yahan koi inline style attribute nahi likhte (site ki security CSP
// isse rokti hai). Hum sirf CSS ke "custom property" (jaise --x, --p, --fill)
// set karte hain aur class lagate/hatate hain. Asli design lux.css mein hai.
//
// Aur yeh sab "optional" hai: agar yeh file kisi wajah se na chale,
// to bhi page ka poora content dikhta rahega.
// =====================================================================

const root = document.documentElement; // poora page (html tag)

// html par "lx-js" class lagate hain. CSS isse jaanti hai ki JS chal raha hai,
// aur tabhi cards ko chhupa ke animation se laati hai. (JS na chale to cards chhupte hi nahi.)
root.classList.add("lx-js");

// Kuch log phone/computer mein "motion kam karo" setting on rakhte hain.
// Unke liye hum auto-slide aur animation band rakhte hain.
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------------
// 1) CINEMA SLIDESHOW
// ---------------------------------------------------------------------
const cinema = document.querySelector<HTMLElement>("[data-cinema]");
if (cinema) {
  // Saari slides, saare tabs, dock, pill (active tab ke peeche ka gola), aur bahar ka frame (swipe ke liye).
  const slides = [...cinema.querySelectorAll<HTMLElement>(".lx-slide")];
  const tabs = [...cinema.querySelectorAll<HTMLButtonElement>(".lx-tab")];
  const dock = cinema.querySelector<HTMLElement>(".lx-dock");
  const pill = cinema.querySelector<HTMLElement>(".lx-pill");
  const frameEl = cinema.querySelector<HTMLElement>(".lx-frame");
  let cur = 0; // abhi kaun si slide dikh rahi hai (0 = pehli)

  // ---- Photo ka rang nikalna (aura + pill ke pastel ke liye) ----
  // Har photo ko 8x8 pixel ke chhote canvas par chhota karke saare pixel ka average rang lete hain.
  // Yeh sirf apni site ki photo par chalta hai (alag site ki photo par canvas block ho jaata hai; tab default champagne rehta hai).
  const tints: ([number, number, number] | null)[] = slides.map(() => null);
  const readTint = (img: HTMLImageElement, i: number) => {
    try {
      const c = document.createElement("canvas");
      c.width = 8;
      c.height = 8;
      const g = c.getContext("2d");
      if (!g) return;
      g.drawImage(img, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data;
      let r = 0;
      let gr = 0;
      let b = 0;
      for (let k = 0; k < d.length; k += 4) {
        r += d[k] ?? 0;
        gr += d[k + 1] ?? 0;
        b += d[k + 2] ?? 0;
      }
      const n = d.length / 4;
      tints[i] = [Math.round(r / n), Math.round(gr / n), Math.round(b / n)];
      if (i === cur) applyTint();
    } catch {
      // canvas se padh nahi paye: koi baat nahi, default rang rehta hai
    }
  };
  slides.forEach((s, i) => {
    const img = s.querySelector<HTMLImageElement>(".lx-bg-img");
    if (!img) return;
    if (img.complete && img.naturalWidth > 0) readTint(img, i);
    else img.addEventListener("load", () => readTint(img, i), { once: true });
  });
  // mix(rang, safed, hissa): rang ko safed ki taraf khinchta hai. Jitna bada hissa utna halka pastel.
  const mix = (c: number[], w: number) =>
    `rgb(${c.map((v) => Math.round(v + (255 - v) * w)).join(",")})`;
  const applyTint = () => {
    const c = tints[cur];
    if (!c) return;
    cinema.style.setProperty("--aura", `rgba(${c[0]},${c[1]},${c[2]},0.4)`); // peeche ka glow
    cinema.style.setProperty("--t1", mix(c, 0.85)); // pill ka halka pastel
    cinema.style.setProperty("--t2", mix(c, 0.55)); // pill ka gehra pastel
  };

  // ---- Pill ko active tab ke peeche le jaana ----
  // --x = tab kitna baayen se hai, --w = tab kitna chauda hai. CSS inhe use karke pill sarkati hai.
  const movePill = () => {
    const t = tabs[cur];
    if (!pill || !t) return;
    pill.style.setProperty("--x", `${t.offsetLeft}px`);
    pill.style.setProperty("--w", `${t.offsetWidth}px`);
    // Tabs zyada hon aur dock scroll ho raha ho to active tab ko dock ke beech mein laao
    if (dock) dock.scrollTo({ left: t.offsetLeft - (dock.clientWidth - t.offsetWidth) / 2, behavior: reduce ? "auto" : "smooth" });
  };

  // ---- Progress line (pill ke andar) ----
  // CSS class "run" lagte hi 4.5 second ki line bharna shuru karti hai. Bharte hi "animationend" aata hai
  // aur hum agli slide dikhate hain: isliye line aur slide ka badalna hamesha ek saath rehta hai.
  // "Motion kam" setting wale ke liye auto-slide band hai (sirf tab se badalta hai).
  const restartProgress = () => {
    if (!pill || reduce || slides.length < 2) return;
    pill.classList.remove("run");
    void pill.offsetWidth; // reflow trick: browser animation ko dobara shuru karta hai
    pill.classList.add("run");
  };
  pill?.addEventListener("animationend", (e) => {
    if ((e as AnimationEvent).animationName === "lx-prog") show(cur + 1);
  });

  // Slide number n dikhao. Aakhri ke baad wapas pehli par (gol ghoomta hai).
  const show = (n: number) => {
    cur = (n + slides.length) % slides.length;
    slides.forEach((s, i) => {
      const on = i === cur;
      s.classList.toggle("is-active", on); // CSS is class se slide dikhati hai
      s.tabIndex = on ? 0 : -1; // keyboard sirf dikhti slide par ruke
      s.setAttribute("aria-hidden", on ? "false" : "true"); // screen reader ke liye
    });
    tabs.forEach((b, i) => {
      b.classList.toggle("is-active", i === cur);
      b.setAttribute("aria-selected", i === cur ? "true" : "false");
    });
    movePill();
    applyTint();
    restartProgress();
  };

  // Tab par click -> wahi slide.
  tabs.forEach((b, i) =>
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      show(i);
    }),
  );
  // Screen ka size ya font badle to pill ki jagah dobara naapo.
  window.addEventListener("resize", movePill);
  document.fonts?.ready.then(movePill);
  movePill();
  applyTint();
  restartProgress();

  // Phone par swipe: ungli baayen khinchi to agli slide, daayen khinchi to pichli.
  // 40 pixel se kam hilne ko swipe nahi maante (galti se chhoo gaya ho sakta hai).
  if (frameEl && slides.length > 1) {
    let startX = 0; // ungli kahan rakhi thi
    frameEl.addEventListener(
      "touchstart",
      (e) => {
        startX = e.changedTouches[0]?.screenX ?? 0;
      },
      { passive: true },
    );
    frameEl.addEventListener(
      "touchend",
      (e) => {
        const diff = (e.changedTouches[0]?.screenX ?? 0) - startX;
        if (Math.abs(diff) > 40) show(diff < 0 ? cur + 1 : cur - 1);
      },
      { passive: true },
    );
  }

  // Mouse ya keyboard focus slideshow par ho to progress line ruk jaati hai (CSS: .is-hold),
  // aur hatne par wahin se chalti hai. Tab chhupa ho tab bhi browser animation rok deta hai.
  const hold = (on: boolean) => cinema.classList.toggle("is-hold", on);
  cinema.addEventListener("mouseenter", () => hold(true));
  cinema.addEventListener("mouseleave", () => hold(false));
  cinema.addEventListener("focusin", () => hold(true));
  cinema.addEventListener("focusout", () => hold(false));
}

// ---------------------------------------------------------------------
// 2) CARDS KA SIDE SE SLIDE-IN (jab scroll karke screen par aayein)
// data-scrub wale saare cards (templates + features).
// IntersectionObserver = browser ka built-in "yeh element screen par aaya?" check.
// Aate hi "is-in" class lagti hai, aur CSS use baayen/daayen se andar laati hai.
// ---------------------------------------------------------------------
const scrub = [...document.querySelectorAll<HTMLElement>("[data-scrub]")];
if ("IntersectionObserver" in window && !reduce) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          e.target.classList.add("is-in");
          io.unobserve(e.target); // ek baar aa gaya to dobara dekhne ki zaroorat nahi
        }
    },
    { threshold: 0.15 }, // card ka 15% dikhe tab trigger
  );
  scrub.forEach((el) => io.observe(el));
} else {
  // Purana browser ya "motion kam" setting: seedha sab dikha do.
  scrub.forEach((el) => el.classList.add("is-in"));
}

// ---------------------------------------------------------------------
// 3) FEATURE CARDS: click par sunehri line (card kahin nahi jaata)
// ---------------------------------------------------------------------
document.querySelectorAll<HTMLElement>("[data-feature]").forEach((c) => {
  c.addEventListener("click", () => c.classList.toggle("is-on"));
});

// ---------------------------------------------------------------------
// 4) FAQ ACCORDION: ek time par sirf ek jawab khula
// aria-expanded="true" hone par CSS jawab ko kholti hai aur + ko × bana deti hai.
// ---------------------------------------------------------------------
const qs = [...document.querySelectorAll<HTMLButtonElement>("[data-acc] .lx-q")];
qs.forEach((q) =>
  q.addEventListener("click", () => {
    const open = q.getAttribute("aria-expanded") === "true"; // pehle se khula tha?
    qs.forEach((o) => {
      o.setAttribute("aria-expanded", "false"); // sab band
      o.closest(".lx-qa")?.classList.remove("is-open");
    });
    q.setAttribute("aria-expanded", open ? "false" : "true"); // khula tha to band, warna khol do
    // "is-open" class purane browsers ke liye hai jo CSS ":has()" nahi samajhte.
    q.closest(".lx-qa")?.classList.toggle("is-open", !open);
  }),
);

// ---------------------------------------------------------------------
// 5) WHATSAPP MESSAGE: dropdown ke occasion ke hisaab se
// Jaise "Birthday" chuno to message banta hai:
// "Hello, I would like to build a birthday celebration page."
// Owner ka number na ho (digits khaali) to link ko haath nahi lagate.
// ---------------------------------------------------------------------
const sel = document.querySelector<HTMLSelectElement>("[data-occ]");
const wa = document.querySelector<HTMLAnchorElement>("[data-wa]");
if (sel && wa) {
  const digits = wa.dataset.waDigits ?? ""; // sirf ank, jaise 919876543210
  const update = () => {
    if (!digits) return;
    const what = sel.value ? `${sel.value.toLowerCase()} celebration page` : "celebration page";
    // encodeURIComponent: space aur special akshar link mein safe banata hai
    const text = encodeURIComponent(`Hello, I would like to build a ${what}.`);
    wa.setAttribute("href", `https://wa.me/${digits}?text=${text}`);
  };
  sel.addEventListener("change", update);
}

// ---------------------------------------------------------------------
// 6) SCROLL ke saath chalne wali cheezein
//   --p    : har template card ke liye -1 se +1 ki value (card screen ke upar/beech/neeche).
//            CSS isse photo ko 28px upar-neeche sarkati hai (halka parallax asar).
//   --fill : "How it works" rail ke liye 0 se 1 (kitni sunehri bhari). 1 = poori bhari.
// ---------------------------------------------------------------------
const grid = [...document.querySelectorAll<HTMLElement>(".lx-card")];
const rail = document.querySelector<HTMLElement>("[data-rail]");
let ticking = false; // ek frame mein ek hi baar kaam karne ke liye

const frame = () => {
  ticking = false;
  const vh = window.innerHeight; // screen ki unchai
  if (!reduce)
    for (const c of grid) {
      const r = c.getBoundingClientRect(); // card abhi screen par kahan hai
      if (r.bottom < -60 || r.top > vh + 60) continue; // screen se door hai to chhod do (speed ke liye)
      // card ka beech screen ke beech mein ho to 0, upar ho to -1, neeche ho to +1
      const p = ((r.top + r.height / 2) / vh - 0.5) * 2;
      c.style.setProperty("--p", Math.max(-1, Math.min(1, p)).toFixed(3));
    }
  if (rail) {
    const r = rail.getBoundingClientRect();
    // Rail ka upar wala hissa screen ke 65% tak pahunche to bharna shuru; poori rail guzre to 1.
    const f = (vh * 0.65 - r.top) / Math.max(1, r.height);
    // "motion kam" setting wale ko rail pehle se poori bhari dikhate hain.
    rail.style.setProperty("--fill", Math.max(0, Math.min(1, reduce ? 1 : f)).toFixed(3));
  }
};

// Scroll har pal bahut baar aata hai. requestAnimationFrame se hum kaam
// sirf screen ke har refresh par ek baar karte hain, taaki page atke nahi.
const queue = () => {
  if (!ticking) {
    ticking = true;
    requestAnimationFrame(frame);
  }
};
// passive: true = browser ko batata hai ki hum scroll rokenge nahi (smooth scroll rehta hai).
window.addEventListener("scroll", queue, { passive: true });
window.addEventListener("resize", queue, { passive: true });
frame(); // page khulte hi ek baar chala do

// ---------------------------------------------------------------------
// 7) OCCASION DECK (max 4 cards, ek hi jagah se neeche phailte hain)
// Shuru mein saare cards ek hi jagah ek ke peeche rakhe hain. Jaise page scroll hota hai, wo ek-ek karke
// neeche apni jagah par phailte hain. Yeh SCREEN KI POSITION se chalta hai (timing se nahi):
// upar scroll karo to cards wapas sikud jaate hain. Page ko "pin" nahi karte, isliye scroll
// kabhi atakta ya rukta nahi, section normal tarah se guzar jaata hai.
// Sirf transform badalte hain (CSSOM; inline attribute nahi), isliye CSP ka niyam nahi tootta.
// JS na chale / motion kam setting par cards seedhi list rehte hain.
// ---------------------------------------------------------------------
const deckRoot = document.querySelector<HTMLElement>("[data-deck]");
if (deckRoot && !reduce) {
  const list = deckRoot.querySelector<HTMLElement>(".lx-dlist");
  const dcards = [...deckRoot.querySelectorAll<HTMLElement>(".lx-dc")];
  const GAP = 16; // cards ke beech ki jagah (px), CSS ke gap jitni
  const PEEK = 9; // ek ke peeche rakhe card ki jhalak (px)
  let h = 0; // ek card ki unchai
  let live = false;
  let target: number[] = []; // har card ka 0..1 (0 = stack mein, 1 = apni jagah), screen ki position se nikla
  let shown: number[] = []; // jo abhi dikh raha hai (target ke peeche-peeche narmi se chalta hai)
  let running = false;
  const cl = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
  const ease = (t: number) => t * t * (3 - 2 * t); // shuru aur ant mein dheema, beech mein tez

  const place = () => {
    const n = dcards.length;
    dcards.forEach((card, i) => {
      const k = shown[i] ?? 1;
      const y = (1 - k) * (i * PEEK) + k * (i * (h + GAP)); // stack se apni jagah tak
      const sc = 1 - (1 - k) * i * 0.03; // stack mein peeche wale cards thode chhote
      card.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${sc.toFixed(4)})`;
      card.style.zIndex = String(n - i); // pehla card sabse upar
    });
  };
  // Har card ki apni jagah (slot) jab screen ke neeche se upar aati hai tab wo card phailta hai.
  // Isliye user ko HAR card apni aankhon ke saamne ek-ek karke khulta dikhta hai, chahe section kitna bhi lamba ho.
  const readTarget = () => {
    const top = deckRoot.getBoundingClientRect().top;
    const vh = window.innerHeight;
    target = dcards.map((_, i) => {
      if (i === 0) return 1;
      const slotTop = top + i * (h + GAP);
      return ease(cl((vh * 0.98 - slotTop) / (vh * 0.4), 0, 1));
    });
  };
  // Narmi: shown dheere-dheere target tak jaata hai, isliye jhatka nahi lagta (tez scroll par bhi smooth).
  const tick = () => {
    let busy = false;
    shown = shown.map((v, i) => {
      const t = target[i] ?? 1;
      const nv = v + (t - v) * 0.2;
      if (Math.abs(t - nv) < 0.0005) return t;
      busy = true;
      return nv;
    });
    place();
    if (busy) requestAnimationFrame(tick);
    else running = false;
  };
  const kick = () => {
    if (!live) return;
    readTarget();
    if (!running) {
      running = true;
      requestAnimationFrame(tick);
    }
  };
  const measure = () => {
    live = false;
    deckRoot.classList.remove("is-live");
    for (const c of dcards) c.style.removeProperty("transform");
    list?.style.removeProperty("height");
    deckRoot.style.removeProperty("--deck-h");
    if (dcards.length < 2 || !list) return;
    h = Math.max(...dcards.map((c) => c.offsetHeight));
    deckRoot.style.setProperty("--deck-h", `${h}px`);
    list.style.height = `${dcards.length * h + (dcards.length - 1) * GAP}px`;
    deckRoot.classList.add("is-live");
    live = true;
    readTarget();
    shown = [...target];
    place();
  };
  window.addEventListener("scroll", kick, { passive: true });
  window.addEventListener("resize", measure);
  document.fonts?.ready.then(measure);
  measure();
}
