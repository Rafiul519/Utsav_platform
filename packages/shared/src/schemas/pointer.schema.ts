import { z } from "zod";
import { SLUG_RE } from "./common.schema";

export const POINTER_MAX_BYTES = 64 * 1024;

const isoUtc = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);

export const pointerSchema = z
  .object({
    v: z.literal(1),
    siteAddressId: z.string().min(1).max(64),
    state: z.enum(["live", "preview", "withdrawn", "revoked"]),
    snapshotId: z.string().max(64),
    templateRef: z.string().max(80),
    lang: z.enum(["en", "hi"]),
    expiresAt: isoUtc,
    access: z.object({
      mode: z.enum(["link", "password"]),
      authVersion: z.number().int().min(0),
      pw: z
        .object({
          alg: z.literal("pbkdf2-sha256"),
          iter: z.number().int().min(1000).max(1_000_000),
          salt: z.string().min(8).max(128),
          hash: z.string().min(16).max(256),
        })
        .optional(),
    }),
    files: z.record(
      z.string().max(200),
      z.object({
        key: z.string().max(300),
        ct: z.string().max(100),
        bytes: z.number().int().min(0),
      }),
    ),
    hosts: z.array(z.string()).max(0),
    seq: z.number().int().min(0),
    updatedAt: isoUtc,
    googleVisible: z.boolean().optional(),
  })
  .strict()
  .refine((p) => p.access.mode !== "password" || p.access.pw !== undefined, {
    message: "password mode needs pw",
  });

export type PointerParsed = z.infer<typeof pointerSchema>;

/** Parses raw text. Returns null for anything oversized, non-JSON or invalid (treated as "unavailable"). */
export function parsePointer(raw: string): PointerParsed | null {
  if (raw.length > POINTER_MAX_BYTES) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const r = pointerSchema.safeParse(json);
  return r.success ? r.data : null;
}

export { SLUG_RE };
