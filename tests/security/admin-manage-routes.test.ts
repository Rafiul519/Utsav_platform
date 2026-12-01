import { describe, expect, it } from "vitest";
import { get, makeApp, post, WHO } from "../helpers/admin-http";

const n = (a: ReturnType<typeof makeApp>, sql: string) =>
  (a.core.prepare(sql).get() as { n: number }).n;

function withData() {
  const a = makeApp();
  a.core.exec(`INSERT INTO customers (id,name,phone_e164,created_at,updated_at) VALUES
    ('c1','Asha <script>x</script>','+919876543210','2026-11-01T00:00:00Z','2026-11-01T00:00:00Z'),
    ('c2','Ravi','+919811122233','2026-11-02T00:00:00Z','2026-11-02T00:00:00Z');
    INSERT INTO templates (id,slug,name,category,status) VALUES ('t1','ref-test','Ref','birthday','active');
    INSERT INTO price_presets (id,template_id,label,duration_days,price_amount_inr,created_by,created_at,updated_at)
      VALUES ('p1',NULL,'Standard',90,499,'s-ow','t','t');
    INSERT INTO problems (id,fingerprint,area,summary,first_seen_at,last_seen_at) VALUES ('pr1','fp1','website','load_failed on /x/','t','t');
    INSERT INTO audit_log (id,at,staff_id,action,entity_type,entity_id,detail,request_id)
      VALUES ('a1','2026-11-30T09:00:00Z','s-ow','order.payment','order','o1','{"to":"<b>paid</b>"}','r');`);
  return a;
}

describe("Part C3a pages: who may open what", () => {
  it("every role sees the pages it is allowed to, with status 200", async () => {
    const a = withData();
    const open: Array<[string, Array<keyof typeof WHO>]> = [
      ["/customers", ["viewer", "operator", "owner"]],
      ["/customers/c1", ["viewer", "operator", "owner"]],
      ["/pricing", ["viewer", "operator", "owner"]],
      ["/problems", ["viewer", "operator", "owner"]],
      ["/reports", ["viewer", "operator", "owner"]],
      ["/templates", ["viewer", "operator", "owner"]],
      ["/staff", ["owner"]],
      ["/audit", ["owner"]],
    ];
    for (const [path, roles] of open)
      for (const r of roles) expect((await get(a, path, WHO[r])).res.status, `${r} ${path}`).toBe(200);
  });

  it("staff and audit pages are closed to viewer and operator (403)", async () => {
    const a = withData();
    for (const path of ["/staff", "/audit"])
      for (const r of ["viewer", "operator"] as const)
        expect((await get(a, path, WHO[r])).res.status, `${r} ${path}`).toBe(403);
  });

  it("a disabled owner gets nothing", async () => {
    const a = withData();
    expect((await get(a, "/staff", WHO.disabled)).res.status).toBe(403);
  });

  it("the menu shows only what the role may open", async () => {
    const a = withData();
    const vw = (await get(a, "/customers", WHO.viewer)).text;
    expect(vw.includes('href="/staff"')).toBe(false);
    expect(vw.includes('href="/audit"')).toBe(false);
    expect(vw.includes('href="/pricing"')).toBe(true);
    const ow = (await get(a, "/customers", WHO.owner)).text;
    expect(ow.includes('href="/staff"')).toBe(true);
    expect(ow.includes('href="/audit"')).toBe(true);
  });
});

describe("Part C3a pages: privacy and escaping", () => {
  it("a viewer sees masked phones; operator and owner see them in full", async () => {
    const a = withData();
    const vw = (await get(a, "/customers", WHO.viewer)).text;
    expect(vw.includes("9876543210")).toBe(false);
    expect(vw.includes("+91")).toBe(true);
    expect((await get(a, "/customers/c1", WHO.viewer)).text.includes("9876543210")).toBe(false);
    expect((await get(a, "/customers", WHO.operator)).text.includes("+919876543210")).toBe(true);
  });

  it("a viewer cannot find a customer by phone digits (that would unmask the number)", async () => {
    const a = withData();
    const vw = (await get(a, "/customers?q=98765", WHO.viewer)).text;
    expect(vw.includes("/customers/c1")).toBe(false);
    const ow = (await get(a, "/customers?q=98765", WHO.owner)).text;
    expect(ow.includes("/customers/c1")).toBe(true);
    expect(ow.includes("/customers/c2")).toBe(false);
  });

  it("search treats % and _ as plain letters", async () => {
    const a = withData();
    const t = (await get(a, "/customers?q=%25", WHO.owner)).text;
    expect(t.includes("/customers/c1")).toBe(false);
  });

  it("names and audit detail are HTML-escaped", async () => {
    const a = withData();
    const t = (await get(a, "/customers", WHO.owner)).text;
    expect(t.includes("<script>x</script>")).toBe(false);
    expect(t.includes("&lt;script&gt;")).toBe(true);
    const au = (await get(a, "/audit", WHO.owner)).text;
    expect(au.includes("<b>paid</b>")).toBe(false);
  });

  it("an unknown or odd customer id is a plain not-found page", async () => {
    const a = withData();
    expect((await get(a, "/customers/nope", WHO.owner)).res.status).toBe(404);
  });

  it("the audit page can be filtered by action", async () => {
    const a = withData();
    const row = "<td>order.payment</td>";
    expect((await get(a, "/audit?action=order.payment", WHO.owner)).text.includes(row)).toBe(true);
    expect((await get(a, "/audit?action=zzz", WHO.owner)).text.includes(row)).toBe(false);
  });
});

