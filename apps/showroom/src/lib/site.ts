// Site-wide constants. Placeholders stay in brackets until the owner supplies the real values (UI/UX spec section 10).
// import.meta.env in Astro; falls back to process.env so the same code also runs in plain Node tests.
const env: Record<string, string | undefined> =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? process.env;

export const SITE = {
  name: "Utsav",
  origin: (env.PUBLIC_SITE_ORIGIN ?? "https://www.example.com").replace(/\/+$/, ""),
  apiOrigin: (env.PUBLIC_API_ORIGIN ?? "https://api.example.com").replace(/\/+$/, ""),
  turnstileSiteKey: env.PUBLIC_TURNSTILE_SITEKEY ?? "",
  /** Digits only, e.g. 919876543210. Empty until the owner supplies it. */
  whatsappDigits: (env.PUBLIC_WHATSAPP_DIGITS ?? "").replace(/\D/g, ""),
  /** Hindi showroom is Phase 7. Off at launch: no /hi/ URLs, no hreflang, no switch button, no sitemap entries. */
  enableHi: env.ENABLE_HI_SHOWROOM === "1",
  consentVersion: "v1-placeholder",
};

export const PLACEHOLDER = {
  businessName: "Utsav Nimontron",
  address: "",
  whatsapp: "+91 6002290205",
  email: "hrafiul729@gmail.com",
  phone: "+91 6002682367",
  hours: "Open 24 hours",
  privacy: "[PRIVACY WORDING TO BE CONFIRMED]",
  price: "[PRICE]",
  reference: "[REFERENCE]",
};

/** The price line for a card or page. No real price yet = a friendly line, never a bracket placeholder. */
export function priceLine(startingPrice: number | null, lang: "en" | "hi" = "en"): string {
  if (startingPrice) {
    const amount = `₹${startingPrice.toLocaleString("en-IN")}`;
    return lang === "hi" ? `शुरुआती कीमत ${amount}` : `Starting from ${amount}`;
  }
  return lang === "hi" ? "खास कीमत: हमसे पूछें" : "Special price: ask us";
}

/** A WhatsApp link with a prefilled line that includes the template reference (R-07). Falls back to /contact/ until the number exists. */
export function whatsappHref(text = "Hello, I would like to build a celebration page."): string {
  if (!SITE.whatsappDigits) return "/contact/";
  return `https://wa.me/${SITE.whatsappDigits}?text=${encodeURIComponent(text)}`;
}

export const abs = (path: string) => `${SITE.origin}${path}`;
