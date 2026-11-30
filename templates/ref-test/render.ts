import { escapeAttr, escapeHtml } from "@utsav/shared";

export interface RenderInput {
  data: Record<string, unknown>;
  /** Ready media keyed by media id, with paths inside the snapshot (for example m/<id>-display.webp). */
  media: Record<
    string,
    { displayPath: string; thumbPath: string; alt: string; width: number; height: number }
  >;
  lang: "en" | "hi";
  ctx: { siteId: string; buildTime: string; templateVersion: string };
}

/**
 * Pure function: same input always gives the same output.
 * No clock, no random numbers, no network. All customer text goes through escapeHtml.
 */
export function render(input: RenderInput): Record<string, string> {
  const { data, media, lang, ctx } = input;
  const hero = typeof data.hero === "string" ? media[data.hero] : undefined;
  const gallery = Array.isArray(data.gallery) ? (data.gallery as string[]) : [];
  const base = `/_t/ref-test/${ctx.templateVersion}`;

  const heroHtml = hero
    ? `<img src="${escapeAttr(hero.displayPath)}" alt="${escapeAttr(hero.alt)}" width="${Number(hero.width)}" height="${Number(hero.height)}">`
    : "";
  const galleryHtml = gallery
    .map((id) => media[id])
    .filter((m): m is NonNullable<typeof m> => Boolean(m))
    .map(
      (m) =>
        `<li><img src="${escapeAttr(m.thumbPath)}" alt="${escapeAttr(m.alt)}" width="${Number(m.width)}" height="${Number(m.height)}" loading="lazy"></li>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(data.title)}</title>
<link rel="stylesheet" href="${base}/template.css">
</head>
<body>
<main>
<h1>${escapeHtml(data.title)}</h1>
${heroHtml}
<p>${escapeHtml(data.message)}</p>
<p><time datetime="${escapeAttr(data.eventDate)}">${escapeHtml(data.eventDate)}</time> ${escapeHtml(data.eventTime ?? "")}</p>
<ul class="gallery">${galleryHtml}</ul>
</main>
<script src="${base}/template.js" defer></script>
</body>
</html>
`;
  return { "index.html": html };
}
