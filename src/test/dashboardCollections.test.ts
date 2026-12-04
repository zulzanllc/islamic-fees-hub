import { describe, expect, it } from "vitest";
import { getDashboardCollections } from "@/lib/dashboardCollections";
import type { Payment } from "@/types";

const payment = (feeMonth: string, amountPaid: number, pendingFeePaid = 0, feeType: Payment["feeType"] = "tuition"): Payment => ({
  id: crypto.randomUUID(), studentId: "s1", feeType, amountPaid, pendingFeePaid, date: "2026-10-10",
  feeMonth, receiptNumber: "RCP", notes: "", collectedBy: null, paymentMode: "cash", proofImageUrl: "", receiptPrinted: false,
});
describe("Dashboard collections breakdown", () => {
  it("separates pending components while preserving combined receipt totals", () => {
    const result = getDashboardCollections([payment("2026-10", 488495, 5000), payment("2026-09", 267500)], ["2026-10"]);
    expect(result).toEqual({ selected: 488495, previous: 267500, advance: 0, unassigned: 0, pending: 5000, registration: 0, total: 760995 });
  });
  it("keeps advances, missing/invalid months, registration and standalone pending distinct", () => {
    const result = getDashboardCollections([
      payment("2026-11", 500), payment("", 100, 200), payment("2026-99", 50),
      payment("2026-10", 150, 20, "registration"), payment("", 0, 300),
    ], ["2026-10"]);
    expect(result).toEqual({ selected: 0, previous: 0, advance: 500, unassigned: 150, pending: 520, registration: 150, total: 1320 });
  });
  it("supports multi-month/year ranges and keeps other years separate", () => {
    const result = getDashboardCollections([payment("2025-12", 100), payment("2026-01", 200), payment("2026-02", 300), payment("2025-01", 50), payment("2027-01", 400)], ["2025-12", "2026-01"]);
    expect(result.selected).toBe(300); expect(result.previous).toBe(50); expect(result.advance).toBe(700);
    expect(result.total).toBe(1050);
  });
  it("does not mutate records and uses cent-accurate totals", () => {
    const entries = [payment("2026-10", 0.1), payment("2026-10", 0.2, 0.05)];
    const original = JSON.stringify(entries);
    expect(getDashboardCollections(entries, ["2026-10"])).toMatchObject({ selected: 0.3, pending: 0.05, total: 0.35 });
    expect(JSON.stringify(entries)).toBe(original);
    expect(getDashboardCollections([], ["2026-10"]).total).toBe(0);
  });
});
