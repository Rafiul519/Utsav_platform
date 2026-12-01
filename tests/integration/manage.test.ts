import { describe, expect, it } from "vitest";
import {
  createPreset,
  editPreset,
  setPresetStatus,
  setTemplateStatus,
} from "../../apps/admin/src/services/catalog.service";
import { foldProblems, setProblemStatus } from "../../apps/admin/src/services/problems.service";
import { addStaff, setStaffRole, setStaffStatus } from "../../apps/admin/src/services/staff.service";
import { count, key, setup } from "../helpers/site-fixture";

const ok = (r: { ok: boolean }) => r.ok;
const code = (r: { ok: boolean; code?: string }) => (r.ok ? "ok" : r.code);

describe("Pricing presets (owner)", () => {
  it("creates a preset, writes one audit row with ids and numbers only, and a double click adds nothing", async () => {
    const s = setup();
    const k = key();
    const input = {
      label: "Standard 90 din",
      durationDays: 90,
      priceAmountInr: 499,
      sortOrder: 1,
      templateSlug: "",
      idempotencyKey: k,
    };
    const a = await createPreset(s.env, s.owner, input, "r", s.deps);
    const b = await createPreset(s.env, s.owner, input, "r", s.deps);
    expect(ok(a)).toBe(true);
    expect(ok(b)).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM price_presets")).toBe(1);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='pricing.create'")).toBe(1);
    const row = s.core.prepare("SELECT detail FROM audit_log WHERE action='pricing.create'").get() as {
      detail: string;
    };
    expect(row.detail.includes("Standard")).toBe(false);
  });

  it("refuses bad input and unknown templates without writing anything", async () => {
    const s = setup();
    const base = {
      label: "x",
      durationDays: 30,
      priceAmountInr: 100,
      sortOrder: 0,
      templateSlug: "",
    };
    const bad = [
      { ...base, label: "  " },
      { ...base, label: "y".repeat(61) },
      { ...base, durationDays: 0 },
      { ...base, durationDays: 4000 },
      { ...base, priceAmountInr: -1 },
      { ...base, priceAmountInr: 1.5 },
      { ...base, sortOrder: 10000 },
      { ...base, templateSlug: "nope" },
    ];
    for (const b of bad)
      expect(code(await createPreset(s.env, s.owner, { ...b, idempotencyKey: key() }, "r", s.deps))).toBe(
        "validation",
      );
    expect(count(s.core, "SELECT COUNT(*) n FROM price_presets")).toBe(0);
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log")).toBe(0);
  });

  it("a preset can be tied to one template", async () => {
    const s = setup();
    const r = await createPreset(
      s.env,
      s.owner,
      {
        label: "Ref only",
        durationDays: 30,
        priceAmountInr: 0,
        sortOrder: 0,
        templateSlug: "ref-test",
        idempotencyKey: key(),
      },
      "r",
      s.deps,
    );
    expect(ok(r)).toBe(true);
    expect(count(s.core, "SELECT COUNT(*) n FROM price_presets WHERE template_id='t1'")).toBe(1);
  });

  it("edit changes the row; an unknown id changes nothing and writes no audit row", async () => {
    const s = setup();
    const c = await createPreset(
      s.env,
      s.owner,
      { label: "A", durationDays: 30, priceAmountInr: 10, sortOrder: 0, idempotencyKey: key() },
      "r",
      s.deps,
    );
    if (!c.ok) throw new Error(c.message);
    const e1 = await editPreset(
      s.env,
      s.owner,
      { id: c.value.id, label: "B", durationDays: 60, priceAmountInr: 20, sortOrder: 2, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(ok(e1)).toBe(true);
    const row = s.core.prepare("SELECT label, duration_days d, price_amount_inr p FROM price_presets").get() as {
      label: string;
      d: number;
      p: number;
    };
    expect(row.label).toBe("B");
    expect(row.d).toBe(60);
    expect(row.p).toBe(20);
    const audits = count(s.core, "SELECT COUNT(*) n FROM audit_log");
    const e2 = await editPreset(
      s.env,
      s.owner,
      { id: "missing", label: "B", durationDays: 60, priceAmountInr: 20, sortOrder: 2, idempotencyKey: key() },
      "r",
      s.deps,
    );
    expect(code(e2)).toBe("conflict");
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log")).toBe(audits);
  });

  it("retire and re-activate; doing the same thing twice is refused", async () => {
    const s = setup();
    const c = await createPreset(
      s.env,
      s.owner,
      { label: "A", durationDays: 30, priceAmountInr: 10, sortOrder: 0, idempotencyKey: key() },
      "r",
      s.deps,
    );
    if (!c.ok) throw new Error(c.message);
    const st = (status: string) =>
      setPresetStatus(s.env, s.owner, { id: c.value.id, status, idempotencyKey: key() }, "r", s.deps);
    expect(ok(await st("retired"))).toBe(true);
    expect(code(await st("retired"))).toBe("conflict");
    expect(ok(await st("active"))).toBe(true);
    expect(code(await st("deleted"))).toBe("validation");
  });
});

