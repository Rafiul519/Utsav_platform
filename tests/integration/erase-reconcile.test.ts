import { describe, expect, it } from "vitest";
import { b2Config, readLedger } from "../../apps/admin/src/jobs/b2";
import {
  eraseOrder,
  replayErasureLedger,
  runScheduledErasure,
} from "../../apps/admin/src/jobs/erase";
import {
  checkPointers,
  cleanOrphans,
  expirySweep,
  repairStuck,
} from "../../apps/admin/src/jobs/reconcile";
import { retentionSweep } from "../../apps/admin/src/jobs/retention";
import { runJob } from "../../apps/admin/src/jobs/runner";
import { minimalPointer, readPointer, writePointer } from "../../apps/admin/src/lib/pointer";
import { withdrawSite } from "../../apps/admin/src/services/site.service";
import {
  approved,
  b2Env,
  count,
  DAY,
  fakeB2,
  key,
  live,
  ptr,
  type S,
  status,
  ver,
} from "../helpers/site-fixture";

function alerts() {
  const sent: Array<{ level: string; text: string }> = [];
  return {
    sent,
    notify: async (level: "P1" | "P2" | "P3", text: string) => void sent.push({ level, text }),
  };
}
const dump = (s: S) =>
  JSON.stringify([
    s.core.prepare("SELECT * FROM orders").all(),
    s.core.prepare("SELECT * FROM customers").all(),
    s.core.prepare("SELECT * FROM approvals").all(),
    s.core.prepare("SELECT * FROM consents").all(),
    s.core.prepare("SELECT * FROM order_status_history").all(),
    s.core.prepare("SELECT * FROM media").all(),
    s.core.prepare("SELECT * FROM sites").all(),
    s.core.prepare("SELECT * FROM audit_log").all(),
    s.core.prepare("SELECT * FROM erasure_log").all(),
  ]);

async function withdrawn() {
  const l = await live();
  const w = await withdrawSite(
    l.s.env,
    l.s.op,
    { orderId: l.id, expectedVersion: ver(l.s), note: "customer ne kaha", idempotencyKey: key() },
    "r",
    l.s.deps,
  );
  if (!w.ok) throw new Error(w.message);
  return l;
}

