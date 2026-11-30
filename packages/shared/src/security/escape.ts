/**
 * The ONE escaping helper. Every customer value that reaches HTML goes through here
 * (Architecture 9.3). Escapes the five characters that matter in text and in quoted attributes.
 */
const MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => MAP[c] as string);
}

/** For values placed inside a quoted HTML attribute. Same table, plus backtick for old browsers. */
export function escapeAttr(value: unknown): string {
  return escapeHtml(value).replace(/`/g, "&#96;");
}
