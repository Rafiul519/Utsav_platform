import { describe, expect, it } from "vitest";
import { ALL_ACTIONS, can, minRoleFor, ROLES } from "@utsav/shared";

describe("permission matrix (Design 7.4, 7.5)", () => {
  it("signed-out and unknown users can do nothing", () => {
    for (const a of ALL_ACTIONS) {
      expect(can(null, a)).toBe(false);
      expect(can(undefined, a)).toBe(false);
    }
  });

  it("a higher role can do everything a lower role can", () => {
    for (const a of ALL_ACTIONS) {
      if (can("viewer", a)) expect(can("operator", a) && can("owner", a)).toBe(true);
      if (can("operator", a)) expect(can("owner", a)).toBe(true);
    }
  });

  it("Owner-only actions", () => {
    for (const a of [
      "publish.unpaid",
      "site.reactivate",
      "site.googleVisibility",
      "erasure.run",
      "staff.manage",
      "audit.view",
      "pricing.edit",
      "offer.edit",
      "templates.activate",
    ] as const) {
      expect(minRoleFor(a)).toBe("owner");
      expect(can("operator", a)).toBe(false);
    }
  });

  it("operators can renew (DB-07) but cannot reactivate or publish unpaid", () => {
    expect(can("operator", "site.renew")).toBe(true);
    expect(can("operator", "site.reactivate")).toBe(false);
    expect(can("operator", "publish.unpaid")).toBe(false);
  });

  it("viewers are read-only", () => {
    const writes = ALL_ACTIONS.filter((a) => can("viewer", a));
    for (const a of writes) expect(/view$/.test(a)).toBe(true);
    expect(ROLES.length).toBe(3);
  });
});
