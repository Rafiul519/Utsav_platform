import {
  enquiryInputSchema,
  escapeAttr,
  escapeHtml,
  hashPassword,
  isValidSlug,
  normalizeIndiaPhone,
  parsePointer,
  randomSlug,
  sha256Hex,
  signSession,
  timingSafeEqualStr,
  verifyPassword,
  verifySession,
} from "@utsav/shared";
import { describe, expect, it } from "vitest";

describe("escaping", () => {
  it("escapes angle brackets, quotes and ampersands", () => {
    expect(escapeHtml(`<script>alert("x")</script> & 'y'`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;",
    );
    expect(escapeAttr('" onerror="x')).toBe("&quot; onerror=&quot;x");
    expect(escapeHtml(null)).toBe("");
  });
});

describe("india phone", () => {
  it("normalises common ways of typing", () => {
    for (const v of [
      "9876543210",
      "98765 43210",
      "+91 98765 43210",
      "919876543210",
      "09876543210",
      "98765-43210",
    ]) {
      expect(normalizeIndiaPhone(v)).toBe("+919876543210");
    }
  });
  it("rejects wrong numbers", () => {
    for (const v of ["12345", "5876543210", "98765432", "abcdefghij", "+1 415 555 0100"]) {
      expect(normalizeIndiaPhone(v)).toBeNull();
    }
  });
});

describe("slug and crypto", () => {
  it("makes 16-character a-z0-9 slugs", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const s = randomSlug();
      expect(isValidSlug(s)).toBe(true);
      seen.add(s);
    }
    expect(seen.size).toBe(200);
  });

  it("sha256 matches the known value", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("constant-time compare", () => {
    expect(timingSafeEqualStr("abc", "abc")).toBe(true);
    expect(timingSafeEqualStr("abc", "abd")).toBe(false);
    expect(timingSafeEqualStr("abc", "abcd")).toBe(false);
  });

  it("password hash verifies only the right password", async () => {
    const h = await hashPassword("correct horse", 1000);
    expect(await verifyPassword("correct horse", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
  });

  it("session cookie: valid, tampered, and key rotation", async () => {
    const payload = { sid: "addr-1", av: 3, exp: 9999999999 };
    const tok = await signSession(payload, ["new-key", "old-key"]);
    expect(await verifySession(tok, ["new-key", "old-key"])).toEqual(payload);
    // signed with the previous key still works after rotation
    const oldTok = await signSession(payload, ["old-key"]);
    expect(await verifySession(oldTok, ["new-key", "old-key"])).toEqual(payload);
    // unknown key and tampering fail
    expect(await verifySession(tok, ["other"])).toBeNull();
    expect(await verifySession(`${tok}x`, ["new-key"])).toBeNull();
    const [body, sig] = tok.split(".");
    expect(await verifySession(`${body}A.${sig}`, ["new-key"])).toBeNull();
  });
});

describe("enquiry schema", () => {
  const good = {
    name: "Meera",
    phone: "98765 43210",
    template: "birthday-a",
    consent: true,
    consentVersion: "v1",
    turnstileToken: "tok",
    website: "",
  };
  it("accepts a good enquiry and normalises the phone", () => {
    const r = enquiryInputSchema.safeParse(good);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.phone).toBe("+919876543210");
  });
  it("refuses unknown fields, missing consent and a filled honeypot", () => {
    expect(enquiryInputSchema.safeParse({ ...good, extra: 1 }).success).toBe(false);
    expect(enquiryInputSchema.safeParse({ ...good, consent: false }).success).toBe(false);
    expect(enquiryInputSchema.safeParse({ ...good, website: "http://spam" }).success).toBe(false);
    expect(enquiryInputSchema.safeParse({ ...good, name: "" }).success).toBe(false);
    expect(enquiryInputSchema.safeParse({ ...good, phone: "123" }).success).toBe(false);
  });
});

describe("pointer parsing", () => {
  const base = {
    v: 1,
    siteAddressId: "a1",
    state: "live",
    snapshotId: "s1",
    templateRef: "birthday-a@1.0.0",
    lang: "en",
    expiresAt: "2027-01-01T00:00:00Z",
    access: { mode: "link", authVersion: 0 },
    files: {
      "index.html": { key: "snapshots/s1/index.html", ct: "text/html; charset=utf-8", bytes: 10 },
    },
    hosts: [],
    seq: 1,
    updatedAt: "2026-11-30T00:00:00Z",
  };
  it("accepts a valid pointer", () => {
    expect(parsePointer(JSON.stringify(base))).not.toBeNull();
  });
  it("treats invalid, oversized or password-without-hash pointers as unavailable", () => {
    expect(parsePointer("not json")).toBeNull();
    expect(parsePointer(JSON.stringify({ ...base, state: "weird" }))).toBeNull();
    expect(
      parsePointer(JSON.stringify({ ...base, access: { mode: "password", authVersion: 0 } })),
    ).toBeNull();
    expect(parsePointer(JSON.stringify({ ...base, extra: 1 }))).toBeNull();
    expect(parsePointer(`{"x":"${"a".repeat(70_000)}"}`)).toBeNull();
  });
});
