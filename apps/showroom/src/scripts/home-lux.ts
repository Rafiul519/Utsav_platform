// Homepage behaviours for the light-luxury theme. No inline styles: only custom properties and class toggles.
// Everything is optional. If this file never runs, the page still shows all content.

const root = document.documentElement;
root.classList.add("lx-js");
const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// --- Cinema ---
const cinema = document.querySelector<HTMLElement>("[data-cinema]");
if (cinema) {
  const slides = [...cinema.querySelectorAll<HTMLElement>(".lx-slide")];
  const tabs = [...cinema.querySelectorAll<HTMLButtonElement>(".lx-tab")];
  const pill = cinema.querySelector<HTMLElement>(".lx-pill");
  let cur = 0;
  let hold = false;

  const movePill = () => {
    const t = tabs[cur];
    if (!pill || !t) return;
    pill.style.setProperty("--x", `${t.offsetLeft}px`);
    pill.style.setProperty("--w", `${t.offsetWidth}px`);
    // Update glowing pastel pill color (pg0, pg1, pg2, pg3)
    pill.className = `lx-pill pg${cur}`;
  };
  const show = (n: number) => {
    cur = (n + slides.length) % slides.length;
    slides.forEach((s, i) => {
      const on = i === cur;
      s.classList.toggle("is-active", on);
      s.tabIndex = on ? 0 : -1;
      s.setAttribute("aria-hidden", on ? "false" : "true");
    });
    tabs.forEach((b, i) => {
      b.classList.toggle("is-active", i === cur);
      b.setAttribute("aria-selected", i === cur ? "true" : "false");
    });
    movePill();
  };
  tabs.forEach((b, i) => b.addEventListener("click", () => show(i)));
  window.addEventListener("resize", movePill);
  document.fonts?.ready.then(movePill);
  movePill();

  if (slides.length > 1 && !reduce) {
    cinema.addEventListener("mouseenter", () => (hold = true));
    cinema.addEventListener("mouseleave", () => (hold = false));
    cinema.addEventListener("focusin", () => (hold = true));
    cinema.addEventListener("focusout", () => (hold = false));
    window.setInterval(() => {
      if (!hold && !document.hidden) show(cur + 1);
    }, 4500);
  }
}

// --- Scroll reveal for cards ---
const scrub = [...document.querySelectorAll<HTMLElement>("[data-scrub]")];
if ("IntersectionObserver" in window && !reduce) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        }
    },
    { threshold: 0.15 },
  );
  scrub.forEach((el) => io.observe(el));
} else {
  scrub.forEach((el) => el.classList.add("is-in"));
}

// --- Feature cards: gold line draws on click, card does not navigate ---
document.querySelectorAll<HTMLElement>("[data-feature]").forEach((c) => {
  c.addEventListener("click", () => c.classList.toggle("is-on"));
});

// --- FAQ accordion: one open at a time ---
const qs = [...document.querySelectorAll<HTMLButtonElement>("[data-acc] .lx-q")];
qs.forEach((q) =>
  q.addEventListener("click", () => {
    const open = q.getAttribute("aria-expanded") === "true";
    qs.forEach((o) => o.setAttribute("aria-expanded", "false"));
    q.setAttribute("aria-expanded", open ? "false" : "true");
  }),
);

// --- WhatsApp message follows the chosen occasion ---
const sel = document.querySelector<HTMLSelectElement>("[data-occ]");
const wa = document.querySelector<HTMLAnchorElement>("[data-wa]");
if (sel && wa) {
  const base = wa.getAttribute("href") ?? "#";
  const digits = wa.dataset.waDigits ?? "";
  const update = () => {
    if (!digits) return;
    const what = sel.value ? `${sel.value.toLowerCase()} celebration page` : "celebration page";
    const text = encodeURIComponent(`Hello, I would like to build a ${what}.`);
    wa.setAttribute("href", `https://wa.me/${digits}?text=${text}`);
  };
  sel.addEventListener("change", update);
  if (!digits) wa.setAttribute("href", base);
}

// --- Scroll-linked: card image drift (--p), timeline rail (--fill), and Occasion Deck (--open) ---
const grid = [...document.querySelectorAll<HTMLElement>(".lx-card")];
const rail = document.querySelector<HTMLElement>("[data-rail]");
const deck = document.querySelector<HTMLElement>("[data-deck]");
const dcards = deck ? [...deck.querySelectorAll<HTMLAnchorElement>("[data-dcard]")] : [];

let ticking = false;
const frame = () => {
  ticking = false;
  const vh = window.innerHeight;

  if (!reduce) {
    for (const c of grid) {
      const r = c.getBoundingClientRect();
      if (r.bottom < -60 || r.top > vh + 60) continue;
      const p = ((r.top + r.height / 2) / vh - 0.5) * 2;
      c.style.setProperty("--p", Math.max(-1, Math.min(1, p)).toFixed(3));
    }
  }

  // Occasion Stacked Deck: sets --open (0 -> 1) and toggles .is-open so only opened cards are clickable
  if (deck && dcards.length > 0) {
    const r = deck.getBoundingClientRect();
    const raw = (vh * 0.78 - r.top) / Math.max(1, r.height * 0.65);
    const open = reduce ? 1 : Math.max(0, Math.min(1, raw));
    deck.style.setProperty("--open", open.toFixed(3));

    dcards.forEach((card, i) => {
      const threshold = i === 0 ? 0 : (i / dcards.length) * 0.85;
      const isOpened = open >= threshold;
      card.classList.toggle("is-open", isOpened);
      card.tabIndex = isOpened ? 0 : -1;
    });
  }

  if (rail) {
    const r = rail.getBoundingClientRect();
    const f = (vh * 0.65 - r.top) / Math.max(1, r.height);
    rail.style.setProperty("--fill", Math.max(0, Math.min(1, reduce ? 1 : f)).toFixed(3));
  }
};

const queue = () => {
  if (!ticking) {
    ticking = true;
    requestAnimationFrame(frame);
  }
};
window.addEventListener("scroll", queue, { passive: true });
window.addEventListener("resize", queue, { passive: true });
frame();
