import {
  logLine,
  type OrderStatus,
  type Pointer,
  randomSlug,
  randomToken,
  sha256Hex,
} from "@utsav/shared";
import type { Deps, Env, Staff } from "../env";
import { auditStmt, idemStmt, readIdem } from "../lib/audit";
import { addDays, isoUtc } from "../lib/time";
import type { Result } from "./order.service";
import { prepareRender } from "./render-order";

const fail = (
  code: Extract<Result<never>, { ok: false }>["code"],
  message: string,
): Result<never> => ({ ok: false, code, message });

/** Preview bar script. Served from the snapshot itself (CSP: script-src 'self'), so no inline script is needed. */
export const PREVIEW_BAR_JS = `(function(){
var bar=document.getElementById("dc-preview-bar");if(!bar)return;
var token=bar.getAttribute("data-token"),api=bar.getAttribute("data-api"),msg=document.getElementById("dc-preview-msg");
function send(decision){
fetch(api+"/v1/approvals",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:token,decision:decision})})
.then(function(r){msg.textContent=r.ok?(decision==="approve"?"Thank you, we have your approval.":"Thank you, we will make the changes."):"Please message us on WhatsApp.";})
.catch(function(){msg.textContent="Please message us on WhatsApp.";});}
document.getElementById("dc-approve").addEventListener("click",function(){send("approve");});
document.getElementById("dc-changes").addEventListener("click",function(){send("changes");});
})();
`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function addPreviewBar(html: string, token: string, apiOrigin: string): string {
  const bar = `<div id="dc-preview-bar" data-token="${esc(token)}" data-api="${esc(apiOrigin)}"><span>Preview</span> <button type="button" id="dc-approve">Approve</button> <button type="button" id="dc-changes">Request changes</button> <span id="dc-preview-msg"></span></div><script src="preview-bar.js" defer></script>`;
  const i = html.lastIndexOf("</body>");
  return i === -1 ? html + bar : html.slice(0, i) + bar + html.slice(i);
}

export { contentHash } from "./render-order";

const nowSec = (d: Date) => isoUtc(d);

interface OrderForPreview {
  id: string;
  status: OrderStatus;
  version: number;
  data: string;
  lang: "en" | "hi";
  created_at: string;
  lifetime_days: number | null;
  price_amount_inr: number | null;
  tv_id: string;
  manifest: string;
  tslug: string;
  tversion: string;
}

