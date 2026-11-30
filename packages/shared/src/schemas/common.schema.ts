import { z } from "zod";

/** A customer-site address: exactly 16 characters of a-z0-9 (Architecture 13.2). */
export const SLUG_RE = /^[a-z0-9]{16}$/;
export const isValidSlug = (s: string): boolean => SLUG_RE.test(s);
export const slugSchema = z.string().regex(SLUG_RE);

export const uuidSchema = z.string().uuid();

/**
 * Turns what a person types into +91XXXXXXXXXX, or returns null when it is not an Indian mobile.
 * Accepts: 98765 43210, 98765-43210, +91 98765 43210, 91XXXXXXXXXX, 0XXXXXXXXXX.
 * Indian mobile numbers start with 6, 7, 8 or 9.
 */
export function normalizeIndiaPhone(input: string): string | null {
  let digits = input.replace(/[\s\-().]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `+91${digits}`;
}

export const indiaPhoneSchema = z
  .string()
  .min(1)
  .max(30)
  .transform((v, ctx) => {
    const n = normalizeIndiaPhone(v);
    if (!n) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid_phone" });
      return z.NEVER;
    }
    return n;
  });

/** A template slug as used in URLs and manifests, for example birthday-a. */
export const templateSlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(60);
export const semverSchema = z.string().regex(/^\d+\.\d+\.\d+$/);

/** Control characters are removed from every free-text value. */
export function stripControlChars(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}
