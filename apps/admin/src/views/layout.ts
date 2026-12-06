import { can, escapeAttr, escapeHtml, type Role } from "@utsav/shared";
import type { Staff } from "../env";

/** Strict CSP: no inline style, no inline script. All CSS comes from /static/admin.css. */
export const ADMIN_CSP = [
  "default-src 'none'",
  "img-src 'self'",
  "style-src 'self'",
  "script-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * The look of every admin screen. Colors, spacing and shadows are defined once as variables at the top.
 * Old class names (.card, .badge, .row, .field ...) are kept so every existing screen still works.
 * New class names: .sidebar .topbar .page-head .tiles .tile .chips .chip .queue .qrow .btn
 * No inline styles anywhere (the CSP forbids them): only this file styles the pages.
 */
export const ADMIN_CSS = `
:root{--brand:#5b1a2e;--brand-2:#7a2a42;--canvas:#faf6f3;--surface:#fff;--ink:#2a1a20;--muted:#7a6168;--line:#eadde1;--tint:#f4e9ec;--danger:#b00020;--warn:#a65b00;--good:#1b6b2a;--hair:rgba(91,26,46,.08);--ease:cubic-bezier(.16,1,.3,1);--shadow:0 1px 2px rgba(42,26,32,.05),0 8px 24px rgba(42,26,32,.06)}
*{box-sizing:border-box}
body{margin:0;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--canvas);color:var(--ink);display:flex;min-height:100vh}
main{flex:1;min-width:0;padding:28px 40px 48px;max-width:1180px}
h2{margin-top:0;margin-bottom:16px;color:var(--brand);font-size:22px;line-height:1.25;font-weight:600}
h3{font-size:16px;font-weight:600}
a{color:var(--brand)}

.sidebar{width:232px;flex:none;align-self:flex-start;position:sticky;top:0;height:100vh;height:100dvh;overflow-y:auto;display:flex;flex-direction:column;background:var(--brand);color:#fff;padding:22px 0 16px}
.brand{margin:0 20px 10px;font-size:18px;font-weight:600;letter-spacing:.01em}
.nav-group{margin:0 0 4px}
.nav-label{margin:14px 20px 4px;font-size:12px;color:#d9b8c1}
.sidebar a{position:relative;display:flex;align-items:center;gap:12px;min-height:44px;padding:0 20px;color:#f3dfe4;text-decoration:none;transition:background-color 180ms var(--ease),color 180ms var(--ease)}
.sidebar a:hover{background:rgba(255,255,255,.08);color:#fff}
.sidebar a.on{background:rgba(255,255,255,.14);color:#fff;font-weight:600}
.sidebar a.on::before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:3px;border-radius:0 3px 3px 0;background:#fff}
.sidebar a:focus-visible{outline:2px solid #fff;outline-offset:-2px}
.ic{width:18px;height:18px;flex:none}
.pill{margin-left:auto;min-width:22px;padding:1px 7px;border-radius:11px;background:#fff;color:var(--brand);font-size:12px;font-weight:600;text-align:center;font-variant-numeric:tabular-nums}
.who{margin:auto 20px 0;padding-top:16px;border-top:1px solid rgba(255,255,255,.14);font-size:12px;color:#d9b8c1}

.topbar,.scrim{display:none}
#nav-toggle{display:none}
.skip{position:absolute;left:12px;top:-64px;z-index:100;padding:8px 14px;border-radius:8px;background:#fff;color:var(--brand);box-shadow:var(--shadow);text-decoration:none}
.skip:focus{top:12px}

table{border-collapse:collapse;width:100%;background:var(--surface)}
th,td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{background:var(--tint);font-weight:600;font-size:13px}
.card{background:var(--surface);border:1px solid var(--hair);border-radius:12px;padding:18px 20px;margin-bottom:16px;box-shadow:var(--shadow)}
.late{color:var(--danger);font-weight:600}.soon{color:var(--warn);font-weight:600}
.badge{display:inline-block;padding:2px 9px;border-radius:10px;background:var(--tint);font-size:12px}
.err{background:#fde8ea;border:1px solid #e9a3ab;padding:10px;border-radius:8px;margin-bottom:12px}
.ok{background:#e8f5ea;border:1px solid #a3d6ab;padding:10px;border-radius:8px;margin-bottom:12px}
label{display:block;margin:10px 0 4px;font-weight:600}
input,select,textarea{width:100%;max-width:420px;padding:8px 10px;border:1px solid #cdb9bf;border-radius:8px;font:inherit;background:#fff;color:inherit;transition:border-color 180ms var(--ease),box-shadow 180ms var(--ease)}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--brand);box-shadow:0 0 0 3px rgba(91,26,46,.14)}
input[type=checkbox]{width:auto}
button{background:var(--brand);color:#fff;border:0;padding:9px 16px;border-radius:8px;font:inherit;cursor:pointer;transition:background-color 180ms var(--ease)}
button:hover{background:var(--brand-2)}
button.alt{background:#8a6b74}
button.alt:hover{background:#74555e}
button:focus-visible,a:focus-visible{outline:2px solid #b83a5a;outline-offset:2px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}

.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:0 18px;border-radius:8px;background:var(--brand);color:#fff;font-weight:600;text-decoration:none;box-shadow:0 1px 2px rgba(42,26,32,.18),0 6px 16px rgba(91,26,46,.22);transition:background-color 180ms var(--ease),transform 180ms var(--ease)}
.btn:hover{background:var(--brand-2);transform:translateY(-1px)}
.btn.ghost{background:rgba(91,26,46,.07);color:var(--brand);box-shadow:none}
.btn.ghost:hover{background:rgba(91,26,46,.12)}

.page-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:22px}
.page-head h2{margin:0}
.sub{margin:2px 0 0;font-size:14px;color:var(--muted)}
.actions{display:flex;gap:10px;flex-wrap:wrap}

.tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-bottom:28px}
.tile{display:block;padding:18px 18px 16px;background:var(--surface);border:1px solid var(--hair);border-radius:14px;box-shadow:var(--shadow);color:inherit;text-decoration:none;transition:transform 200ms var(--ease),box-shadow 200ms var(--ease)}
.tile:hover{transform:translateY(-2px);box-shadow:0 2px 4px rgba(42,26,32,.06),0 14px 32px rgba(42,26,32,.1)}
.tile .ic{color:var(--muted)}
.tile .num{display:block;margin:10px 0 2px;font-size:30px;line-height:1.1;font-weight:600;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
.tile .lbl{display:block;font-size:13px;color:var(--muted)}
.tile .note{display:block;margin-top:6px;font-size:12px;font-weight:600;color:var(--muted)}
.tile.alert .ic,.tile.alert .num,.tile.alert .lbl,.tile.alert .note{color:var(--danger)}
.tile.alert .num{font-weight:700}

.section-head{margin:0 0 10px}
.section-head h3{margin:0}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.chip{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:0 14px;border-radius:999px;background:rgba(91,26,46,.06);color:var(--ink);font-size:14px;text-decoration:none;transition:background-color 180ms var(--ease)}
.chip:hover{background:rgba(91,26,46,.12)}
.chip.on{background:var(--brand);color:#fff}
.chip .n{font-weight:600;font-variant-numeric:tabular-nums}
.other-head{margin:28px 0 8px;font-size:14px;color:var(--muted)}
.chips.quiet .chip{min-height:32px;padding:0 12px;font-size:13px;background:transparent;border:1px solid var(--hair);color:var(--muted)}
.chips.quiet .chip:hover{background:rgba(91,26,46,.06)}

.queue{background:var(--surface);border:1px solid var(--hair);border-radius:14px;box-shadow:var(--shadow);overflow:hidden}
.qhead,.qrow{display:grid;grid-template-columns:96px minmax(0,1.1fr) minmax(0,1.4fr) 160px;gap:16px;align-items:center;padding:14px 20px}
.qhead{padding-top:10px;padding-bottom:10px;border-bottom:1px solid var(--line);font-size:12px;color:var(--muted)}
.qrow{border-bottom:1px solid var(--line);color:inherit;text-decoration:none;transition:background-color 180ms var(--ease)}
.qrow:last-child{border-bottom:0}
.qrow:hover{background:#fbf7f8}
.qrow.is-late{box-shadow:inset 3px 0 0 var(--danger)}
.qref{font-weight:600;color:var(--brand)}
.qname,.qact{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qact{color:var(--muted)}
.qclock{justify-self:end;font-size:13px;text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}
.qclock.late{color:var(--danger);font-weight:600}
.qclock.soon{color:var(--warn);font-weight:600}
.qempty{padding:28px 20px;color:var(--muted)}
.qmore{margin:12px 2px 0;font-size:13px;color:var(--muted)}

.list-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
.list-head h2{margin:0}
.toolbar{display:flex;align-items:center;gap:14px;margin-bottom:14px}
.chipbar{position:relative;display:flex;align-items:center;gap:8px;flex:1;min-width:0}
.chipscroll{display:flex;gap:8px;flex:0 1 auto;min-width:0;overflow-x:auto;padding:2px 0;scrollbar-width:none}
.chipscroll::-webkit-scrollbar{display:none}
.chipscroll .chip{flex:none;white-space:nowrap}
.more{position:relative;flex:none}
.more summary{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 14px;border:1px solid var(--hair);border-radius:999px;background:var(--surface);color:var(--muted);font-size:14px;cursor:pointer;list-style:none;user-select:none;transition:background-color 180ms var(--ease)}
.more summary::-webkit-details-marker{display:none}
.more summary:hover,.more[open] summary{background:rgba(91,26,46,.08)}
.more.on summary{background:var(--brand);border-color:transparent;color:#fff}
.more-menu{position:absolute;right:0;top:calc(100% + 6px);z-index:35;min-width:190px;padding:6px;background:var(--surface);border:1px solid var(--hair);border-radius:12px;box-shadow:0 2px 4px rgba(42,26,32,.06),0 14px 32px rgba(42,26,32,.14)}
.more-menu a{display:flex;justify-content:space-between;gap:16px;padding:9px 12px;border-radius:8px;color:var(--ink);font-size:14px;text-decoration:none}
.more-menu a:hover{background:rgba(91,26,46,.06)}
.more-menu a.on{background:var(--brand);color:#fff}
.more-menu .n{font-variant-numeric:tabular-nums;opacity:.7}
.search{display:flex;align-items:center;gap:8px;flex:none}
.search input[name=q]{width:240px;max-width:none}
.search button{min-height:38px;padding:0 16px;background:rgba(91,26,46,.07);color:var(--brand);font-weight:600}
.search button:hover{background:rgba(91,26,46,.13)}
.search .clear{font-size:13px;color:var(--muted)}

.listbox{--cols:1fr;position:relative;max-height:calc(100vh - 250px);max-height:calc(100dvh - 250px);overflow-y:auto;scrollbar-width:thin;scrollbar-color:#cdb9bf transparent;border:1px solid var(--hair);border-radius:14px;box-shadow:var(--shadow);background:linear-gradient(#fff 30%,rgba(255,255,255,0)) top/100% 28px no-repeat local,linear-gradient(rgba(255,255,255,0),#fff 70%) bottom/100% 28px no-repeat local,radial-gradient(farthest-side at 50% 0,rgba(42,26,32,.16),rgba(42,26,32,0)) top/100% 12px no-repeat scroll,radial-gradient(farthest-side at 50% 100%,rgba(42,26,32,.16),rgba(42,26,32,0)) bottom/100% 12px no-repeat scroll,#fff}
.cols-orders{--cols:104px minmax(0,1.3fr) 130px 150px minmax(0,1fr) 20px}
.cols-cust{--cols:minmax(0,1.3fr) minmax(0,1fr) 100px minmax(0,1fr) 20px}
.lhead,.lrow{display:grid;grid-template-columns:var(--cols);gap:16px;align-items:center;padding:12px 20px}
.lhead{position:sticky;top:0;z-index:2;padding-top:9px;padding-bottom:9px;background:var(--tint);border-bottom:1px solid var(--line);font-size:12px;color:var(--muted)}
.lrow{border-bottom:1px solid var(--line);color:inherit;text-decoration:none;transition:background-color 180ms var(--ease)}
.lrow:last-child{border-bottom:0}
.lrow:hover{background:#fbf7f8}
.lrow.is-late{box-shadow:inset 3px 0 0 var(--danger)}
.lref{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;color:var(--brand)}
.lrow:hover .lref,.lrow:focus-visible .lref{text-decoration:underline;text-underline-offset:3px}
.lcust{min-width:0}
.lcust .nm{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lcust .ph{display:block;font-size:12px;color:var(--muted)}
.lupd,.lcount{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--muted)}
.chev{justify-self:end;color:var(--muted);transition:color 180ms var(--ease),transform 180ms var(--ease)}
.lrow:hover .chev{color:var(--brand);transform:translateX(2px)}
.spill{display:inline-block;padding:2px 10px;border-radius:999px;background:var(--tint);color:#5b3a45;font-size:12px;font-weight:500;white-space:nowrap}
.s-building{background:#efe7e9;color:#5b3a45}
.s-in_preview{background:#fdf0d5;color:#7a4b00}
.s-approved{background:#e3f1e5;color:#1b6b2a}
.s-live{background:#d6eed9;color:#14551f}
.s-cancelled,.s-withdrawn,.s-expired,.s-erased{background:#ece8e9;color:#6a5a60}
.cpill{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.cpill.late{background:#fde8ea;color:#8f0019}
.cpill.soon{background:#fdf0d5;color:#8a4b00}
.cpill.calm{padding:0;background:transparent;color:var(--muted);font-weight:400}
.lempty{padding:32px 20px;text-align:center;color:var(--muted)}
.lnote{margin:10px 2px 0;font-size:13px;color:var(--muted)}

.scrollbox{max-height:calc(100vh - 190px);max-height:calc(100dvh - 190px);overflow-y:auto;scrollbar-width:thin;scrollbar-color:#cdb9bf transparent}
.scrollbox.plain{background:linear-gradient(var(--canvas) 30%,rgba(250,246,243,0)) top/100% 28px no-repeat local,linear-gradient(rgba(250,246,243,0),var(--canvas) 70%) bottom/100% 28px no-repeat local,radial-gradient(farthest-side at 50% 0,rgba(42,26,32,.14),rgba(42,26,32,0)) top/100% 12px no-repeat scroll,radial-gradient(farthest-side at 50% 100%,rgba(42,26,32,.14),rgba(42,26,32,0)) bottom/100% 12px no-repeat scroll,var(--canvas)}
.enq{padding:16px 18px}
.enq-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;margin-bottom:12px}
.enq-ref{font-weight:600;color:var(--brand)}
.enq-name{font-weight:600}
.enq-meta{font-size:13px;color:var(--muted)}
.enq-body{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"fields fields" "import dismiss";gap:12px;align-items:center}
.enq-form,.enq-dismiss{display:contents}
.enq-grid{grid-area:fields;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.enq-grid label{margin:0;font-size:12px;font-weight:500;color:var(--muted)}
.enq-grid input,.enq-grid select{max-width:none;margin-top:3px}
.enq-import{grid-area:import;justify-self:start;min-height:40px;padding:0 24px;font-weight:600}
.enq-dismiss .linkbtn{grid-area:dismiss}
.enq-ck{margin-top:14px;border-top:1px solid var(--line,rgba(0,0,0,.08));padding-top:10px}
.enq-ck summary{cursor:pointer;font-weight:600;color:var(--brand)}
.ck-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:10px}
.ck-h{font-size:12px;font-weight:600;color:var(--muted);margin-bottom:4px}
.ck-text{width:100%;max-width:none;font:inherit;font-size:13px;line-height:1.45;resize:vertical}
.ck-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
@media(max-width:720px){.ck-grid{grid-template-columns:minmax(0,1fr)}}
.linkbtn{padding:8px 12px;background:transparent;color:var(--muted);font-weight:500}
.linkbtn:hover{background:rgba(176,0,32,.07);color:var(--danger)}

.field{margin:16px 0}.field label{margin:0 0 2px}
.req{color:var(--danger);font-weight:700}.opt{font-size:12px;font-weight:400;color:#8a6b74;margin-left:4px}
.hint{font-size:13px;color:#7a6168;margin:2px 0 6px}
.count{display:block;text-align:right;max-width:420px;font-size:12px;color:#8a6b74}.count.near{color:var(--warn);font-weight:600}
.details-form input,.details-form select,.details-form textarea{max-width:560px}
.details-form textarea{min-height:110px}
.needs{border-color:#e08a95;background:#fff7f8}
.invalid{border-color:var(--danger);background:#fde8ea;outline:2px solid #f3b6bd}
.invalid:focus{border-color:var(--danger);box-shadow:0 0 0 3px rgba(176,0,32,.15)}
.fe{color:var(--danger);font-size:13px;margin-top:4px}
.progress{display:inline-block;padding:2px 10px;border-radius:10px;background:#fde8ea;color:var(--danger);font-weight:600}.progress.full{background:#e8f5ea;color:var(--good)}
.badge.good{background:#e8f5ea;color:var(--good)}.badge.bad{background:#fde8ea;color:var(--danger)}
.photo-block{border-top:1px solid var(--line);padding:12px 0}.photo-block h4{margin:0 0 4px}
.count-chip{font-size:12px;font-weight:600;background:var(--tint);padding:2px 8px;border-radius:10px;margin-left:6px}
.ph-list{list-style:none;padding:0;margin:8px 0}.ph-list li{display:flex;gap:8px;align-items:center;padding:4px 0}
form.inline{display:inline}button.small{padding:3px 10px;font-size:13px}
form.upload{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
button[disabled]{opacity:.6;cursor:wait}
.toast{position:fixed;top:16px;right:16px;max-width:380px;z-index:99;padding:12px 16px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.2);cursor:pointer;font-weight:600}

@media(max-width:1100px){.tiles{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:900px){
body{display:block}
main{padding:20px 16px 40px}
.topbar{position:sticky;top:0;z-index:40;display:flex;align-items:center;justify-content:space-between;gap:12px;height:56px;padding:0 16px;background:rgba(250,246,243,.88);-webkit-backdrop-filter:saturate(1.4) blur(12px);backdrop-filter:saturate(1.4) blur(12px);border-bottom:1px solid var(--line)}
.brand-m{font-size:17px;font-weight:600;color:var(--brand)}
.menu-btn{display:inline-flex;align-items:center;gap:8px;margin:0;min-height:40px;padding:0 14px;border-radius:8px;background:var(--brand);color:#fff;font-weight:600;cursor:pointer;user-select:none}
#nav-toggle{display:block;position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);opacity:0}
#nav-toggle:focus-visible ~ .topbar .menu-btn{outline:2px solid #b83a5a;outline-offset:2px}
.sidebar{position:fixed;z-index:60;top:0;left:0;bottom:0;height:auto;width:min(280px,86vw);transform:translateX(-100%);visibility:hidden;transition:transform 240ms var(--ease),visibility 240ms}
#nav-toggle:checked ~ .sidebar{transform:none;visibility:visible}
.scrim{display:block;position:fixed;inset:0;z-index:50;margin:0;background:rgba(42,26,32,.42);opacity:0;pointer-events:none;transition:opacity 240ms var(--ease)}
#nav-toggle:checked ~ .scrim{opacity:1;pointer-events:auto}
.toast{left:16px;right:16px;max-width:none}
}
@media(max-width:700px){
.actions{width:100%}
.actions .btn{flex:1 1 100%}
.tile{padding:14px}
.tile .num{font-size:26px}
.qhead{display:none}
.qrow{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"ref clock" "name name" "act act";gap:2px 12px;padding:12px 16px}
.qref{grid-area:ref}
.qclock{grid-area:clock}
.qname{grid-area:name}
.qact{grid-area:act}
}
@media(max-width:340px){.tiles{grid-template-columns:minmax(0,1fr)}}
@media(max-width:900px){
.listbox{max-height:calc(100vh - 310px);max-height:calc(100dvh - 310px)}
.scrollbox{max-height:calc(100vh - 250px);max-height:calc(100dvh - 250px)}
}
@media(max-width:700px){
main table{display:block;overflow-x:auto}
.list-head{flex-wrap:wrap}
.list-head .btn{width:100%}
.toolbar{position:sticky;top:56px;z-index:30;flex-direction:column;align-items:stretch;gap:10px;margin:0 -16px 12px;padding:10px 16px;background:rgba(250,246,243,.92);-webkit-backdrop-filter:saturate(1.4) blur(12px);backdrop-filter:saturate(1.4) blur(12px);border-bottom:1px solid var(--line)}
.search{order:-1;width:100%}
.search input[name=q]{flex:1;width:auto;min-width:0}
.listbox{max-height:none;overflow:visible;background:#fff}
.scrollbox{max-height:none;overflow:visible}
.lhead{display:none}
.lrow{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"a b" "c d";gap:4px 12px;padding:12px 14px}
.c-a{grid-area:a}
.c-b{grid-area:b;justify-self:end}
.c-c{grid-area:c}
.c-d{grid-area:d;justify-self:end}
.c-x{display:none}
.enq-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
.enq-import{justify-self:stretch}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition-duration:.01ms!important;animation-duration:.01ms!important}}
`;

/** Small line icons (drawn inline because the CSP does not allow icon fonts or outside files). */
// biome-ignore format: the icon paths are long single lines
const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  orders: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  tag: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
  redirect: '<polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/>',
  card: '<rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/>',
  staff: '<rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  pulse: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
} as const;