describe("eraseOrder", () => {
  it("erases everything personal: pointer, files, photos, tokens, database text; keeps the shell and the evidence", async () => {
    const { s, id, slug } = await withdrawn();
    const a = alerts();
    const r = await eraseOrder(s.env, { orderId: id, kind: "requested", staffId: "s-ow" }, "r", {
      ...s.deps,
      notify: a.notify,
    });
    expect(r.ok).toBe(true);
    expect(status(s)).toBe("erased");
    expect(s.PUBLISHED.m.has(`sites/${slug}/pointer.json`)).toBe(false);
    expect([...s.PUBLISHED.m.keys()].filter((k) => k.startsWith("snapshots/")).length).toBe(0);
    expect(
      [...s.PRIVATE.m.keys()].filter((k) => k.startsWith("masters/") || k.startsWith("quarantine/"))
        .length,
    ).toBe(0);
    expect(count(s.intake, "SELECT COUNT(*) n FROM approval_tokens")).toBe(0);
    const text = dump(s);
    for (const secret of [
      "Asha",
      "9876543210",
      "Happy Day",
      "WhatsApp par haan",
      "customer ne kaha",
      "haan",
    ])
      expect(text.includes(secret), secret).toBe(false);
    expect(
      (
        s.core.prepare("SELECT name, phone_e164 p, erased_at e FROM customers").get() as {
          name: string;
          p: string;
          e: string | null;
        }
      ).name,
    ).toBe("[erased]");
    const ord = s.core.prepare("SELECT data d, erased_at e, erase_due_at x FROM orders").get() as {
      d: string;
      e: string | null;
      x: string | null;
    };
    expect(ord.d).toBe("{}");
    expect(ord.x === null).toBe(true);
    expect(ord.e === null).toBe(false);
    expect(count(s.core, "SELECT COUNT(*) n FROM approvals")).toBe(1); // evidence kept
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='order.erase'")).toBe(1);
    expect(count(s.core, "SELECT COUNT(*) n FROM site_addresses WHERE state <> 'deleted'")).toBe(0);
    const log = s.core.prepare("SELECT status, verified_at v, steps FROM erasure_log").get() as {
      status: string;
      v: string | null;
      steps: string;
    };
    expect(log.status).toBe("done");
    expect(log.v === null).toBe(false);
    expect(log.steps.includes("verified")).toBe(true);
    expect(a.sent.length).toBe(0);
  });
  it("refuses live, approved and unknown orders; a second call is a harmless replay", async () => {
    const l = await live();
    const a = await eraseOrder(
      l.s.env,
      { orderId: l.id, kind: "requested", staffId: "s-ow" },
      "r",
      l.s.deps,
    );
    expect(!a.ok && a.code).toBe("not_allowed");
    expect(status(l.s)).toBe("live");
    const ap = await approved();
    expect(
      (
        await eraseOrder(
          ap.s.env,
          { orderId: ap.id, kind: "requested", staffId: "s-ow" },
          "r",
          ap.s.deps,
        )
      ).ok,
    ).toBe(false);
    const n = await eraseOrder(
      l.s.env,
      { orderId: "nope", kind: "requested", staffId: "s-ow" },
      "r",
      l.s.deps,
    );
    expect(!n.ok && n.code).toBe("not_found");
    const w = await withdrawn();
    await eraseOrder(w.s.env, { orderId: w.id, kind: "requested", staffId: "s-ow" }, "r", w.s.deps);
    const again = await eraseOrder(
      w.s.env,
      { orderId: w.id, kind: "requested", staffId: "s-ow" },
      "r",
      w.s.deps,
    );
    expect(again.ok && again.value.replay).toBe(true);
    expect(count(w.s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='order.erase'")).toBe(1);
  });
  it("a cancelled order with no site can be erased too", async () => {
    const { s, id } = await approved();
    s.core.exec("UPDATE orders SET status='cancelled'");
    expect(
      (await eraseOrder(s.env, { orderId: id, kind: "requested", staffId: "s-ow" }, "r", s.deps))
        .ok,
    ).toBe(true);
    expect(status(s)).toBe("erased");
  });
  it("crash half-way: result says so, P1 alert, log 'failed'; the retry finishes and reuses the same log row", async () => {
    const { s, id } = await withdrawn();
    const a = alerts();
    const realDelete = s.PRIVATE.delete.bind(s.PRIVATE);
    let boom = true;
    s.PRIVATE.delete = (async (k: string) => {
      if (boom && k.startsWith("masters/")) throw new Error("r2 down");
      return realDelete(k);
    }) as never;
    const r1 = await eraseOrder(s.env, { orderId: id, kind: "requested", staffId: "s-ow" }, "r", {
      ...s.deps,
      notify: a.notify,
    });
    expect(r1.ok).toBe(false);
    expect(a.sent.some((x) => x.level === "P1")).toBe(true);
    expect(status(s)).toBe("withdrawn");
    expect(
      (s.core.prepare("SELECT status FROM erasure_log").get() as { status: string }).status,
    ).toBe("failed");
    boom = false;
    const r2 = await eraseOrder(
      s.env,
      { orderId: id, kind: "requested", staffId: "s-ow" },
      "r",
      s.deps,
    );
    expect(r2.ok).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM erasure_log")).toBe(1);
    expect(
      (s.core.prepare("SELECT status FROM erasure_log").get() as { status: string }).status,
    ).toBe("done");
  });
  it("customer with another open order is NOT blanked", async () => {
    const { s, id } = await withdrawn();
    s.core.exec(`INSERT INTO orders (id, ref_code, customer_id, source, template_version_id, lang, status, status_changed_at, data, lifetime_days, created_by, created_at, updated_at)
      SELECT 'o2', 'DC-9999', customer_id, 'phone', template_version_id, 'en', 'building', created_at, '{}', 30, created_by, created_at, created_at FROM orders WHERE id='${id}'`);
    await eraseOrder(s.env, { orderId: id, kind: "requested", staffId: "s-ow" }, "r", s.deps);
    expect((s.core.prepare("SELECT name FROM customers").get() as { name: string }).name).toBe(
      "Asha",
    );
  });
  it("scheduled run erases only orders whose date has come", async () => {
    const { s, id } = await withdrawn();
    expect(await runScheduledErasure(s.env, "r", s.deps)).toEqual({ done: 0, failed: 0 });
    expect(status(s)).toBe("withdrawn");
    s.clock.now = new Date(s.clock.now.getTime() + 400 * DAY);
    expect(await runScheduledErasure(s.env, "r", s.deps)).toEqual({ done: 1, failed: 0 });
    expect(status(s)).toBe("erased");
    expect(
      (s.core.prepare("SELECT kind FROM erasure_log WHERE order_id=?").get(id) as { kind: string })
        .kind,
    ).toBe("scheduled");
  });
  it("ledger: erasure writes id and ref to B2; after a 'restore' the replay erases it again", async () => {
    const { s, id } = await withdrawn();
    const b2 = fakeB2();
    const env = { ...s.env, ...b2Env };
    const deps = { ...s.deps, fetch: b2.fetch };
    await eraseOrder(env, { orderId: id, kind: "requested", staffId: "s-ow" }, "r", deps);
    const ledgerKey = [...b2.objects.keys()].find((k) => k.startsWith("ledger/erased/"));
    expect(ledgerKey).toBe(`ledger/erased/${id}.json`);
    expect(new TextDecoder().decode(b2.objects.get(ledgerKey as string))).not.toContain("Asha");
    const cfg = b2Config(env);
    expect((await readLedger(cfg as NonNullable<typeof cfg>, s.clock.now, b2.fetch)).length).toBe(
      1,
    );
    // Simulate restoring an old backup: the order is back, with its data.
    s.core.exec(
      `UPDATE orders SET status='withdrawn', erased_at=NULL, data='{"title":"Happy Day"}'`,
    );
    const rep = await replayErasureLedger(env, "r", deps);
    expect(rep).toEqual({ replayed: 1, alreadyErased: 0, missing: 0 });
    expect(status(s)).toBe("erased");
    expect((await replayErasureLedger(env, "r", deps)).alreadyErased).toBe(1);
    // every request to B2 was signed
    expect(b2.requests.every((q) => q.auth.startsWith("AWS4-HMAC-SHA256 Credential=keyid/"))).toBe(
      true,
    );
  });
});

describe("expirySweep", () => {
  it("marks the site expired, shrinks the pointer, sets the erase date to end + 30 days; before the end nothing happens", async () => {
    const { s, id, slug } = await live();
    expect(await expirySweep(s.env, "r", s.deps)).toEqual({ expired: 0, previewsCleaned: 0 });
    const end = (s.core.prepare("SELECT expires_at x FROM sites").get() as { x: string }).x;
    s.clock.now = new Date(new Date(end).getTime() + 60_000);
    const r = await expirySweep(s.env, "r", s.deps);
    expect(r.expired).toBe(1);
    expect(status(s)).toBe("expired");
    expect(ptr(s, slug)?.state).toBe("withdrawn");
    expect(Object.keys(ptr(s, slug)?.files ?? {}).length).toBe(0);
    const e = (
      s.core.prepare("SELECT erase_due_at e FROM orders WHERE id=?").get(id) as { e: string }
    ).e;
    expect(new Date(e).getTime() - new Date(end).getTime()).toBe(30 * DAY);
    expect(
      (
        s.core.prepare("SELECT state FROM site_addresses WHERE kind='live'").get() as {
          state: string;
        }
      ).state,
    ).toBe("expired");
    expect((await expirySweep(s.env, "r", s.deps)).expired).toBe(0);
  });
  it("old preview links are cleaned only for orders that are not in preview or approved", async () => {
    const { s, previewSlug } = await approved({ paid: true });
    s.clock.now = new Date(s.clock.now.getTime() + 10 * DAY);
    expect((await expirySweep(s.env, "r", s.deps)).previewsCleaned).toBe(0);
    s.core.exec("UPDATE orders SET status='building'");
    expect((await expirySweep(s.env, "r", s.deps)).previewsCleaned).toBe(1);
    expect(s.PUBLISHED.m.has(`sites/${previewSlug}/pointer.json`)).toBe(false);
  });
});

describe("repairStuck", () => {
  it("publish stuck 15+ minutes becomes failed with an alert; stuck media is rejected and its upload removed", async () => {
    const { s, id } = await approved({ paid: true });
    const a = alerts();
    s.core
      .prepare(
        "INSERT INTO sites (order_id, access_mode, auth_version, expires_at, publish_state, publish_started_at) VALUES (?, 'link', 0, '2027-01-01T00:00:00Z', 'publishing', ?)",
      )
      .run(id, "2026-11-30T09:00:00Z");
    s.core
      .prepare(
        "INSERT INTO media (id, order_id, field_key, position, status, created_by, created_at) VALUES ('m-stuck', ?, 'hero', 9, 'processing', 's-op', '2026-11-30T08:00:00Z')",
      )
      .run(id);
    await s.PRIVATE.put("quarantine/m-stuck", "x");
    const r = await repairStuck(s.env, { ...s.deps, notify: a.notify });
    expect(r).toEqual({ publishFailed: 1, mediaRejected: 1 });
    expect((s.core.prepare("SELECT publish_state p FROM sites").get() as { p: string }).p).toBe(
      "failed",
    );
    expect(
      s.core.prepare("SELECT status, reject_reason r FROM media WHERE id='m-stuck'").get() as {
        status: string;
        r: string;
      },
    ).toEqual({ status: "rejected", r: "stuck" });
    expect(s.PRIVATE.m.has("quarantine/m-stuck")).toBe(false);
    expect(a.sent.length).toBe(1);
  });
});

describe("checkPointers", () => {
  it("clean state: nothing to fix, no alerts", async () => {
    const { s } = await live();
    const a = alerts();
    expect(await checkPointers(s.env, "r", { ...s.deps, notify: a.notify })).toEqual({
      checked: 1,
      rebuilt: 0,
      rolledForward: 0,
      alerts: 0,
    });
    expect(a.sent.length).toBe(0);
  });
  it("missing pointer: rebuilt from the database, site serves again", async () => {
    const { s, slug } = await live();
    const a = alerts();
    await s.PUBLISHED.delete(`sites/${slug}/pointer.json`);
    const r = await checkPointers(s.env, "r", { ...s.deps, notify: a.notify });
    expect(r.rebuilt).toBe(1);
    expect(ptr(s, slug)?.state).toBe("live");
    expect(Object.keys(ptr(s, slug)?.files ?? {}).length > 0).toBe(true);
    expect(a.sent[0]?.level).toBe("P2");
    expect((await checkPointers(s.env, "r", { ...s.deps, notify: a.notify })).rebuilt).toBe(0);
  });
  it("corrupt pointer: rebuilt", async () => {
    const { s, slug } = await live();
    await s.PUBLISHED.put(`sites/${slug}/pointer.json`, "{not json");
    expect((await checkPointers(s.env, "r", s.deps)).rebuilt).toBe(1);
    expect(ptr(s, slug)?.state).toBe("live");
  });
  it("pointer changed outside the system (same seq, other etag): P1 alert, nothing touched", async () => {
    const { s, slug } = await live();
    const a = alerts();
    s.PUBLISHED.touch(`sites/${slug}/pointer.json`);
    const r = await checkPointers(s.env, "r", { ...s.deps, notify: a.notify });
    expect(r.alerts).toBe(1);
    expect(a.sent[0]?.level).toBe("P1");
  });
  it("withdraw crashed after the pointer: the database is rolled forward to withdrawn", async () => {
    const { s, id, slug } = await live();
    const cur = await readPointer(s.PUBLISHED as never, slug);
    const addr = s.core
      .prepare("SELECT id, pointer_seq q FROM site_addresses WHERE kind='live'")
      .get() as { id: string; q: number };
    await writePointer(
      s.PUBLISHED as never,
      slug,
      minimalPointer(
        { siteAddressId: addr.id, seq: addr.q },
        "withdrawn",
        "2026-11-30T10:00:00Z",
        "2027-03-01T00:00:00Z",
      ),
      cur?.etag ?? null,
    );
    const r = await checkPointers(s.env, "r", s.deps);
    expect(r.rolledForward).toBe(1);
    expect(status(s)).toBe("withdrawn");
    expect(
      count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='site.withdraw_rollforward'"),
    ).toBe(1);
    expect((await checkPointers(s.env, "r", s.deps)).rolledForward).toBe(0);
    expect(id.length > 0).toBe(true);
  });
  it("same snapshot, higher seq (renew or reset crashed before the database): seq and etag are recorded", async () => {
    const { s, slug } = await live();
    const cur = await readPointer(s.PUBLISHED as never, slug);
    const p = { ...(cur?.pointer as object), seq: (cur?.pointer?.seq ?? 0) + 1 };
    await writePointer(s.PUBLISHED as never, slug, p as never, cur?.etag ?? null);
    expect((await checkPointers(s.env, "r", s.deps)).rolledForward).toBe(1);
    expect((await checkPointers(s.env, "r", s.deps)).alerts).toBe(0);
  });
  it("pointer still live while the order is withdrawn in the database: shut and alerted", async () => {
    const { s } = await live();
    const a = alerts();
    s.core.exec(
      "UPDATE orders SET status='withdrawn'; UPDATE site_addresses SET state='withdrawn' WHERE kind='live'",
    );
    const r = await checkPointers(s.env, "r", { ...s.deps, notify: a.notify });
    expect(r.rebuilt).toBe(1);
    expect(a.sent.length).toBe(1);
  });
});

describe("cleanOrphans", () => {
  it("removes old orphan snapshot files and revokes an unknown live pointer; leaves recent and known things alone", async () => {
    const { s, slug } = await live();
    const a = alerts();
    const old = new Date(s.clock.now.getTime() - 3 * 3_600_000);
    await s.PUBLISHED.put("snapshots/orphan-old/index.html", "x");
    s.PUBLISHED.setUploaded("snapshots/orphan-old/index.html", old);
    await s.PUBLISHED.put("snapshots/orphan-new/index.html", "x");
    const foreign = "abcdefghij012345";
    await s.PUBLISHED.put(
      `sites/${foreign}/pointer.json`,
      JSON.stringify({
        v: 1,
        siteAddressId: "x",
        state: "live",
        snapshotId: "s",
        templateRef: "t@1",
        lang: "en",
        expiresAt: "2099-01-01T00:00:00Z",
        access: { mode: "link", authVersion: 0 },
        files: {},
        hosts: [],
        seq: 1,
        updatedAt: "2026-01-01T00:00:00Z",
      }),
    );
    s.PUBLISHED.setUploaded(`sites/${foreign}/pointer.json`, old);
    const r = await cleanOrphans(s.env, { ...s.deps, notify: a.notify });
    expect(r).toEqual({ orphanSnapshots: 1, orphanPointers: 1 });
    expect(s.PUBLISHED.m.has("snapshots/orphan-old/index.html")).toBe(false);
    expect(s.PUBLISHED.m.has("snapshots/orphan-new/index.html")).toBe(true);
    expect(ptr(s, foreign)?.state).toBe("revoked");
    expect(ptr(s, slug)?.state).toBe("live");
    expect(a.sent[0]?.level).toBe("P1");
  });
});

describe("retentionSweep", () => {
  it("deletes only data past its retention date", async () => {
    const s = (await approved()).s;
    const t = (days: number) => new Date(s.clock.now.getTime() - days * DAY).toISOString();
    s.intake.exec(`INSERT INTO enquiries (id, ref_code, created_at, name, phone_e164, template_slug, consent_version, consent_at, dedup_key) VALUES
      ('e-old','E-1','${t(31)}','x','+911','t','v','${t(31)}','d1'),('e-new','E-2','${t(5)}','x','+912','t','v','${t(5)}','d2')`);
    s.intake.exec(
      `INSERT INTO client_errors (id, at, message) VALUES ('c-old','${t(31)}','m'),('c-new','${t(1)}','m')`,
    );
    s.core.exec(
      `INSERT INTO idempotency_keys (scope, key, result, created_at) VALUES ('x','old','{}','${new Date(s.clock.now.getTime() - 49 * 3_600_000).toISOString()}'),('x','new','{}','${t(0)}')`,
    );
    s.core.exec(
      `INSERT INTO job_runs (id, job, started_at, status) VALUES ('j-old','x','${t(91)}','ok'),('j-new','x','${t(1)}','ok')`,
    );
    const r = await retentionSweep(s.env, s.deps);
    expect(r.enquiries).toBe(1);
    expect(r.clientErrors).toBe(1);
    expect((r.idempotencyKeys ?? 0) >= 1).toBe(true);
    expect(r.jobRuns).toBe(1);
    expect(count(s.intake, "SELECT COUNT(*) n FROM enquiries")).toBe(1);
    expect(count(s.core, "SELECT COUNT(*) n FROM idempotency_keys WHERE key='new'")).toBe(1);
    expect(count(s.core, "SELECT COUNT(*) n FROM job_runs WHERE id='j-new'")).toBe(1);
  });
});

describe("runJob", () => {
  it("records ok runs and pings; records failures with only the error name, alerts P2 and pings fail", async () => {
    const s = (await approved()).s;
    const a = alerts();
    const pings: string[] = [];
    const deps = {
      ...s.deps,
      notify: a.notify,
      ping: async (j: string, ok: boolean) => void pings.push(`${j}:${ok}`),
    };
    const ok = await runJob(s.env, "demo", deps, async () => ({ n: 3 }));
    expect(ok).toEqual({ ok: true, summary: { n: 3 } });
    const bad = await runJob(s.env, "demo2", deps, async () => {
      throw new TypeError("secret phone 9876543210");
    });
    expect(bad.ok).toBe(false);
    expect(pings).toEqual(["demo:true", "demo2:false"]);
    expect(a.sent.length).toBe(1);
    const rows = JSON.stringify(s.core.prepare("SELECT * FROM job_runs").all());
    expect(rows.includes("9876543210")).toBe(false);
    expect(rows.includes("TypeError")).toBe(true);
    expect(a.sent[0]?.text.includes("9876543210")).toBe(false);
  });
});
