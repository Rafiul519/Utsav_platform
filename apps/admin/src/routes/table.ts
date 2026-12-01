import type { Action } from "@utsav/shared";
import * as p from "./pages";
import * as k from "./pages-content";
import * as m from "./pages-manage";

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
  { method: "GET", pattern: /^\/customers$/, action: "customers.view", handler: m.customersList },
  {
    method: "GET",
    pattern: new RegExp(`^/customers/(?<id>${UUIDISH})$`),
    action: "customers.view",
    handler: m.customerDetail,
  },
  { method: "GET", pattern: /^\/pricing$/, action: "pricing.view", handler: m.pricingPage },
  { method: "POST", pattern: /^\/pricing\/new$/, action: "pricing.edit", handler: m.pricingNewPost },
  {
    method: "POST",
    pattern: new RegExp(`^/pricing/(?<id>${UUIDISH})/edit$`),
    action: "pricing.edit",
    handler: m.pricingEditPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/pricing/(?<id>${UUIDISH})/status$`),
    action: "pricing.edit",
    handler: m.pricingStatusPost,
  },
  { method: "GET", pattern: /^\/problems$/, action: "problems.view", handler: m.problemsPage },
  {
    method: "POST",
    pattern: new RegExp(`^/problems/(?<id>${UUIDISH})/status$`),
    action: "problems.act",
    handler: m.problemStatusPost,
  },
  { method: "GET", pattern: /^\/reports$/, action: "reports.view", handler: m.reportsPage },
  { method: "GET", pattern: /^\/templates$/, action: "templates.view", handler: m.templatesPage },
  {
    method: "POST",
    pattern: /^\/templates\/sync$/,
    action: "templates.sync",
    handler: m.templateSyncPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/templates/(?<id>${UUIDISH})/status$`),
    action: "templates.activate",
    handler: m.templateStatusPost,
  },
  { method: "GET", pattern: /^\/staff$/, action: "staff.manage", handler: m.staffPage },
  { method: "POST", pattern: /^\/staff\/new$/, action: "staff.manage", handler: m.staffNewPost },
  {
    method: "POST",
    pattern: new RegExp(`^/staff/(?<id>${UUIDISH})/role$`),
    action: "staff.manage",
    handler: m.staffRolePost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/staff/(?<id>${UUIDISH})/status$`),
    action: "staff.manage",
    handler: m.staffStatusPost,
  },
  { method: "GET", pattern: /^\/audit$/, action: "audit.view", handler: m.auditPage },
  { method: "GET", pattern: /^\/blog$/, action: "blog.view", handler: k.blogList },
  { method: "GET", pattern: /^\/blog\/new$/, action: "blog.edit", handler: k.blogNewForm },
  { method: "POST", pattern: /^\/blog\/new$/, action: "blog.edit", handler: k.blogNewPost },
  { method: "POST", pattern: /^\/blog\/rebuild$/, action: "blog.edit", handler: k.blogRebuildPost },
  {
    method: "GET",
    pattern: new RegExp(`^/blog/(?<id>${UUIDISH})$`),
    action: "blog.view",
    handler: k.blogEdit,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/blog/(?<id>${UUIDISH})/save$`),
    action: "blog.edit",
    handler: k.blogSavePost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/blog/(?<id>${UUIDISH})/publish$`),
    action: "blog.edit",
    handler: k.blogPublishPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/blog/(?<id>${UUIDISH})/unpublish$`),
    action: "blog.edit",
    handler: k.blogUnpublishPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/blog/(?<id>${UUIDISH})/delete$`),
    action: "blog.edit",
    handler: k.blogDeletePost,
  },
  { method: "GET", pattern: /^\/offers$/, action: "offer.view", handler: k.offersPage },
  { method: "POST", pattern: /^\/offers\/new$/, action: "offer.edit", handler: k.offerNewPost },
  {
    method: "POST",
    pattern: new RegExp(`^/offers/(?<id>${UUIDISH})/edit$`),
    action: "offer.edit",
    handler: k.offerEditPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/offers/(?<id>${UUIDISH})/active$`),
    action: "offer.edit",
    handler: k.offerActivePost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/offers/(?<id>${UUIDISH})/delete$`),
    action: "offer.edit",
    handler: k.offerDeletePost,
  },
  { method: "GET", pattern: /^\/redirects$/, action: "blog.view", handler: k.redirectsPage },
  {
    method: "POST",
    pattern: /^\/redirects\/new$/,
    action: "blog.edit",
    handler: k.redirectNewPost,
  },
  {
    method: "POST",
    pattern: new RegExp(`^/redirects/(?<id>${UUIDISH})/delete$`),
    action: "blog.edit",
    handler: k.redirectDeletePost,
  },
  {
    method: "POST",
    pattern: /^\/health\/replay-ledger$/,
    action: "erasure.run",
    handler: p.replayPost,
  },
  { method: "GET", pattern: /^\/health$/, action: "health.view", handler: p.healthPage },
];
