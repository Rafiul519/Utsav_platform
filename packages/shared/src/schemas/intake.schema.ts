import { z } from "zod";
import { PROBLEM_AREAS } from "../types/domain";
import { indiaPhoneSchema, templateSlugSchema } from "./common.schema";

/** POST /v1/enquiries. Unknown fields are refused (.strict). The PRD form sends no message. */
export const enquiryInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    phone: indiaPhoneSchema,
    template: templateSlugSchema,
    consent: z.literal(true),
    consentVersion: z.string().min(1).max(40),
    turnstileToken: z.string().min(1).max(2048),
    /** Honeypot. A real person never sees this field, so it must be empty. */
    website: z.string().max(0).optional().default(""),
    message: z.string().max(500).optional(),
  })
  .strict();
export type EnquiryInput = z.infer<typeof enquiryInputSchema>;

export const approvalInputSchema = z
  .object({
    token: z.string().min(16).max(256),
    decision: z.enum(["approve", "changes"]),
    note: z.string().max(500).optional(),
  })
  .strict();
export type ApprovalInput = z.infer<typeof approvalInputSchema>;

/** Browser error report. Sent as text/plain JSON with short keys (Architecture 7.2). No personal data. */
export const clientErrorSchema = z
  .object({
    t: z.string().max(80).optional(), // template ref, e.g. birthday-a@1.0.0
    s: z.string().max(64).optional(), // snapshot id
    m: z.string().max(300), // message produced by OUR code
    p: z.string().max(40).optional(), // page type
    ua: z.string().max(40).optional(), // browser family
  })
  .strict();
export type ClientErrorInput = z.infer<typeof clientErrorSchema>;

/** Showroom page problem (ADR-A15). The path never contains a query string. */
export const problemReportSchema = z
  .object({
    area: z.enum(PROBLEM_AREAS),
    code: z.string().max(40),
    path: z
      .string()
      .max(200)
      .regex(/^\/[^?#\s]*$/),
    statusCode: z.number().int().min(100).max(599).optional(),
    browserFamily: z.string().max(40).optional(),
  })
  .strict();
export type ProblemReportInput = z.infer<typeof problemReportSchema>;
