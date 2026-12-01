import type { Action } from "@utsav/shared";
import * as p from "./pages";

export interface Route {
  method: "GET" | "POST";
  pattern: RegExp;
  /** Deny by default: every route MUST name the action that guards it. */
  action: Action;
  /** true = body is multipart (photo upload). */
  upload?: boolean;
  handler: (c: p.Ctx) => Promise<p.Out>;
}

const UUIDISH = "[A-Za-z0-9-]{1,64}";

export const ROUTES: Route[] = [
  { method: "GET", pattern: /^\/$/, action: "dashboard.view", handler: p.dashboard },
  { method: "GET", pattern: /^\/inbox$/, action: "inbox.view", handler: p.inbox },
  {
    method: "POST",
    pattern: new RegExp(`^/inbox/(?<id>${UUIDISH})/import$`),
    action: "inbox.import",
    handler: p.importPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/inbox/(?<id>${UUIDISH})/dismiss$`),
    action: "inbox.dismiss",
    handler: p.dismissPost,
  },
  { method: "GET", pattern: /^\/orders$/, action: "orders.view", handler: p.ordersList },
  { method: "GET", pattern: /^\/orders\/new$/, action: "orders.create", handler: p.orderNewForm },
  { method: "POST", pattern: /^\/orders\/new$/, action: "orders.create", handler: p.orderNewPost },
  {
    method: "GET",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})$`),
    action: "orders.view",
    handler: p.orderDetail,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/details$`),
    action: "orders.edit",
    handler: p.detailsPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/transition$`),
    action: "orders.transition",
    handler: p.transitionPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/media$`),
    action: "media.write",
    upload: true,
    handler: p.mediaUploadPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/media/(?<id>${UUIDISH})/delete$`),
    action: "media.write",
    handler: p.mediaDeletePost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/media/reorder$`),
    action: "media.write",
    handler: p.mediaReorderPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/preview$`),
    action: "preview.create",
    handler: p.previewPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/approval/record$`),
    action: "approval.record",
    handler: p.approvalRecordPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/payment$`),
    action: "orders.edit",
    handler: p.paymentPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/publish$`),
    action: "publish",
    handler: p.publishPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/withdraw$`),
    action: "site.withdraw",
    handler: p.withdrawPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/reactivate$`),
    action: "site.reactivate",
    handler: p.reactivatePost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/renew$`),
    action: "site.renew",
    handler: p.renewPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/revoke-link$`),
    action: "site.revokeLink",
    handler: p.revokeLinkPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/reset-password$`),
    action: "site.resetPassword",
    handler: p.resetPasswordPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/google-visibility$`),
    action: "site.googleVisibility",
    handler: p.googlePost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/orders/(?<id>${UUIDISH})/erase$`),
    action: "erasure.run",
    handler: p.erasePost,
  },
  { method: "GET", pattern: /^\/health$/, action: "health.view", handler: p.healthPage },
];
