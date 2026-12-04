import { describe, expect, it } from "vitest";
import { cashBookDateTime, evaluateAmount, formatCashBookAmount, getCashBookRunningBalances, getCashBookTotals } from "@/modules/cashbook/calculations";
import type { CashBookTransaction } from "@/modules/cashbook/types";

function entry(id: string, type: "cash_in" | "cash_out", amount: number, date: string): CashBookTransaction {
  return { id, type, amount, transaction_date: date, transaction_time: "09:00", customer_id: "customer", customer_name: "Customer", category: "Sales", payment_mode: "Cash", remarks: "", created_at: `${date}T09:00:00Z`, updated_at: `${date}T09:00:00Z` };
}

describe("independent Cash Book calculations", () => {
  it.each([["100 + 200 * 3", 700], ["(100 + 200) * 3", 900], ["1500 / 2 - 50", 700], ["-5 + 20", 15], ["1 / 3", 0.33], ["0", 0]])("evaluates %s", (input, expected) => expect(evaluateAmount(input as string)).toBe(expected));
  it.each(["10 / 0", "-2", "alert(1)", "1;2", "1 +", "(2+3", "1.2.3", "", "2 ** 3", "2".repeat(251)])("rejects unsafe or invalid %s", (input) => expect(evaluateAmount(input)).toBeNull());

  it("sums only explicit Cash Book entries with cent precision", () => {
    expect(getCashBookTotals([entry("a", "cash_in", 0.1, "2026-10-01"), entry("b", "cash_in", 0.2, "2026-10-02"), entry("c", "cash_out", 0.15, "2026-10-03")])).toEqual({ cashIn: 0.3, cashOut: 0.15, balance: 0.15, count: 3 });
    expect(getCashBookTotals([])).toEqual({ cashIn: 0, cashOut: 0, balance: 0, count: 0 });
  });

  it("preserves filtered running balances and sorts without mutating input", () => {
    const entries = [entry("c", "cash_out", 40, "2026-10-03"), entry("a", "cash_in", 100, "2026-10-01"), entry("b", "cash_in", 20, "2026-10-02")];
    expect(getCashBookRunningBalances(entries).map((item) => [item.id, item.runningBalance])).toEqual([["c", 80], ["b", 120], ["a", 100]]);
    expect(getCashBookRunningBalances(entries.filter((item) => item.type === "cash_in")).map((item) => item.runningBalance)).toEqual([120, 100]);
    expect(entries[0].id).toBe("c");
  });

  it("uses Pakistan date defaults even across a UTC midnight boundary", () => {
    expect(cashBookDateTime(new Date("2026-10-13T21:15:00Z"))).toEqual({ date: "2026-10-14", time: "02:15" });
    expect(formatCashBookAmount(100.25)).toBe("Rs. 100.25");
  });
});
