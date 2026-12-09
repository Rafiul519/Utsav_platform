import { escapeAttr, escapeHtml } from "@utsav/shared";

// Platform se milne wale input data ka structure
export interface RenderInput {
  data: Record<string, unknown>;
  media: Record<string, { displayPath: string; thumbPath: string; alt: string; width: number; height: number }>;
  lang: "en" | "hi";
  ctx: { siteId: string; buildTime: string; templateVersion: string };
}

// Har ek social ya contact button ka data model
interface LinkItem {
  platform: "instagram" | "facebook" | "whatsapp" | "youtube" | "call" | "custom";
  label: string;
  value: string;
}

// Helper: Kisi bhi unknown input ko safe trimmed string mein badalta hai
function cleanStr(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

// Helper: CSP rule ke mutabik HTML output mein http/https protocol nahi hona chahiye,
// isliye protocol hata kar clean domain/handle store karte hain (browser JS baad mein jod dega)
function stripProtocol(raw: string): string {
  return raw.replace(/^https?:\/\//i, "").trim();
}

// Helper: Har platform ke liye crisp inline SVG icon
function getSvgIcon(platform: LinkItem["platform"]): string {
  switch (platform) {
    case "instagram":
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><radialGradient id="igGrad" cx="30%" cy="107%" r="150%"><stop offset="0%" stop-color="#fdf497"/><stop offset="5%" stop-color="#fdf497"/><stop offset="45%" stop-color="#fd5949"/><stop offset="60%" stop-color="#d6249f"/><stop offset="90%" stop-color="#285AEB"/></radialGradient></defs><rect width="24" height="24" rx="6" fill="url(#igGrad)"/><path fill="#fff" d="M12 6.865A5.135 5.135 0 1 0 17.135 12 5.135 5.135 0 0 0 12 6.865zm0 8.468A3.333 3.333 0 1 1 15.333 12 3.333 3.333 0 0 1 12 15.333zm6.538-8.671a1.2 1.2 0 1 1-1.2-1.2 1.2 1.2 0 0 1 1.2 1.2z"/><path fill="#fff" d="M16.95 3.5h-9.9A3.55 3.55 0 0 0 3.5 7.05v9.9a3.55 3.55 0 0 0 3.55 3.55h9.9a3.55 3.55 0 0 0 3.55-3.55v-9.9A3.55 3.55 0 0 0 16.95 3.5zm1.85 13.45a1.85 1.85 0 0 1-1.85 1.85h-9.9a1.85 1.85 0 0 1-1.85-1.85v-9.9A1.85 1.85 0 0 1 7.05 5.2h9.9a1.85 1.85 0 0 1 1.85 1.85z"/></svg>`;
    case "facebook":
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#1877F2"/><path fill="#fff" d="M15.67 12.87l.45-2.91h-2.79V8.07c0-.8.39-1.57 1.64-1.57h1.27V4.02S15.09 3.82 14 3.82c-2.3 0-3.8 1.39-3.8 3.91v2.23H7.64v2.91h2.56V20h3.13v-7.13h2.34z"/></svg>`;
    case "whatsapp":
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#25D366"/><path fill="#fff" d="M12.04 5.5a6.46 6.46 0 0 0-5.58 9.7l-.73 2.68 2.75-.72a6.46 6.46 0 1 0 3.56-11.66zm3.77 9.13c-.16.45-.92.86-1.28.91-.33.05-.75.07-1.21-.08-.28-.09-.64-.21-1.1-.41-1.93-.83-3.19-2.78-3.29-2.91-.1-.13-.79-1.05-.79-2s.5-1.42.67-1.61c.18-.19.39-.24.52-.24h.37c.12 0 .28-.04.43.33.16.39.55 1.33.59 1.43.05.1.08.21.02.34-.06.13-.1.21-.19.32l-.29.34c-.1.1-.2.2-.08.39.11.19.5.82 1.07 1.33.74.66 1.36.86 1.55.96.19.1.3.08.42-.05.11-.13.48-.56.61-.75.13-.19.26-.16.43-.1.18.06 1.12.53 1.31.63.19.1.32.14.37.22.05.08.05.47-.11.92z"/></svg>`;
    case "youtube":
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#FF0000"/><path fill="#fff" d="M18.6 8.85a1.66 1.66 0 0 0-1.17-1.17C16.4 7.4 12 7.4 12 7.4s-4.4 0-5.43.28A1.66 1.66 0 0 0 5.4 8.85 17.4 17.4 0 0 0 5.12 12a17.4 17.4 0 0 0 .28 3.15 1.66 1.66 0 0 0 1.17 1.17c1.03.28 5.43.28 5.43.28s4.4 0 5.43-.28a1.66 1.66 0 0 0 1.17-1.17c.28-1.03.28-3.15.28-3.15s0-2.12-.28-3.15zM10.6 14.02V9.98L14.15 12l-3.55 2.02z"/></svg>`;
    case "call":
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#0F172A"/><path fill="#fff" d="M8.68 11.27a11.1 11.1 0 0 0 4.05 4.05l1.35-1.35a.62.62 0 0 1 .63-.15c.69.23 1.43.35 2.19.35.34 0 .61.27.61.61v2.14c0 .34-.27.61-.61.61A10.42 10.42 0 0 1 6.47 7.1c0-.34.27-.61.61-.61h2.15c.34 0 .61.27.61.61 0 .77.12 1.5.35 2.19a.62.62 0 0 1-.15.63l-1.36 1.35z"/></svg>`;
    default:
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#4F46E5"/><path fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M10 13a4 4 0 0 0 5.66 0l2.12-2.12a4 4 0 0 0-5.66-5.66l-1.22 1.21M14 11a4 4 0 0 0-5.66 0l-2.12 2.12a4 4 0 0 0 5.66 5.66l1.21-1.21"/></svg>`;
  }
}

// Main render function: Customer ka data le kar complete HTML string return karta hai
export function render(input: RenderInput): Record<string, string> {
  const { data, media, lang, ctx } = input;

  // 1. Basic profile details aur 16:9 banner photo nikalna
  const title = cleanStr(data.title) || (lang === "hi" ? "प्रोफ़ाइल कार्ड" : "Profile Card");
  const subtitle = cleanStr(data.subtitle);
  const bannerId = cleanStr(data.banner);
  const banner = bannerId ? media[bannerId] : undefined;

  // 2. Banner ko press & hold ya hover karne par typing animation mein dikhne wala instruction text
  const defaultInstruction =
    lang === "hi"
      ? "सीधे जुड़ने के लिए नीचे किसी भी लिंक पर टैप करें।"
      : "Tap any link below to connect directly.";
  const instructionText = cleanStr(data.instruction) || defaultInstruction;

  // 3. Language (English / Hindi) ke hisaab se button labels
  const labels = {
    instagram: lang === "hi" ? "इंस्टाग्राम" : "Instagram",
    facebook: lang === "hi" ? "फ़ेसबुक" : "Facebook",
    whatsapp: lang === "hi" ? "व्हाट्सएप" : "WhatsApp",
    youtube: lang === "hi" ? "यूट्यूब" : "YouTube",
    call: lang === "hi" ? "कॉल करें" : "Call",
    custom: lang === "hi" ? "वेबसाइट" : "Website"
  };

  // 4. Sirf wahi links list mein add honge jo customer ne bhare hain (khali links automatically hide rahenge)
  const links: LinkItem[] = [];

  const ig = stripProtocol(cleanStr(data.instagram));
  if (ig) links.push({ platform: "instagram", label: labels.instagram, value: ig });

  const fb = stripProtocol(cleanStr(data.facebook));
  if (fb) links.push({ platform: "facebook", label: labels.facebook, value: fb });

  const wa = cleanStr(data.whatsapp);
  if (wa) links.push({ platform: "whatsapp", label: labels.whatsapp, value: wa });

  const yt = stripProtocol(cleanStr(data.youtube));
  if (yt) links.push({ platform: "youtube", label: labels.youtube, value: yt });

  const call = cleanStr(data.call);
  if (call) links.push({ platform: "call", label: labels.call, value: call });

  const customUrl = stripProtocol(cleanStr(data.custom_url));
  const customLabel = cleanStr(data.custom_label) || labels.custom;
  if (customUrl && links.length < 5) {
    links.push({ platform: "custom", label: customLabel, value: customUrl });
  }

  // 5. Strict limit: Maximum 5 links hi card mein render honge
  const visibleLinks = links.slice(0, 5);
  const count = visibleLinks.length;
  const base = `/_t/glass-connect/${ctx.templateVersion}`;

  // 6. Agar banner photo upload nahi hai tab bhi fallback screen cleanly render hogi
  const bannerMediaHtml = banner
    ? `<img src="${escapeAttr(banner.displayPath)}" alt="${escapeAttr(banner.alt || title)}" width="${Number(banner.width) || 1280}" height="${Number(banner.height) || 720}">`
    : `<div class="banner-fallback" aria-hidden="true"></div>`;

  const subtitleHtml = subtitle
    ? `<p class="profile-subtitle">${escapeHtml(subtitle)}</p>`
    : "";

  const arrowSvg = `<svg class="link-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>`;

  // 7. Har link button ko index class (item-idx-0..4) ke saath render karna (stagger animation ke liye)
  const linksHtml = visibleLinks
    .map((item, idx) => {
      const sanitizedPhone = item.value.replace(/[^+\d]/g, "");
      const initialHref = item.platform === "call" && sanitizedPhone ? `tel:${sanitizedPhone}` : "#connect";
      return `<a class="link-item item-idx-${idx}" data-platform="${escapeAttr(item.platform)}" data-value="${escapeAttr(item.value)}" href="${escapeAttr(initialHref)}"><span class="link-icon">${getSvgIcon(item.platform)}</span><span class="link-label">${escapeHtml(item.label)}</span>${arrowSvg}</a>`;
    })
    .join("");

  const bodySection =
    count > 0
      ? `<div class="card-body"><nav class="links-list" aria-label="${escapeAttr(lang === "hi" ? "सोशल और संपर्क लिंक" : "Social and Contact Links")}">${linksHtml}</nav></div>`
      : "";

  const holdBadgeText = lang === "hi" ? "निर्देश देखने के लिए होल्ड करें" : "Hold or hover for info";

  // 8. Final valid HTML document (CSP-safe: koi inline script ya style attribute nahi)
  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${base}/template.css">
<script src="${base}/template.js" defer></script>
</head>
<body>
<main class="viewport-stage">
<article class="profile-card links-count-${count}">
<div class="banner-screen" id="bannerScreen" tabindex="0" role="region" aria-label="${escapeAttr(title)}" data-instruction="${escapeAttr(instructionText)}">
${bannerMediaHtml}
<span class="hold-hint-pill" aria-hidden="true">${escapeHtml(holdBadgeText)}</span>
<div class="banner-overlay">
<div class="banner-text">
<h1 class="profile-title">${escapeHtml(title)}</h1>
${subtitleHtml}
</div>
</div>
<div class="instruction-popover" id="instructionPopover" aria-live="polite">
<div class="instruction-header">
<span class="instruction-dot" aria-hidden="true"></span>
<span class="instruction-tag">${escapeHtml(lang === "hi" ? "निर्देश" : "INFO")}</span>
</div>
<p class="instruction-typing-line"><span id="typingOutput"></span><span class="typing-cursor" aria-hidden="true"></span></p>
</div>
</div>
${bodySection}
</article>
</main>
</body>
</html>`;

  return { "index.html": html };
}
