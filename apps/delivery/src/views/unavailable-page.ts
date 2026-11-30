import { escapeHtml } from "@utsav/shared";
import { page } from "./shell";

/**
 * The ONE page for ended, withdrawn, revoked, unknown and malformed links (D-16, R-45).
 * It never says which case it is, so the output must be byte-identical for every failure.
 */
export function unavailablePage(contactText: string): string {
  return page({
    lang: "en",
    title: "Page not available",
    body: `<h1>This page is not available</h1>
<p>The link may be wrong, or the page may have ended. Please ask the person who sent it to you.</p>
<p>Contact: ${escapeHtml(contactText)}</p>`,
  });
}