describe("Template on/off (owner)", () => {
  it("retiring and activating works; a template with no released version cannot be activated", async () => {
    const s = setup();
    const st = (id: string, status: string) =>
      setTemplateStatus(s.env, s.owner, { id, status, idempotencyKey: key() }, "r", s.deps);
    expect(ok(await st("t1", "retired"))).toBe(true);
    expect(
      (s.core.prepare("SELECT status FROM templates WHERE id='t1'").get() as { status: string }).status,
    ).toBe("retired");
    expect(ok(await st("t1", "active"))).toBe(true);

    s.core.exec(
      "INSERT INTO templates (id,slug,name,category,status) VALUES ('t2','empty','Empty','baby','retired')",
    );
    expect(code(await st("t2", "active"))).toBe("conflict");
    s.core.exec(
      "INSERT INTO template_versions (id,template_id,version,manifest,content_hash,status,released_at) VALUES ('tv2','t2','1.0.0','{}','h','deprecated','t')",
    );
    expect(code(await st("t2", "active"))).toBe("conflict"); // deprecated is not released
  });

  it("retiring a template does not touch existing orders", async () => {
    const s = setup();
    s.core.exec(
      `INSERT INTO customers (id,name,phone_e164,created_at,updated_at) VALUES ('c1','A','+919876543210','t','t');
       INSERT INTO orders (id,ref_code,customer_id,source,template_version_id,lang,status,status_changed_at,lifetime_days,created_by,created_at,updated_at)
       VALUES ('o1','UT-1','c1','phone','tv1','en','building','t',90,'s-op','t','t')`,
    );
    await setTemplateStatus(s.env, s.owner, { id: "t1", status: "retired", idempotencyKey: key() }, "r", s.deps);
    expect(count(s.core, "SELECT COUNT(*) n FROM orders WHERE status='building'")).toBe(1);
  });
});

