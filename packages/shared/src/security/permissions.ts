import type { Role } from "../types/domain";

/**
 * The single role matrix. Source: System and Database Design 7.4 and 7.5.
 * "Deny by default": an action that is not listed here is refused for everyone.
 */
export type Action =
  | "dashboard.view"
  | "inbox.view"
  | "inbox.import"
  | "inbox.dismiss"
  | "orders.view"
  | "orders.create"
  | "orders.edit"
  | "orders.transition"
  | "media.write"
  | "preview.create"
  | "approval.record"
  | "publish"
  | "publish.unpaid"
  | "site.withdraw"
  | "site.reactivate"
  | "site.renew"
  | "site.revokeLink"
  | "site.resetPassword"
  | "site.googleVisibility"
  | "reports.view"
  | "customers.view"
  | "erasure.run"
  | "templates.view"
  | "templates.sync"
  | "templates.activate"
  | "staff.manage"
  | "audit.view"
  | "health.view"
  | "pricing.view"
  | "pricing.edit"
  | "blog.view"
  | "blog.edit"
  | "offer.view"
  | "offer.edit"
  | "problems.view"
  | "problems.act";

const RANK: Record<Role, number> = { viewer: 1, operator: 2, owner: 3 };

const MIN_ROLE: Record<Action, Role> = {
  "dashboard.view": "viewer",
  "inbox.view": "viewer",
  "inbox.import": "operator",
  "inbox.dismiss": "operator",
  "orders.view": "viewer",
  "orders.create": "operator",
  "orders.edit": "operator",
  "orders.transition": "operator",
  "media.write": "operator",
  "preview.create": "operator",
  "approval.record": "operator",
  publish: "operator",
  "publish.unpaid": "owner",
  "site.withdraw": "operator",
  "site.reactivate": "owner",
  "site.renew": "operator",
  "site.revokeLink": "operator",
  "site.resetPassword": "operator",
  "site.googleVisibility": "owner",
  "reports.view": "viewer",
  "customers.view": "viewer",
  "erasure.run": "owner",
  "templates.view": "viewer",
  "templates.sync": "operator",
  "templates.activate": "owner",
  "staff.manage": "owner",
  "audit.view": "owner",
  "health.view": "viewer",
  "pricing.view": "viewer",
  "pricing.edit": "owner",
  "blog.view": "viewer",
  "blog.edit": "operator",
  "offer.view": "viewer",
  "offer.edit": "owner",
  "problems.view": "viewer",
  "problems.act": "operator",
};

export const ALL_ACTIONS = Object.keys(MIN_ROLE) as Action[];

/** `role` null means signed out: always refused. */
export function can(role: Role | null | undefined, action: Action): boolean {
  if (!role) return false;
  const min = MIN_ROLE[action];
  if (!min) return false;
  return RANK[role] >= RANK[min];
}

export function minRoleFor(action: Action): Role {
  return MIN_ROLE[action];
}
