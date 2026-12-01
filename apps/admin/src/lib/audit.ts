import type { D1PreparedStatement } from "./types";

export interface AuditInput {
  id: string;
  at: string;
  staffId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  /** Only short ids, counts and codes. NEVER names, phone numbers, notes or typed text. */
  detail?: Record<string, string | number | boolean | null>;
  requestId: string;
}

/**
 * One audit row, written IN THE SAME BATCH as the change (Design 10.1).
 * It only inserts when the previous statement changed a row (changes() > 0), so a lost
 * version race writes no audit row and no history row.
 */
export function auditStmt(db: D1Database, a: AuditInput): D1PreparedStatement {
  const detail = a.detail ?? {};
  for (const v of Object.values(detail)) {
    if (typeof v === "string" && v.length > 80)
      throw new Error("audit detail must not hold free text");
  }
  return db
    .prepare(
      `INSERT INTO audit_log (id, at, staff_id, action, entity_type, entity_id, detail, request_id)
       SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0`,
    )
    .bind(
      a.id,
      a.at,
      a.staffId,
      a.action,
      a.entityType,
      a.entityId,
      JSON.stringify(detail),
      a.requestId,
    );
}

/** Remembers the result of a staff action under (scope, key) so a double click does nothing twice. */
export function idemStmt(
  db: D1Database,
  scope: string,
  key: string,
  result: unknown,
  at: string,
): D1PreparedStatement {
  return db
    .prepare(
      "INSERT INTO idempotency_keys (scope, key, result, created_at) SELECT ?, ?, ?, ? WHERE changes() > 0",
    )
    .bind(scope, key, JSON.stringify(result), at);
}

export async function readIdem<T>(db: D1Database, scope: string, key: string): Promise<T | null> {
  const row = await db
    .prepare("SELECT result FROM idempotency_keys WHERE scope = ? AND key = ?")
    .bind(scope, key)
    .first<{ result: string }>();
  return row ? (JSON.parse(row.result) as T) : null;
}
