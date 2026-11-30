import { linkTargets, sanitizeBlogHtml } from "@utsav/shared";
import { describe, expect, it } from "vitest";

describe("blog sanitiser", () => {
  it("keeps the allowed set", () => {
    const h =
      '<h2>Title</h2><p>Hello <strong>bold</strong> <em>it</em></p><ul><li>a</li></ul><a href="/templates/birthday/">t</a>';
    expect(sanitizeBlogHtml(h)).toBe(h);
  });
  it("removes scripts, handlers, styles, iframes and javascript: links", () => {
    const bad = [
      "<script>alert(1)</script>",
      '<p onclick="x()">hi</p>',
      '<p style="x:y">hi</p>',
      '<iframe src="https://x.com"></iframe>',
      '<a href="javascript:alert(1)">x</a>',
      '<a href="java&#9;script:alert(1)">x</a>',
      '<a href="  jAvAsCrIpT:alert(1)">x</a>',
      "<img src=x onerror=alert(1)>",
      "<svg onload=alert(1)>",
      '<a href="data:text/html,<script>alert(1)</script>">x</a>',
      "<<script>script>alert(1)<</script>/script>",
    ];
    for (const b of bad) {
      const out = sanitizeBlogHtml(b);
      expect(out, b).not.toMatch(/<script/i);
      expect(out, b).not.toMatch(/\son[a-z]+\s*=/i);
      expect(out, b).not.toMatch(/javascript:/i);
      expect(out, b).not.toMatch(/<iframe|<svg|style=|data:/i);
    }
  });
  it("adds rel to external links and requires alt on images", () => {
    expect(sanitizeBlogHtml('<a href="https://example.org">x</a>')).toContain(
      'rel="noopener noreferrer"',
    );
    expect(sanitizeBlogHtml('<img src="/a.webp">')).toBe("");
    expect(sanitizeBlogHtml('<img src="/a.webp" alt="A cake" width="10" height="10">')).toContain(
      'alt="A cake"',
    );
  });
  it("closes unclosed tags and escapes stray angle brackets", () => {
    expect(sanitizeBlogHtml("<p><strong>x")).toBe("<p><strong>x</strong></p>");
    expect(sanitizeBlogHtml("1 < 2")).toBe("1 &lt; 2");
  });
  it("finds template links", () => {
    expect(
      linkTargets(sanitizeBlogHtml('<a href="/templates/x/">a</a><a href="https://e.com">b</a>')),
    ).toEqual(["/templates/x/", "https://e.com"]);
  });
});