export type IconName = keyof typeof ICONS;

/** One small inline SVG icon. Decorative only (hidden from screen readers). */
export function icon(name: IconName): string {
  return `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
}

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  action: Parameters<typeof can>[1];
}

/** The menu, in three groups. A group with no allowed item for the signed-in role is not shown at all. */
const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Daily work",
    items: [
      { href: "/", label: "Dashboard", icon: "grid", action: "dashboard.view" },
      { href: "/inbox", label: "Inbox", icon: "inbox", action: "inbox.view" },
      { href: "/orders", label: "Orders", icon: "orders", action: "orders.view" },
      { href: "/customers", label: "Customers", icon: "users", action: "customers.view" },
      { href: "/problems", label: "Problems", icon: "alert", action: "problems.view" },
    ],
  },
  {
    label: "Website",
    items: [
      { href: "/blog", label: "Blog", icon: "edit", action: "blog.view" },
      { href: "/offers", label: "Offers", icon: "tag", action: "offer.view" },
      { href: "/redirects", label: "Redirects", icon: "redirect", action: "blog.view" },
      { href: "/pricing", label: "Pricing", icon: "card", action: "pricing.view" },
      { href: "/templates", label: "Templates", icon: "layout", action: "templates.view" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/reports", label: "Reports", icon: "chart", action: "reports.view" },
      { href: "/staff", label: "Staff", icon: "staff", action: "staff.manage" },
      { href: "/audit", label: "Audit", icon: "list", action: "audit.view" },
      { href: "/health", label: "Health", icon: "pulse", action: "health.view" },
    ],
  },
];

function navLink(n: NavItem, path: string, inboxCount: number | undefined): string {
  let on = path === n.href;
  if (n.href !== "/" && path.startsWith(`${n.href}/`)) on = true;
  const cls = on ? ' class="on" aria-current="page"' : "";
  let pill = "";
  if (n.href === "/inbox" && inboxCount !== undefined && inboxCount > 0) {
    const shown = inboxCount > 99 ? "99+" : String(inboxCount);
    pill = `<span class="pill">${shown}</span>`;
  }
  return `<a href="${escapeAttr(n.href)}"${cls}>${icon(n.icon)}<span>${escapeHtml(n.label)}</span>${pill}</a>`;
}

export function page(opts: {
  title: string;
  staff: Staff;
  path: string;
  body: string;
  flash?: { kind: "ok" | "err"; text: string };
  /** Number of new enquiries, shown in a small pill next to Inbox. Leave out to show no pill. */
  inboxCount?: number;
}): string {
  const role = opts.staff.role as Role;
  const blocks: string[] = [];
  for (const group of NAV_GROUPS) {
    const items = group.items.filter((n) => can(role, n.action));
    if (items.length === 0) continue;
    let links = "";
    for (const n of items) {
      links += navLink(n, opts.path, opts.inboxCount);
    }
    const label = `<div class="nav-label">${escapeHtml(group.label)}</div>`;
    blocks.push(`<div class="nav-group">${label}${links}</div>`);
  }
  const nav = blocks.join("");
  const flash = opts.flash
    ? `<div class="${opts.flash.kind}">${escapeHtml(opts.flash.text)}</div>`
    : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${escapeHtml(opts.title)} | Utsav Admin</title>
<link rel="stylesheet" href="/static/admin.css"><script src="/static/admin.js" defer></script></head><body>
<input type="checkbox" id="nav-toggle" aria-label="Open or close the menu">
<a class="skip" href="#main">Skip to content</a>
<header class="topbar"><span class="brand-m">Utsav Admin</span><label class="menu-btn" for="nav-toggle">${icon("menu")}<span>Menu</span></label></header>
<nav class="sidebar" id="sidebar" aria-label="Main"><div class="brand">Utsav Admin</div>${nav}<div class="who">${escapeHtml(opts.staff.name)}<br>${escapeHtml(opts.staff.role)}</div></nav>
<label class="scrim" for="nav-toggle"></label>
<main id="main">${flash}${opts.body}</main></body></html>`;
}

/** The small search box above a list. It is a plain GET form, so it works without JavaScript. */
export function searchBox(opts: {
  action: string;
  q: string;
  placeholder: string;
  clearHref: string;
  fields?: Record<string, string>;
}): string {
  let extra = "";
  for (const [k, v] of Object.entries(opts.fields ?? {})) {
    extra += `<input type="hidden" name="${escapeAttr(k)}" value="${escapeAttr(v)}">`;
  }
  let clear = "";
  if (opts.q) clear = `<a class="clear" href="${escapeAttr(opts.clearHref)}">Clear</a>`;
  return `<form method="get" action="${escapeAttr(opts.action)}" class="search" role="search">${extra}<input name="q" value="${escapeAttr(opts.q)}" placeholder="${escapeAttr(opts.placeholder)}" maxlength="40" aria-label="Search" autocomplete="off" enterkeyhint="search"><button>Search</button>${clear}</form>`;
}

/** Every POST form carries the signed token and a fresh idempotency key. */
export function hidden(formToken: string, idemKey: string): string {
  return `<input type="hidden" name="form_token" value="${escapeAttr(formToken)}"><input type="hidden" name="idempotency_key" value="${escapeAttr(idemKey)}">`;
}