describe("Staff management (owner)", () => {
  const add = (s: ReturnType<typeof setup>, email: string, role = "operator", name = "Ravi") =>
    addStaff(s.env, s.owner, { email, name, role, idempotencyKey: key() }, "r", s.deps);

  it("adds a person with a lower-cased email and writes an audit row without the email", async () => {
    const s = setup();
    const r = await add(s, "  Ravi@Example.COM ");
    expect(ok(r)).toBe(true);
    const row = s.core.prepare("SELECT email, role, status, created_by FROM staff_users WHERE name='Ravi'").get() as {
      email: string;
      role: string;
      status: string;
      created_by: string;
    };
    expect(row.email).toBe("ravi@example.com");
    expect(row.role).toBe("operator");
    expect(row.status).toBe("active");
    expect(row.created_by).toBe("s-ow");
    const a = s.core.prepare("SELECT detail FROM audit_log WHERE action='staff.add'").get() as { detail: string };
    expect(a.detail.includes("ravi")).toBe(false);
  });

  it("refuses a bad email, a bad role, an empty name and a duplicate email", async () => {
    const s = setup();
    expect(code(await add(s, "not-an-email"))).toBe("validation");
    expect(code(await add(s, "a@b.com", "admin"))).toBe("validation");
    expect(code(await add(s, "a@b.com", "viewer", " "))).toBe("validation");
    expect(ok(await add(s, "dup@x.com"))).toBe(true);
    expect(code(await add(s, "DUP@x.com"))).toBe("conflict");
    expect(count(s.core, "SELECT COUNT(*) n FROM audit_log WHERE action='staff.add'")).toBe(1);
  });

  it("nobody changes their own role or status", async () => {
    const s = setup();
    expect(
      code(await setStaffRole(s.env, s.owner, { id: "s-ow", role: "viewer", idempotencyKey: key() }, "r", s.deps)),
    ).toBe("not_allowed");
    expect(
      code(await setStaffStatus(s.env, s.owner, { id: "s-ow", status: "disabled", idempotencyKey: key() }, "r", s.deps)),
    ).toBe("not_allowed");
  });

  it("the last active owner cannot be demoted or disabled, but can once another owner exists", async () => {
    const s = setup();
    s.core.exec(
      "INSERT INTO staff_users (id,email,name,role,created_at) VALUES ('o2','o2@x.com','Two','owner','t')",
    );
    const acting = { ...s.owner, id: "o2", email: "o2@x.com", name: "Two" };
    // o2 demotes s-ow: allowed, o2 is still an owner.
    expect(ok(await setStaffRole(s.env, acting, { id: "s-ow", role: "viewer", idempotencyKey: key() }, "r", s.deps))).toBe(true);
    // Now o2 is the ONLY owner. Someone else trying to demote or disable o2 is refused by the database guard.
    expect(code(await setStaffRole(s.env, s.owner, { id: "o2", role: "viewer", idempotencyKey: key() }, "r", s.deps))).toBe("conflict");
    expect(code(await setStaffStatus(s.env, s.owner, { id: "o2", status: "disabled", idempotencyKey: key() }, "r", s.deps))).toBe("conflict");
    expect((s.core.prepare("SELECT role, status FROM staff_users WHERE id='o2'").get() as { role: string; status: string }).role).toBe("owner");
    // A disabled owner does not count as "another owner".
    s.core.exec("UPDATE staff_users SET role='owner' WHERE id='s-ow'");
    expect(ok(await setStaffStatus(s.env, acting, { id: "s-ow", status: "disabled", idempotencyKey: key() }, "r", s.deps))).toBe(true);
    expect(code(await setStaffStatus(s.env, s.owner, { id: "o2", status: "disabled", idempotencyKey: key() }, "r", s.deps))).toBe("conflict");
  });

  it("an operator can be disabled and enabled again", async () => {
    const s = setup();
    const st = (status: string) =>
      setStaffStatus(s.env, s.owner, { id: "s-op", status, idempotencyKey: key() }, "r", s.deps);
    expect(ok(await st("disabled"))).toBe(true);
    expect((s.core.prepare("SELECT status FROM staff_users WHERE id='s-op'").get() as { status: string }).status).toBe("disabled");
    expect(code(await st("disabled"))).toBe("conflict");
    expect(ok(await st("active"))).toBe(true);
  });
});

