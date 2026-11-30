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
  businessName: "[LEGAL BUSINESS NAME]",
  address: "[REGISTERED ADDRESS]",
  whatsapp: "[WHATSAPP NUMBER]",
  email: "[CONTACT EMAIL]",
  phone: "[PHONE NUMBER]",
  hours: "[OPENING HOURS]",
  privacy: "[PRIVACY WORDING TO BE CONFIRMED]",
  price: "[PRICE]",
  reference: "[REFERENCE]",
};

/** A WhatsApp link with a prefilled line that includes the template reference (R-07). Falls back to /contact/ until the number exists. */
export function whatsappHref(text = "Hello, I would like to build a celebration page."): string {
  if (!SITE.whatsappDigits) return "/contact/";
  return `https://wa.me/${SITE.whatsappDigits}?text=${encodeURIComponent(text)}`;
}

export const abs = (path: string) => `${SITE.origin}${path}`;