describe("Part C3a actions: who may change what", () => {
  it("viewer is refused every change (403) and nothing is written", async () => {
    const a = withData();
    for (const p of [
      "/pricing/new",
      "/pricing/p1/edit",
      "/pricing/p1/status",
      "/problems/pr1/status",
      "/templates/t1/status",
      "/staff/new",
      "/staff/s-op/role",
      "/staff/s-op/status",
    ])
      expect((await post(a, p, WHO.viewer, { status: "fixed", role: "viewer" })).status, p).toBe(403);
    expect(n(a, "SELECT COUNT(*) n FROM audit_log")).toBe(1);
  });

  it("operator may handle problems but not pricing, templates or staff", async () => {
    const a = withData();
    for (const p of [
      "/pricing/new",
      "/pricing/p1/edit",
      "/pricing/p1/status",
      "/templates/t1/status",
      "/staff/new",
      "/staff/s-vw/role",
      "/staff/s-vw/status",
    ])
      expect((await post(a, p, WHO.operator, { status: "retired", role: "owner" })).status, p).toBe(403);
    const ok = await post(a, "/problems/pr1/status", WHO.operator, { status: "fixed" });
    expect(ok.status).toBe(303);
    expect((ok.headers.get("Location") ?? "").includes("m=saved")).toBe(true);
    expect(n(a, "SELECT COUNT(*) n FROM problems WHERE status='fixed'")).toBe(1);
  });

  it("owner adds a person through the page, and a bad email comes back as an error message", async () => {
    const a = withData();
    const r = await post(a, "/staff/new", WHO.owner, { email: "new@x.com", name: "Neha", role: "viewer" });
    expect(r.status).toBe(303);
    expect((r.headers.get("Location") ?? "").includes("m=saved")).toBe(true);
    expect(n(a, "SELECT COUNT(*) n FROM staff_users WHERE email='new@x.com' AND role='viewer'")).toBe(1);
    const bad = await post(a, "/staff/new", WHO.owner, { email: "nope", name: "X", role: "viewer" });
    expect((bad.headers.get("Location") ?? "").includes("m=err")).toBe(true);
  });

  it("owner cannot disable or demote themselves through the page", async () => {
    const a = withData();
    const r1 = await post(a, "/staff/s-ow/status", WHO.owner, { status: "disabled" });
    expect((r1.headers.get("Location") ?? "").includes("m=err")).toBe(true);
    const r2 = await post(a, "/staff/s-ow/role", WHO.owner, { role: "viewer" });
    expect((r2.headers.get("Location") ?? "").includes("m=err")).toBe(true);
    expect(n(a, "SELECT COUNT(*) n FROM staff_users WHERE id='s-ow' AND role='owner' AND status='active'")).toBe(1);
  });

  it("a disabled person really cannot sign in afterwards", async () => {
    const a = withData();
    await post(a, "/staff/s-vw/status", WHO.owner, { status: "disabled" });
    expect((await get(a, "/customers", WHO.viewer)).res.status).toBe(403);
  });

  it("owner can create and retire a price preset and switch a template off", async () => {
    const a = withData();
    const c = await post(a, "/pricing/new", WHO.owner, { label: "Gold", days: "180", price: "999", sort: "2" });
    expect((c.headers.get("Location") ?? "").includes("m=saved")).toBe(true);
    expect(n(a, "SELECT COUNT(*) n FROM price_presets WHERE label='Gold'")).toBe(1);
    expect((await post(a, "/pricing/p1/status", WHO.owner, { status: "retired" })).status).toBe(303);
    expect(n(a, "SELECT COUNT(*) n FROM price_presets WHERE id='p1' AND status='retired'")).toBe(1);
    await post(a, "/templates/t1/status", WHO.owner, { status: "retired" });
    expect(n(a, "SELECT COUNT(*) n FROM templates WHERE id='t1' AND status='retired'")).toBe(1);
  });

  it("a change without a valid form token is refused", async () => {
    const a = withData();
    const res = await post(a, "/staff/new", WHO.owner, { form_token: "forged", email: "z@x.com", name: "Z", role: "owner" });
    expect(res.status).toBe(403);
    expect(n(a, "SELECT COUNT(*) n FROM staff_users WHERE email='z@x.com'")).toBe(0);
  });
});

describe("Part C3a reports page", () => {
  it("adds up paid orders and paid renewals by month", async () => {
    const a = withData();
    a.core.exec(`INSERT INTO template_versions (id,template_id,version,manifest,content_hash,status,released_at) VALUES ('tv1','t1','1.0.0','{}','h','released','t');
      INSERT INTO orders (id,ref_code,customer_id,source,template_version_id,lang,status,status_changed_at,lifetime_days,price_amount_inr,payment_status,created_by,created_at,updated_at)
        VALUES ('o1','UT-1','c1','phone','tv1','en','live','t',90,500,'paid','s-op','2026-11-05T00:00:00Z','t'),
               ('o2','UT-2','c2','phone','tv1','en','new','t',90,300,'unpaid','s-op','2026-11-06T00:00:00Z','t');`);
    const t = (await get(a, "/reports", WHO.viewer)).text;
    expect(t.includes("2026-11")).toBe(true);
    expect(t.includes("<td>500</td>")).toBe(true);
    expect(t.includes("<td>2</td>")).toBe(true);
  });
});
