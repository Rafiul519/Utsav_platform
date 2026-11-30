import { escapeAttr } from "./escape";

/**
 * Blog HTML cleaner (Design 4.8: "cleaned on save and again at build").
 * Allowed: headings 2 and 3, p, br, strong/b, em/i, ul/ol/li, links, images, FAQ blocks (details/summary).
 * Method: every tag is REBUILT from a whitelist, every other "<" is escaped, so nothing the author typed
 * can introduce a script, an event handler, a style, or a javascript: link.
 */
const ALLOWED = new Set([
  "h2",
  "h3",
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "ul",
  "ol",
  "li",
  "a",
  "img",
  "details",
  "summary",
]);
const VOID = new Set(["br", "img"]);

const TAG_RE =
  /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z][a-zA-Z0-9-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'`=<>]+))?)*)\s*(\/?)>/;
const ATTR_RE = /([a-zA-Z][a-zA-Z0-9-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;

function safeUrl(raw: string, allowMail = false): string | null {
  // Remove control characters and whitespace that browsers ignore inside schemes ("java\tscript:").
  // eslint-disable-next-line no-control-regex
  const v = raw.replace(/[\u0000- \u007F-\u009F]/g, "");
  if (/^(https?:\/\/|\/(?!\/)|#)/i.test(v)) return v;
  if (allowMail && /^mailto:/i.test(v)) return v;
  return null;
}

export function sanitizeBlogHtml(input: string): string {
  let out = "";
  const open: string[] = [];
  let i = 0;
  while (i < input.length) {
    const lt = input.indexOf("<", i);
    if (lt === -1) {
      out += input.slice(i);
      break;
    }
    out += input.slice(i, lt);
    const m = TAG_RE.exec(input.slice(lt));
    if (!m) {
      out += "&lt;";
      i = lt + 1;
      continue;
    }
    const [whole, closing, rawName, rawAttrs] = m;
    const name = (rawName ?? "").toLowerCase();
    i = lt + (whole?.length ?? 1);
    if (!ALLOWED.has(name)) continue; // drop the tag, keep the text between tags
    if (closing) {
      const at = open.lastIndexOf(name);
      if (at === -1 || VOID.has(name)) continue;
      while (open.length > at) out += `</${open.pop()}>`;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (rawAttrs ?? "").matchAll(ATTR_RE)) {
      attrs[(a[1] ?? "").toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? "";
    }
    let html = `<${name}`;
    if (name === "a") {
      const href = safeUrl(attrs.href ?? "", true);
      if (!href) {
        out += "";
        open.push("__dropped_a");
        continue;
      }
      html += ` href="${escapeAttr(href)}"`;
      if (/^https?:\/\//i.test(href)) html += ' rel="noopener noreferrer"';
    }
    if (name === "img") {
      const src = safeUrl(attrs.src ?? "");
      if (!src || !(attrs.alt ?? "").trim()) continue; // an image needs a source and alt text
      html += ` src="${escapeAttr(src)}" alt="${escapeAttr(attrs.alt ?? "")}" loading="lazy"`;
      const w = Number(attrs.width),
        h = Number(attrs.height);
      if (Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 4000 && h <= 4000)
        html += ` width="${w}" height="${h}"`;
    }
    out += `${html}>`;
    if (!VOID.has(name)) open.push(name);
  }
  while (open.length) {
    const t = open.pop();
    if (t && t !== "__dropped_a") out += `</${t}>`;
  }
  return out.replace(/<\/__dropped_a>/g, "");
}

/** Paths of every link in already-sanitised HTML. Used for "at least one link to a template". */
export function linkTargets(html: string): string[] {
  return [...html.matchAll(/<a href="([^"]*)"/g)].map((m) => m[1] ?? "");
}
