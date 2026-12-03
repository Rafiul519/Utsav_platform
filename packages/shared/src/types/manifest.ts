// Template manifest, category and pricing types.
// Source: System and Database Design 6.1 and 6.2, Architecture 9.2.

export const FIELD_TYPES = [
  "text",
  "textarea",
  "date",
  "time",
  "choice",
  "photo",
  "photos",
  "music",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export interface Bilingual {
  en: string;
  hi: string;
}

export interface ManifestField {
  key: string;
  type: FieldType;
  label: Bilingual;
  help?: Bilingual;
  /** A sample answer shown to staff as a placeholder in the order form. Never used on a customer page. */
  example?: Bilingual;
  required: boolean;
  /** Which WhatsApp checklist line this field belongs to. */
  checklistLine?: string;
  maxLength?: number;
  options?: string[];
  min?: number | string;
  max?: number | string;
}

/** The platform's fixed feature list (ADR-A6). It grows only by a platform change. */
export const FEATURES = ["passwordAllowed", "music", "countdown", "languageSwitch"] as const;
export type Feature = (typeof FEATURES)[number];

export interface TemplateManifest {
  slug: string;
  name: Bilingual;
  category: string;
  version: string;
  languages: Array<"en" | "hi">;
  platformApi: number;
  fields: ManifestField[];
  features: Partial<Record<Feature, boolean>>;
  media: {
    photoMin: number;
    photoMax: number;
    shapeHint?: string;
    musicTracks: string[];
  };
  themes: string[];
  whatsappChecklist: Bilingual;
}

export interface PriceOption {
  label: string;
  days: number;
  /** Whole rupees. A GUIDE price only, never the price charged on an order (ADR-A8, DB-08). */
  price: number;
}

export interface TemplatePricing {
  options: PriceOption[];
  addons: unknown[];
}

export interface CategoryFile {
  slug: string;
  name: Bilingual;
  intro: Bilingual;
  sortOrder: number;
  coverImage: string;
  status: "active" | "hidden";
}
