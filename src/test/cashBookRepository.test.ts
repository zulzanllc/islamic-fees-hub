import { beforeEach, describe, expect, it, vi } from "vitest";
import { addCashBookOption, deleteCashBookRecord, loadCashBook, saveCashBookCustomer, saveCashBookSettings, saveCashBookTransaction } from "@/modules/cashbook/repository";

const mock = vi.hoisted(() => ({ calls: [] as { table: string; action: string; data?: unknown; id?: unknown }[], rows: {} as Record<string, Record<string, unknown>[]>, error: null as { code: string; message: string } | null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    const call = { table, action: "select", data: undefined as unknown, id: undefined as unknown };
    mock.calls.push(call);
    const query = {
      select: () => query, order: () => query,
      insert: (data: unknown) => { call.action = "insert"; call.data = data; return query; },
      update: (data: unknown) => { call.action = "update"; call.data = data; return query; },
      delete: () => { call.action = "delete"; return query; },
      eq: (_key: string, value: unknown) => { call.id = value; return query; },
      range: async (from: number) => ({ data: (mock.rows[table] ?? []).slice(from, from + 2), count: (mock.rows[table] ?? []).length, error: mock.error }),
      single: async () => ({ data: call.action === "select" ? mock.rows[table]?.[0] : { id: "saved" }, error: mock.error }),
    };
    return query;
  },
} }));

beforeEach(() => {
  mock.calls = []; mock.error = null;
  mock.rows = { cashbook_customers: Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, name: `Customer ${i}` })), cashbook_transactions: [{ id: "t1", amount: "125.50" }], cashbook_categories: [], cashbook_payment_modes: [], cashbook_settings: [{ id: 1, business_name: "Darul Quran", currency: "PKR" }] };
});

describe("Cash Book table isolation", () => {
  it("loads all pages, converts numeric amounts, and never queries portal finance tables", async () => {
    const result = await loadCashBook();
    expect(result.customers).toHaveLength(5);
    expect(result.transactions[0].amount).toBe(125.5);
    expect(new Set(mock.calls.map((call) => call.table))).toEqual(new Set(["cashbook_customers", "cashbook_transactions", "cashbook_categories", "cashbook_payment_modes", "cashbook_settings"]));
    expect(mock.calls.filter((call) => call.table === "cashbook_customers")).toHaveLength(3);
  });

  it("writes only dedicated tables and scopes edits/deletes to their record ID", async () => {
    await saveCashBookCustomer({ name: " Customer ", phone: "", email: "", address: "", notes: "" }, "c1");
    await saveCashBookTransaction({ type: "cash_in", amount: 25, transaction_date: "2026-10-14", transaction_time: "09:00", customer_id: "c1", customer_name: "Customer", category: "Sales", payment_mode: "Cash", remarks: "" });
    await addCashBookOption("cashbook_categories", "Donation");
    await addCashBookOption("cashbook_payment_modes", "Cheque");
    await saveCashBookSettings({ business_name: "Darul Quran", currency: "pkr" });
    await deleteCashBookRecord("cashbook_transactions", "t1");
    expect(mock.calls.every((call) => call.table.startsWith("cashbook_"))).toBe(true);
    expect(mock.calls[0]).toMatchObject({ table: "cashbook_customers", action: "update", id: "c1", data: { name: "Customer" } });
    expect(mock.calls[mock.calls.length - 1]).toMatchObject({ table: "cashbook_transactions", action: "delete", id: "t1" });
  });

  it("does not query for an invalid customer or settings write", async () => {
    await expect(saveCashBookCustomer({ name: " ", phone: "", email: "", address: "", notes: "" })).rejects.toThrow();
    await expect(saveCashBookSettings({ business_name: "Darul Quran", currency: "BAD CODE" })).rejects.toThrow();
    expect(mock.calls).toHaveLength(0);
  });

  it.each(["cash_in", "cash_out"] as const)("persists %s with a null optional customer", async (type) => {
    await saveCashBookTransaction({ type, amount: 25, transaction_date: "2026-10-15", transaction_time: "09:00", customer_id: null, customer_name: "", category: "Sales", payment_mode: "Cash", remarks: "" });
    expect(mock.calls[0]).toMatchObject({ table: "cashbook_transactions", action: "insert", data: { customer_id: null, customer_name: "No customer", amount: 25, type } });
  });

  it("reports missing schema and duplicate names without a local-write fallback", async () => {
    mock.error = { code: "PGRST205", message: "missing table" };
    await expect(loadCashBook()).rejects.toThrow("database setup is required");
    mock.error = { code: "23505", message: "duplicate" };
    await expect(addCashBookOption("cashbook_categories", "Sales")).rejects.toThrow("already exists");
  });
});
