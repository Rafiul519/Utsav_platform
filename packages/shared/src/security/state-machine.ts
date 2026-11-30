import type { OrderStatus, Role } from "../types/domain";

/**
 * Allowed order status moves. Source: System and Database Design section 8.1.
 * Any move that is not in this list is refused.
 *
 * `who`:  "O" = Operator or Owner, "W" = Owner only, "S" = System (scheduled job).
 * `ownerOnlyIf`: for approved -> live, an Owner may publish unpaid (with a written reason).
 */
export type Who = "O" | "W" | "S" | "O_OR_W_ON_REQUEST";

export interface Transition {
  from: OrderStatus | null;
  to: OrderStatus;
  who: "O" | "W" | "S" | "WS";
}

export const TRANSITIONS: readonly Transition[] = [
  { from: null, to: "new", who: "O" },
  { from: "new", to: "collecting", who: "O" },
  { from: "collecting", to: "building", who: "O" },
  { from: "building", to: "in_preview", who: "O" },
  { from: "in_preview", to: "building", who: "O" },
  { from: "in_preview", to: "approved", who: "O" },
  // R-37 (PRD): editing after a preview cancels the approval and returns the order to Building.
  // This move is NOT in the 8.1 table. Included because R-37 is a Must. Needs owner confirmation.
  { from: "approved", to: "building", who: "O" },
  { from: "approved", to: "live", who: "O" },
  { from: "new", to: "cancelled", who: "O" },
  { from: "collecting", to: "cancelled", who: "O" },
  { from: "building", to: "cancelled", who: "O" },
  { from: "in_preview", to: "cancelled", who: "O" },
  { from: "approved", to: "cancelled", who: "O" },
  { from: "live", to: "withdrawn", who: "O" },
  { from: "withdrawn", to: "live", who: "W" }, // reactivate
  { from: "live", to: "expired", who: "S" },
  { from: "expired", to: "live", who: "O" }, // renew within 30 days
  { from: "withdrawn", to: "erased", who: "WS" },
  { from: "expired", to: "erased", who: "WS" },
  { from: "cancelled", to: "erased", who: "WS" },
];

export type Actor = Role | "system";

function actorAllowed(who: Transition["who"], actor: Actor): boolean {
  switch (who) {
    case "O":
      return actor === "operator" || actor === "owner";
    case "W":
      return actor === "owner";
    case "S":
      return actor === "system";
    case "WS":
      return actor === "owner" || actor === "system";
  }
}

export type TransitionCheck =
  | { ok: true }
  | { ok: false; reason: "not_allowed_move" | "role_not_allowed" };

export function checkTransition(
  from: OrderStatus | null,
  to: OrderStatus,
  actor: Actor,
): TransitionCheck {
  const t = TRANSITIONS.find((x) => x.from === from && x.to === to);
  if (!t) return { ok: false, reason: "not_allowed_move" };
  if (!actorAllowed(t.who, actor)) return { ok: false, reason: "role_not_allowed" };
  return { ok: true };
}

export function nextStatuses(from: OrderStatus | null): OrderStatus[] {
  return TRANSITIONS.filter((t) => t.from === from).map((t) => t.to);
}

/** Moves that need a written note (System and Database Design 8.1). */
export function needsNote(from: OrderStatus | null, to: OrderStatus): boolean {
  if (to === "cancelled") return true;
  if (from === "live" && to === "withdrawn") return true;
  if (from === "withdrawn" && to === "live") return true;
  if (from === "expired" && to === "live") return true;
  return false;
}
