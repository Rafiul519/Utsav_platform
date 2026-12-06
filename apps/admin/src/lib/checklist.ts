import type { TemplateManifest } from "@utsav/shared";
import { listRegistry } from "./registry";

export type CkLang = "en" | "hi";

/** The template's manifest (the newest bundled version of this slug), or null for "general" / unknown. */
export function manifestFor(slug: string): TemplateManifest | null {
  const hits = listRegistry().filter((r) => r.slug === slug);
  const last = hits[hits.length - 1];
  if (!last) return null;
  try {
    return JSON.parse(last.manifest) as TemplateManifest;
  } catch {
    return null;
  }
}

/** Long sample answers are left out so the WhatsApp link stays short enough to open everywhere. */
const MAX_EXAMPLE = 45;

const T = {
  en: {
    hello: (n: string) => (n ? `Hello ${n}! 🎉` : "Hello! 🎉"),
    intro: (t: string) =>
      `Thank you for choosing "${t}". To build your page, please send us the following:`,
    generic: "To build your page, please send us the following:",
    must: "required",
    opt: "optional",
    eg: "for example",
    pick: "choose one of",
    photos: (min: number, max: number) =>
      min === max || min === 0
        ? `📷 Photos: up to ${max}`
        : `📷 Photos: at least ${min}, up to ${max} (clear, good-light photos work best)`,
    music: "🎵 Song: tell us which one you like (optional)",
    outro: "You can skip anything marked optional. Thank you! 🙏",
  },
  hi: {
    hello: (n: string) => (n ? `नमस्ते ${n} जी! 🎉` : "नमस्ते! 🎉"),
    intro: (t: string) => `आपने "${t}" चुना, धन्यवाद। आपका पेज बनाने के लिए कृपया ये भेजिए:`,
    generic: "आपका पेज बनाने के लिए कृपया ये भेजिए:",
    must: "ज़रूरी",
    opt: "वैकल्पिक",
    eg: "जैसे",
    pick: "इनमें से एक चुनें",
    photos: (min: number, max: number) =>
      min === max || min === 0
        ? `📷 फोटो: ${max} तक`
        : `📷 फोटो: कम से कम ${min}, ज़्यादा से ज़्यादा ${max} (साफ़ और अच्छी रोशनी वाली फोटो सबसे अच्छी रहती हैं)`,
    music: "🎵 गाना: कौन सा पसंद है बताइए (वैकल्पिक)",
    outro: "जो चीज़ वैकल्पिक है, वो छोड़ सकते हैं। धन्यवाद! 🙏",
  },
} as const;

/**
 * The message staff send to a customer on WhatsApp: every thing the template needs, one numbered line each,
 * with the sample answer (the manifest "example") so the customer sees what a good answer looks like.
 */
export function checklistText(m: TemplateManifest | null, lang: CkLang, name: string): string {
  const t = T[lang];
  const lines: string[] = [t.hello(name.trim()), ""];
  if (!m) {
    lines.push(t.generic, "", lang === "hi" ? "• नाम, संदेश और फोटो" : "• Names, message and photos");
    lines.push("", t.outro);
    return lines.join("\n");
  }
  lines.push(t.intro(m.name[lang]), "");
  let n = 0;
  for (const f of m.fields) {
    if (f.type === "photo" || f.type === "photos" || f.type === "music") continue;
    n++;
    let line = `${n}. ${f.label[lang]} (${f.required ? t.must : t.opt})`;
    if (f.type === "choice" && f.options?.length) line += `: ${t.pick} ${f.options.join(" / ")}`;
    else if (f.example?.[lang] && f.example[lang].length <= MAX_EXAMPLE)
      line += `: ${t.eg} ${f.example[lang]}`;
    lines.push(line);
  }
  if (m.media.photoMax > 0) lines.push("", t.photos(m.media.photoMin, m.media.photoMax));
  if (m.features.music) lines.push(t.music);
  lines.push("", t.outro);
  return lines.join("\n");
}

/** wa.me link with the text already typed. Digits only, no "+" (WhatsApp rule). */
export const whatsappLink = (phoneE164: string, text: string): string =>
  `https://wa.me/${phoneE164.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
