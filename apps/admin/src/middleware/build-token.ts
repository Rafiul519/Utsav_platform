import { timingSafeEqualStr } from "@utsav/shared";

/**
 * Protects the read-only site-content export for showroom builds (Architecture 5, Design 9.1).
 * The build sends `Authorization: Bearer <BUILD_TOKEN>`. A missing, wrong or too-short token all
 * look the same to the caller, and a token shorter than 32 characters is never accepted, so a
 * forgotten or test secret cannot open the export.
 */
export function buildTokenOk(req: Request, expected: string | undefined): boolean {
  if (!expected || expected.length < 32) return false;
  const m = /^Bearer (.{1,512})$/.exec(req.headers.get("Authorization") ?? "");
  return m?.[1] ? timingSafeEqualStr(m[1], expected) : false;
}
