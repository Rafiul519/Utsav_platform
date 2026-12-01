import { ALL_ACTIONS, can, minRoleFor } from "@utsav/shared";
import { describe, expect, it } from "vitest";
import { ROUTES } from "../../apps/admin/src/routes/table";

describe("admin route table (deny by default)", () => {
  it("every route names a known action", () => {
    for (const r of ROUTES)
      expect(ALL_ACTIONS.includes(r.action), `${r.method} ${r.pattern} -> ${r.action}`).toBe(true);
  });
  it("no POST route is open to a viewer", () => {
    for (const r of ROUTES.filter((x) => x.method === "POST"))
      expect(can("viewer", r.action), `${r.pattern}`).toBe(false);
  });
  it("no two routes share the same method and pattern", () => {
    const seen = new Set<string>();
    for (const r of ROUTES) {
      const k = `${r.method} ${r.pattern.source}`;
      expect(seen.has(k), k).toBe(false);
      seen.add(k);
    }
  });
  it("photo, preview and approval routes need operator at least", () => {
    for (const a of ["media.write", "preview.create", "approval.record"] as const)
      expect(minRoleFor(a)).toBe("operator");
  });
  it("only the photo upload route is multipart", () => {
    const up = ROUTES.filter((r) => r.upload);
    expect(up.length).toBe(1);
    expect(up[0]?.pattern.source.endsWith("/media$")).toBe(true);
  });
  it("site actions use the documented minimum roles", () => {
    const need = (m: string, a: string) =>
      ROUTES.find((r) => r.method === "POST" && r.pattern.source.includes(`/${m}$`))?.action === a;
    expect(need("publish", "publish")).toBe(true);
    expect(need("reactivate", "site.reactivate")).toBe(true);
    expect(need("google-visibility", "site.googleVisibility")).toBe(true);
    expect(minRoleFor("site.reactivate")).toBe("owner");
    expect(minRoleFor("site.googleVisibility")).toBe("owner");
    expect(minRoleFor("site.withdraw")).toBe("operator");
    expect(minRoleFor("publish")).toBe("operator");
    expect(minRoleFor("erasure.run")).toBe("owner");
    expect(minRoleFor("health.view")).toBe("viewer");
    expect(need("erase", "erasure.run")).toBe(true);
  });
  it("C3a screens use the documented minimum roles", () => {
    const find = (m: string, path: string) =>
      ROUTES.find((r) => r.method === m && r.pattern.source.replace(/\\/g, "") === path);
    expect(find("GET", "^/staff$")?.action).toBe("staff.manage");
    expect(find("GET", "^/audit$")?.action).toBe("audit.view");
    expect(find("GET", "^/customers$")?.action).toBe("customers.view");
    expect(minRoleFor("staff.manage")).toBe("owner");
    expect(minRoleFor("audit.view")).toBe("owner");
    expect(minRoleFor("pricing.edit")).toBe("owner");
    expect(minRoleFor("templates.activate")).toBe("owner");
    expect(minRoleFor("problems.act")).toBe("operator");
    expect(minRoleFor("customers.view")).toBe("viewer");
  });
  it("every POST of the staff and pricing screens needs an owner", () => {
    // Sync only ADDS templates as "retired" (the owner still has to turn them on), so an operator may run it.
    for (const r of ROUTES.filter(
      (x) =>
        x.method === "POST" &&
        x.action !== "templates.sync" &&
        /\/(staff|pricing|templates)\b/.test(x.pattern.source.replace(/\\/g, "")),
    ))
      expect(minRoleFor(r.action), r.pattern.source).toBe("owner");
    expect(minRoleFor("templates.sync")).toBe("operator");
  });
});