export async function createPreview(
  env: Pick<Env, "CORE_DB" | "INTAKE_DB" | "PRIVATE" | "PUBLISHED" | "API_ORIGIN">,
  staff: Staff,
  input: { orderId: string; expectedVersion: number; idempotencyKey: string },
  requestId: string,
  deps: Pick<Deps, "now" | "uuid" | "render" | "slug" | "token">,
): Promise<Result<{ slug: string; snapshotId: string; version: number }>> {
  const db = env.CORE_DB;
  const scope = `preview.create:${input.orderId}`;
  const prev = await readIdem<{ slug: string; snapshotId: string; version: number }>(
    db,
    scope,
    input.idempotencyKey,
  );
  if (prev) return { ok: true, value: prev, replay: true };

  const o = await db
    .prepare(
      `SELECT o.id, o.status, o.version, o.data, o.lang, o.created_at, o.lifetime_days, o.price_amount_inr, tv.id AS tv_id, tv.manifest, t.slug AS tslug, tv.version AS tversion
       FROM orders o JOIN template_versions tv ON tv.id = o.template_version_id JOIN templates t ON t.id = tv.template_id WHERE o.id = ?`,
    )
    .bind(input.orderId)
    .first<OrderForPreview>();
  if (!o) return fail("not_found", "Order nahi mila.");
  if (o.version !== input.expectedVersion)
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  if (o.status !== "building")
    return fail("not_allowed", "Preview sirf Building status se banta hai.");
  if (!o.lifetime_days || o.price_amount_inr === null)
    return fail("validation", "Preview se pehle din aur price set karein.");

  const prep = await prepareRender(
    db,
    {
      id: o.id,
      data: o.data,
      lang: o.lang,
      created_at: o.created_at,
      manifest: o.manifest,
      tslug: o.tslug,
      tversion: o.tversion,
    },
    deps.render,
  );
  if (!prep.ok) return prep;
  const { ids, byId, files, hash } = prep.value;

  const now = deps.now();
  const nowIso = nowSec(now);
  const snapshotId = deps.uuid();
  const addressId = deps.uuid();
  const slug = (deps.slug ?? randomSlug)();
  const rawToken = (deps.token ?? randomToken)();
  const expires = isoUtc(addDays(now, 7));

  const withBar: Record<string, string> = {
    ...files,
    "index.html": addPreviewBar(files["index.html"] ?? "", rawToken, env.API_ORIGIN),
    "preview-bar.js": PREVIEW_BAR_JS,
  };

  const fileList: Record<string, { key: string; ct: string; bytes: number }> = {};
  let stage = "start";
  let put: Awaited<ReturnType<typeof env.PUBLISHED.put>> = null;
  try {
    // Files first (harmless: nothing points at them yet).
    const base = `snapshots/${snapshotId}`;
    stage = "files: site files to the published bucket";
    const enc = new TextEncoder();
    for (const [path, text] of Object.entries(withBar)) {
      const bytes = enc.encode(text);
      const ct = path.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8";
      await env.PUBLISHED.put(`${base}/${path}`, bytes);
      fileList[path] = { key: `${base}/${path}`, ct, bytes: bytes.length };
    }
    stage = "files: photos from private to published bucket";
    for (const id of ids) {
      const m = byId.get(id) as NonNullable<ReturnType<typeof byId.get>>;
      for (const [kind, src] of [
        ["display", m.display_key],
        ["thumb", m.thumb_key],
      ] as const) {
        const obj = await env.PRIVATE.get(src);
        if (!obj) return fail("conflict", "Photo ki file nahi mili. Photo dobara upload karein.");
        const buf = new Uint8Array(await obj.arrayBuffer());
        const path = `m/${id}-${kind}.webp`;
        await env.PUBLISHED.put(`${base}/${path}`, buf);
        fileList[path] = { key: `${base}/${path}`, ct: "image/webp", bytes: buf.length };
      }
    }

    stage = "old preview links";
    // Older preview links stop working (only one preview link at a time).
    const olds = (
      await db
        .prepare(
          "SELECT id, slug FROM site_addresses WHERE order_id = ? AND kind='preview' AND state='active'",
        )
        .bind(o.id)
        .all<{ id: string; slug: string }>()
    ).results;
    for (const old of olds) await revokePointer(env.PUBLISHED, old.slug, old.id, nowIso);

    stage = "approval token (intake database)";
    // Approval token (hash only) in intake_db. An unused token is harmless; the reconciler removes it.
    await env.INTAKE_DB.batch([
      env.INTAKE_DB.prepare(
        "UPDATE approval_tokens SET revoked_at = ? WHERE order_id = ? AND revoked_at IS NULL",
      ).bind(nowIso, o.id),
      env.INTAKE_DB.prepare(
        "INSERT INTO approval_tokens (id, token_hash, order_id, snapshot_id, content_hash, expires_at, created_at) VALUES (?,?,?,?,?,?,?)",
      ).bind(deps.uuid(), await sha256Hex(rawToken), o.id, snapshotId, hash, expires, nowIso),
    ]);

    stage = "pointer file (the link itself)";
    // Pointer written last.
    const pointer: Pointer = {
      v: 1,
      siteAddressId: addressId,
      state: "preview",
      snapshotId,
      templateRef: `${o.tslug}@${o.tversion}`,
      lang: o.lang,
      expiresAt: expires,
      access: { mode: "link", authVersion: 0 },
      files: fileList,
      hosts: [],
      seq: 1,
      updatedAt: nowIso,
    };
    put = await env.PUBLISHED.put(`sites/${slug}/pointer.json`, JSON.stringify(pointer), {
      onlyIf: { etagDoesNotMatch: "*" },
    });
    if (!put) return fail("conflict", "Link ban nahi paya. Dobara try karein.");
  } catch (err) {
    // A storage or database call failed. Say which step, so the operator is not left with a bare 500.
    const reason = err instanceof Error ? err.message.slice(0, 80) : "unknown";
    logLine("error", "preview_step_failed", { requestId, stage, reason });
    return fail("conflict", `Preview nahi ban paya. Step: ${stage}. Wajah: ${reason}.`);
  }

  const out = { slug, snapshotId, version: o.version + 1 };
  const stmts = [
    db
      .prepare(
        `UPDATE orders SET status='in_preview', status_changed_at=?, updated_at=?, version=version+1, clock_started_at=NULL, clock_kind=NULL
         WHERE id=? AND status='building' AND version=?`,
      )
      .bind(nowIso, nowIso, o.id, o.version),
    db
      .prepare(
        `INSERT INTO snapshots (id, order_id, kind, template_version_id, content_hash, files, created_by, created_at)
         SELECT ?,?,'preview',?,?,?,?,? WHERE changes() > 0`,
      )
      .bind(snapshotId, o.id, o.tv_id, hash, JSON.stringify(fileList), staff.id, nowIso),
    db
      .prepare(
        `INSERT INTO site_addresses (id, order_id, kind, slug, state, snapshot_id, expires_at, pointer_seq, pointer_etag, created_at, state_changed_at)
         SELECT ?,?,'preview',?,'active',?,?,1,?,?,? WHERE changes() > 0`,
      )
      .bind(
        addressId,
        o.id,
        slug,
        snapshotId,
        expires,
        (put as { etag?: string }).etag ?? null,
        nowIso,
        nowIso,
      ),
    db
      .prepare(
        "INSERT INTO order_status_history (id, order_id, from_status, to_status, at, staff_id, note) SELECT ?,?,'building','in_preview',?,?,NULL WHERE changes() > 0",
      )
      .bind(deps.uuid(), o.id, nowIso, staff.id),
    auditStmt(db, {
      id: deps.uuid(),
      at: nowIso,
      staffId: staff.id,
      action: "preview.create",
      entityType: "order",
      entityId: o.id,
      detail: { snapshot: snapshotId },
      requestId,
    }),
    idemStmt(db, scope, input.idempotencyKey, out, nowIso),
    // Older preview addresses are marked revoked only if our order update really happened.
    db
      .prepare(
        `UPDATE site_addresses SET state='revoked', state_changed_at=?
         WHERE order_id=? AND kind='preview' AND state='active' AND id<>?
           AND EXISTS (SELECT 1 FROM site_addresses WHERE id=?)`,
      )
      .bind(nowIso, o.id, addressId, addressId),
  ];
  let res: Array<{ meta?: { changes?: number } }>;
  try {
    res = (await db.batch(stmts)) as typeof res;
  } catch {
    await env.PUBLISHED.delete(`sites/${slug}/pointer.json`);
    const again = await readIdem<typeof out>(db, scope, input.idempotencyKey);
    return again
      ? { ok: true, value: again, replay: true }
      : fail("conflict", "Preview nahi ban paya. Dobara try karein.");
  }
  if (!res[0]?.meta?.changes) {
    // Lost the race: take the new link away again so nobody can open a preview of a stale order.
    await env.PUBLISHED.delete(`sites/${slug}/pointer.json`);
    return fail("conflict", "Yeh order kisi aur ne badal diya hai. Page reload karein.");
  }
  return { ok: true, value: out };
}

/** Overwrites a pointer with the minimal revoked form (no file list, no password hash). Safe to repeat. */
export async function revokePointer(
  bucket: Env["PUBLISHED"],
  slug: string,
  addressId: string,
  nowIso: string,
): Promise<void> {
  const cur = await bucket.get(`sites/${slug}/pointer.json`);
  let seq = 0;
  if (cur) {
    try {
      seq = (JSON.parse(await cur.text()) as { seq?: number }).seq ?? 0;
    } catch {
      seq = 0;
    }
  }
  const p: Pointer = {
    v: 1,
    siteAddressId: addressId,
    state: "revoked",
    snapshotId: "",
    templateRef: "",
    lang: "en",
    expiresAt: nowIso,
    access: { mode: "link", authVersion: 0 },
    files: {},
    hosts: [],
    seq: seq + 1,
    updatedAt: nowIso,
  };
  await bucket.put(`sites/${slug}/pointer.json`, JSON.stringify(p));
}
