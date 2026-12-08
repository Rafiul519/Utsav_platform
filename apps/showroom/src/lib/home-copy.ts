// =====================================================================
// home-copy.ts : homepage ke chhote text aur helper functions.
// (Idea dost ke design se liya; sirf homepage (index.astro) ise padhta hai.)
//
// Zaroori niyam: yahan KISI occasion ka naam (birthday/anniversary/baby) hardcode nahi hai.
// Naya occasion (jaise Wedding) folder mein aate hi homepage par apne aap dikhega, code badalne ki zaroorat nahi.
// =====================================================================

// Sirf wahi fields jo helper ko chahiye (poora CatalogTemplate nahi, taaki yeh file simple rahe).
interface TemplateLike {
  slug: string;
  category: string;
  manifest: {
    features?: { [key: string]: boolean | undefined };
    fields?: Array<{ type: string }>;
  };
}

/** Occasion ka intro text. Owner ka apna text pehle; "[square brackets]" wala placeholder kabhi nahi dikhta. */
export function occasionBlurb(intro: string): string {
  const own = intro.trim();
  if (own && !own.startsWith("[")) return own;
  return "Tell us your idea and we will design a private page for it.";
}

/** Is occasion ke templates mein SACH MEIN kya milta hai (manifest se padha hua, jhooth nahi). */
export function includesFor(list: TemplateLike[]): string[] {
  const out: string[] = [];
  if (list.some((t) => (t.manifest.fields ?? []).some((f) => f.type === "photos"))) out.push("Photo gallery");
  if (list.some((t) => t.manifest.features?.music === true)) out.push("Music");
  if (list.some((t) => t.manifest.features?.countdown === true)) out.push("Countdown");
  if (list.some((t) => t.manifest.features?.passwordAllowed === true)) out.push("Password lock");
  return out;
}

/**
 * Grid ke liye max `max` templates. Pehle har occasion se 1 template, phir bachi jagah
 * un occasions se jinke paas abhi sabse zyada templates bache hain.
 * Templates kam hon to grid chhota hi rahta hai (kuch banaya nahi jaata).
 */
export function pickGrid<T extends { slug: string; category: string }>(
  categories: Array<{ slug: string }>,
  all: T[],
  max = 6,
): T[] {
  const queues = categories.map((c) => all.filter((t) => t.category === c.slug));
  const picked: T[] = [];
  for (const q of queues) {
    const first = q.shift();
    if (first && picked.length < max) picked.push(first);
  }
  while (picked.length < max) {
    let best = -1;
    for (let i = 0; i < queues.length; i++) {
      const size = queues[i]?.length ?? 0;
      if (size > 0 && (best === -1 || size > (queues[best]?.length ?? 0))) best = i;
    }
    const next = best === -1 ? undefined : queues[best]?.shift();
    if (!next) break;
    picked.push(next);
  }
  return picked;
}

/** Padhne ka time (minute mein). HTML tags hata ke shabd ginte hain, 200 shabd = 1 minute. */
export function readMinutes(body: string): number {
  const words = body.replace(/<[^>]*>/g, " ").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

/** "baby-shower" -> "Baby shower" */
export function topicLabel(topic: string): string {
  const t = topic.replace(/-/g, " ").trim();
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
}

/** Features: sirf wahi jo templates sach mein karte hain (manifest se milaya gaya). t = title, d = description. */
export const FEATURES: Array<{ t: string; d: string }> = [
  { t: "Your music", d: "Pick a song from our library for your page, with a button so guests can switch it off." },
  { t: "Photo gallery", d: "Share your favourite photos beautifully on every phone." },
  { t: "Event details", d: "Date, time and place, clear for every guest." },
  { t: "Countdown", d: "A live countdown to the big day. On selected templates." },
  { t: "Password lock", d: "An optional password for extra privacy. On selected templates." },
  { t: "English or Hindi", d: "Your page can be written in English or in Hindi." },
];

/** "How it works" ke 4 steps. t = text, b = chhota badge. */
export const STEPS: Array<{ t: string; b: string }> = [
  { t: "Pick a template and send your name and WhatsApp number.", b: "Zero upfront" },
  { t: "We message you. You send names, events and photos.", b: "WhatsApp concierge" },
  { t: "We show a preview, usually within 24 hours.", b: "24h turnaround" },
  { t: "You approve, pay and share your link.", b: "Pay after approval" },
];
