import { type ZodTypeAny, z } from "zod";
import type { ManifestField, TemplateManifest } from "../types/manifest";
import { FEATURES, FIELD_TYPES } from "../types/manifest";
import { semverSchema, stripControlChars, templateSlugSchema } from "./common.schema";

const bilingual = z.object({ en: z.string().min(1), hi: z.string().min(1) });

/** Validates a manifest.json file itself (contract test step 1). */
export const manifestSchema = z
  .object({
    slug: templateSlugSchema,
    name: bilingual,
    category: templateSlugSchema,
    version: semverSchema,
    languages: z.array(z.enum(["en", "hi"])).min(1),
    platformApi: z.number().int().min(1),
    fields: z
      .array(
        z.object({
          key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
          type: z.enum(FIELD_TYPES),
          label: bilingual,
          help: bilingual.optional(),
          example: bilingual.optional(),
          required: z.boolean(),
          checklistLine: z.string().max(80).optional(),
          maxLength: z.number().int().min(1).max(2000).optional(),
          options: z.array(z.string().min(1)).min(1).optional(),
          min: z.union([z.number(), z.string()]).optional(),
          max: z.union([z.number(), z.string()]).optional(),
        }),
      )
      .min(1),
    features: z.record(z.enum(FEATURES), z.boolean()),
    media: z.object({
      photoMin: z.number().int().min(0),
      photoMax: z.number().int().min(0).max(30),
      shapeHint: z.string().optional(),
      musicTracks: z.array(z.string()),
    }),
    themes: z.array(z.string()),
    whatsappChecklist: bilingual,
  })
  .strict()
  .superRefine((m, ctx) => {
    const seen = new Set<string>();
    for (const f of m.fields) {
      if (seen.has(f.key))
        ctx.addIssue({ code: "custom", message: `duplicate field key ${f.key}` });
      seen.add(f.key);
      if (f.type === "choice" && !f.options) {
        ctx.addIssue({ code: "custom", message: `choice field ${f.key} needs options` });
      }
    }
    if (m.media.photoMin > m.media.photoMax) {
      ctx.addIssue({ code: "custom", message: "photoMin is larger than photoMax" });
    }
  });

const cleanText = (max: number, min: number) =>
  z.string().transform(stripControlChars).pipe(z.string().min(min).max(max));

/**
 * Turns one manifest field into a strict validator.
 * photo / photos hold media ids (uuid); the "is it really ready" check happens in Admin.
 */
function fieldToZod(f: ManifestField, manifest: TemplateManifest): ZodTypeAny {
  let t: ZodTypeAny;
  switch (f.type) {
    case "text":
      t = cleanText(f.maxLength ?? 80, 1);
      break;
    case "textarea":
      t = cleanText(f.maxLength ?? 600, 1);
      break;
    case "date":
      t = z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine((s) => {
          const d = new Date(`${s}T00:00:00Z`);
          return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
        }, "not a real calendar date")
        .refine((s) => (typeof f.min === "string" ? s >= f.min : true), "before minimum date")
        .refine((s) => (typeof f.max === "string" ? s <= f.max : true), "after maximum date");
      break;
    case "time":
      t = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
      break;
    case "choice":
      t = z.string().refine((s) => (f.options ?? []).includes(s), "not one of the listed options");
      break;
    case "photo":
      t = z.string().uuid();
      break;
    case "photos": {
      const min = typeof f.min === "number" ? f.min : manifest.media.photoMin;
      const max = typeof f.max === "number" ? f.max : manifest.media.photoMax;
      t = z
        .array(z.string().uuid())
        .min(f.required ? Math.max(min, 1) : 0)
        .max(Math.min(max, 30));
      break;
    }
    case "music":
      t = z
        .string()
        .refine((s) => manifest.media.musicTracks.includes(s), "not a track of this template");
      break;
  }
  return f.required ? t : t.optional();
}

/** The one schema that checks the staff form, the data before preview and before publish (Architecture 9.2). */
export function manifestToZod(manifest: TemplateManifest) {
  const shape: Record<string, ZodTypeAny> = {};
  for (const f of manifest.fields) shape[f.key] = fieldToZod(f, manifest);
  return z.object(shape).strict();
}