describe("Problems: folding public reports into the staff list", () => {
  const report = (s: ReturnType<typeof setup>, id: string, at: string, code_ = "load_failed", path = "/templates/") =>
    s.intake
      .prepare(
        "INSERT INTO problem_reports (id, received_at, area, code, path, status_code, browser_family) VALUES (?,?,?,?,?,?,?)",
      )
      .run(id, at, "template_page", code_, path, 500, "chrome");

  it("groups equal reports into one counted row and empties the public table", async () => {
    const s = setup();
    report(s, "r1", "2026-11-30T09:00:00Z");
    report(s, "r2", "2026-11-30T09:05:00Z");
    report(s, "r3", "2026-11-30T09:10:00Z", "other", "/contact/");
    const out = await foldProblems(s.env, s.deps);
    expect(out.problemReports).toBe(3);
    expect(out.problemKinds).toBe(2);
    expect(count(s.core, "SELECT COUNT(*) n FROM problems")).toBe(2);
    expect(count(s.core, "SELECT COUNT(*) n FROM problems WHERE count=2")).toBe(1);
    expect(count(s.intake, "SELECT COUNT(*) n FROM problem_reports")).toBe(0);
    const row = s.core
      .prepare("SELECT first_seen_at f, last_seen_at l, summary FROM problems WHERE count=2")
      .get() as { f: string; l: string; summary: string };
    expect(row.f).toBe("2026-11-30T09:00:00Z");
    expect(row.l).toBe("2026-11-30T09:05:00Z");
    expect(row.summary).toBe("load_failed on /templates/");
    const again = await foldProblems(s.env, s.deps);
    expect(again.problemReports).toBe(0);
  });

  it("a new report adds to an open problem's counter", async () => {
    const s = setup();
    report(s, "r1", "2026-11-30T09:00:00Z");
    await foldProblems(s.env, s.deps);
    report(s, "r2", "2026-11-30T10:00:00Z");
    await foldProblems(s.env, s.deps);
    expect(count(s.core, "SELECT COUNT(*) n FROM problems")).toBe(1);
    expect(count(s.core, "SELECT count n FROM problems")).toBe(2);
  });

  it("a fixed problem that comes back is re-opened and its keep-until date is cleared", async () => {
    const s = setup();
    report(s, "r1", "2026-11-30T09:00:00Z");
    await foldProblems(s.env, s.deps);
    const id = (s.core.prepare("SELECT id FROM problems").get() as { id: string }).id;
    const fx = await setProblemStatus(s.env, s.op, { id, status: "fixed", idempotencyKey: key() }, "r", s.deps);
    expect(ok(fx)).toBe(true);
    const fixed = s.core.prepare("SELECT status, fixed_by, delete_after FROM problems").get() as {
      status: string;
      fixed_by: string;
      delete_after: string;
    };
    expect(fixed.status).toBe("fixed");
    expect(fixed.fixed_by).toBe("s-op");
    expect(fixed.delete_after).toBe("2026-12-14T10:00:00Z"); // 14 days after the fixture clock
    report(s, "r2", "2026-12-01T09:00:00Z");
    await foldProblems(s.env, s.deps);
    const back = s.core.prepare("SELECT status, fixed_by, fixed_at, delete_after, count FROM problems").get() as {
      status: string;
      fixed_by: string | null;
      fixed_at: string | null;
      delete_after: string | null;
      count: number;
    };
    expect(back.status).toBe("open");
    expect(back.fixed_by).toBeNull();
    expect(back.fixed_at).toBeNull();
    expect(back.delete_after).toBeNull();
    expect(back.count).toBe(2);
  });

  it("marking needs_retry or open keeps no delete date; same status twice is refused; bad status refused", async () => {
    const s = setup();
    report(s, "r1", "2026-11-30T09:00:00Z");
    await foldProblems(s.env, s.deps);
    const id = (s.core.prepare("SELECT id FROM problems").get() as { id: string }).id;
    const st = (status: string) =>
      setProblemStatus(s.env, s.op, { id, status, idempotencyKey: key() }, "r", s.deps);
    expect(ok(await st("needs_retry"))).toBe(true);
    expect(code(await st("needs_retry"))).toBe("conflict");
    expect(code(await st("bogus"))).toBe("validation");
    expect(count(s.core, "SELECT COUNT(*) n FROM problems WHERE delete_after IS NULL")).toBe(1);
  });
});
