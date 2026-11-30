import { checkTransition, needsNote, nextStatuses, ORDER_STATUSES } from "@utsav/shared";
import { describe, expect, it } from "vitest";

describe("order state machine (Design 8.1)", () => {
  it("allows the happy path for an operator", () => {
    expect(checkTransition(null, "new", "operator").ok).toBe(true);
    expect(checkTransition("new", "collecting", "operator").ok).toBe(true);
    expect(checkTransition("collecting", "building", "operator").ok).toBe(true);
    expect(checkTransition("building", "in_preview", "operator").ok).toBe(true);
    expect(checkTransition("in_preview", "approved", "operator").ok).toBe(true);
    expect(checkTransition("approved", "live", "operator").ok).toBe(true);
  });

  it("refuses every move that is not listed", () => {
    expect(checkTransition("new", "live", "owner")).toEqual({
      ok: false,
      reason: "not_allowed_move",
    });
    expect(checkTransition("live", "new", "owner").ok).toBe(false);
    expect(checkTransition("erased", "live", "owner").ok).toBe(false);
    expect(checkTransition("live", "cancelled", "owner").ok).toBe(false);
  });

  it("nothing leaves 'erased'", () => {
    expect(nextStatuses("erased")).toEqual([]);
  });

  it("reactivating a withdrawn site is Owner only", () => {
    expect(checkTransition("withdrawn", "live", "operator")).toEqual({
      ok: false,
      reason: "role_not_allowed",
    });
    expect(checkTransition("withdrawn", "live", "owner").ok).toBe(true);
  });

  it("only the system moves live -> expired", () => {
    expect(checkTransition("live", "expired", "owner").ok).toBe(false);
    expect(checkTransition("live", "expired", "system").ok).toBe(true);
  });

  it("viewers can do nothing", () => {
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        expect(checkTransition(from, to, "viewer").ok).toBe(false);
      }
    }
  });

  it("erasing is Owner or system, never an operator", () => {
    expect(checkTransition("expired", "erased", "operator").ok).toBe(false);
    expect(checkTransition("expired", "erased", "owner").ok).toBe(true);
    expect(checkTransition("cancelled", "erased", "system").ok).toBe(true);
  });

  it("notes are needed where the design says so", () => {
    expect(needsNote("building", "cancelled")).toBe(true);
    expect(needsNote("live", "withdrawn")).toBe(true);
    expect(needsNote("withdrawn", "live")).toBe(true);
    expect(needsNote("new", "collecting")).toBe(false);
  });
});
