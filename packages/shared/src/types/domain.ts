// Domain vocabulary shared by every Worker. No secrets, no business decisions here.
// Source: System and Database Design 4.2, 4.8 and PRD section 4.

export const ORDER_STATUSES = [
  "new",
  "collecting",
  "building",
  "in_preview",
  "approved",
  "live",
  "withdrawn",
  "expired",
  "cancelled",
  "erased",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ROLES = ["viewer", "operator", "owner"] as const;
export type Role = (typeof ROLES)[number];

export const ACCESS_MODES = ["link", "password"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];

export const PAYMENT_STATUSES = ["unpaid", "part", "paid", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CLOCK_KINDS = ["first_delivery", "change"] as const;
export type ClockKind = (typeof CLOCK_KINDS)[number];

export const PROBLEM_AREAS = [
  "enquiry_form",
  "template_page",
  "website",
  "order",
  "blog",
  "admin",
  "other",
] as const;
export type ProblemArea = (typeof PROBLEM_AREAS)[number];

export const LANGS = ["en", "hi"] as const;
export type Lang = (typeof LANGS)[number];

/** Error codes used by every JSON API (Architecture 7.1). */
export const ERROR_CODES = [
  "validation_failed",
  "forbidden",
  "not_found",
  "conflict",
  "rate_limited",
  "turnstile_failed",
  "expired",
  "internal",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; requestId: string };
}
