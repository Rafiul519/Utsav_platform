import { type AuditInput, auditStmt, idemStmt, readIdem } from "../lib/audit";
import type { D1PreparedStatement } from "../lib/types";
import type { Result } from "./order.service";

export type { Result };

type FailCode = Extract<Result<never>, { ok: false }>["code"];

export const fail = (code: FailCode, message: string): Result<never> => ({
  ok: false,
  code,
  message,
});

/**
 * The one shape every small staff change uses (Design 10.1):
 * 1. a repeated double click returns the first result and changes nothing,
 * 2. ONE D1 batch = the change + its audit row + the idempotency note,
 * 3. the first statement must change a row (it carries the version / guard in its WHERE),
 *    otherwise nothing is written and the caller gets `conflict`.
 */
export async function guardedChange<T extends Record<string, string | number | boolean | null>>(
  db: D1Database,
  opts: {
    scope: string;
    key: string;
    value: T;
    now: string;
    /** Statements that run first and may change zero rows (e.g. "switch the other offer off"). */
    before?: D1PreparedStatement[];
    change: D1PreparedStatement;
    audit: AuditInput;
    conflictMessage: string;
  },
): Promise<Result<T>> {
  const prev = await readIdem<T>(db, opts.scope, opts.key);
  if (prev) return { ok: true, value: prev, replay: true };
  const before = opts.before ?? [];
  let dbError = "";
  const res = (await db
    .batch([
      ...before,
      opts.change,
      auditStmt(db, opts.audit),
      idemStmt(db, opts.scope, opts.key, opts.value, opts.now),
    ])
    .catch((e: unknown) => {
      dbError = e instanceof Error ? e.message : String(e);
      return null;
    })) as Array<{ meta?: { changes?: number } }> | null;
  if (!res || !res[before.length]?.meta?.changes) {
    // Staff-only screen: say what the database really complained about (table and column names, no row data),
    // because "already exists" was shown for EVERY failure, which hid the real cause.
    const why = dbError.replace(/^D1_ERROR:\s*/, "").slice(0, 140);
    return fail("conflict", why ? `${opts.conflictMessage} (Database: ${why})` : opts.conflictMessage);
  }
  return { ok: true, value: opts.value };
}

/** Whole rupees only, never negative, never absurd. */
export const isRupees = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 10_000_000;
