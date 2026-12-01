import type { Deps, Staff } from "../env";
import { isoUtc } from "../lib/time";
import { fail, guardedChange, type Result } from "./common";

type Pick2 = Pick<Deps, "now" | "uuid">;
const ROLES = ["owner", "operator", "viewer"] as const;
const EMAIL_RE = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/;

/** Owner adds a person. They can sign in only after Cloudflare Access also lets their email in. */
export async function addStaff(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: { email: string; name: string; role: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  if (!EMAIL_RE.test(email)) return fail("validation", "Email sahi nahi hai.");
  if (name.length < 1 || name.length > 80) return fail("validation", "Naam 1 se 80 akshar ka ho.");
  if (!(ROLES as readonly string[]).includes(input.role))
    return fail("validation", "Role sahi nahi hai.");
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  const id = deps.uuid();
  const r = await guardedChange(db, {
    scope: "staff.add",
    key: input.idempotencyKey,
    value: { id },
    now,
    change: db
      .prepare(
        "INSERT INTO staff_users (id, email, name, role, status, created_at, created_by) VALUES (?, ?, ?, ?, 'active', ?, ?)",
      )
      .bind(id, email, name, input.role, now, staff.id),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "staff.add",
      entityType: "staff",
      entityId: id,
      detail: { role: input.role },
      requestId,
    },
    conflictMessage: "Yeh email pehle se list mein hai.",
  });
  return r;
}

/**
 * The last active owner can never be demoted or disabled, and nobody changes their own
 * account (so an owner cannot lock themselves out by a slip).
 */
const LAST_OWNER_GUARD = `AND (role <> 'owner' OR (SELECT COUNT(*) FROM staff_users WHERE role = 'owner' AND status = 'active' AND id <> ?) > 0)`;

export async function setStaffRole(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: { id: string; role: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  if (!(ROLES as readonly string[]).includes(input.role))
    return fail("validation", "Role sahi nahi hai.");
  if (input.id === staff.id) return fail("not_allowed", "Apna role khud nahi badal sakte.");
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  return guardedChange(db, {
    scope: `staff.role:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db
      .prepare(`UPDATE staff_users SET role = ? WHERE id = ? AND role <> ? ${LAST_OWNER_GUARD}`)
      .bind(input.role, input.id, input.role, input.id),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "staff.role",
      entityType: "staff",
      entityId: input.id,
      detail: { to: input.role },
      requestId,
    },
    conflictMessage:
      "Role nahi badla: banda nahi mila, role pehle se yahi hai, ya yeh aakhri owner hai.",
  });
}

export async function setStaffStatus(
  env: { CORE_DB: D1Database },
  staff: Staff,
  input: { id: string; status: string; idempotencyKey: string },
  requestId: string,
  deps: Pick2,
): Promise<Result<{ id: string }>> {
  if (input.status !== "active" && input.status !== "disabled")
    return fail("validation", "Status sahi nahi hai.");
  if (input.id === staff.id) return fail("not_allowed", "Apna account khud band nahi kar sakte.");
  const db = env.CORE_DB;
  const now = isoUtc(deps.now());
  // Only the "disabled" direction can remove the last owner, but the guard is harmless for "active".
  return guardedChange(db, {
    scope: `staff.status:${input.id}`,
    key: input.idempotencyKey,
    value: { id: input.id },
    now,
    change: db
      .prepare(
        `UPDATE staff_users SET status = ? WHERE id = ? AND status <> ? ${input.status === "disabled" ? LAST_OWNER_GUARD : ""}`,
      )
      .bind(...[input.status, input.id, input.status, ...(input.status === "disabled" ? [input.id] : [])]),
    audit: {
      id: deps.uuid(),
      at: now,
      staffId: staff.id,
      action: "staff.status",
      entityType: "staff",
      entityId: input.id,
      detail: { to: input.status },
      requestId,
    },
    conflictMessage:
      "Status nahi badla: banda nahi mila, pehle se aisa hi hai, ya yeh aakhri owner hai.",
  });
}
