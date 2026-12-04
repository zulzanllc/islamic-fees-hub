import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createCashBookPdf } from "@/modules/cashbook/exportPdf";
import type { CashBookTransaction } from "@/modules/cashbook/types";

const font = readFileSync("src/modules/cashbook/Amiri-Regular.ttf").toString("base64");
const entry: CashBookTransaction = { id: "1", type: "cash_in", amount: 100.25,
  transaction_date: "2026-10-01", transaction_time: "09:30:00", customer_id: null,
  customer_name: "Test customer", category: "Sales", payment_mode: "Cash", remarks: "Test note",
  created_at: "2026-10-01T09:30:00Z", updated_at: "2026-10-01T09:30:00Z" };
const settings = { business_name: "Darul Quran", currency: "PKR" };

describe("Cash Book PDF document", () => {
  it("includes customer details and excludes same-name customers and unassigned transactions", () => {
    const customer = { id: "c1", name: "Test customer", phone: "03001234567", email: "customer@example.com",
      address: "Customer street", notes: "Customer account note", created_at: "", updated_at: "" };
    const entries = [{ ...entry, customer_id: "c1" }, { ...entry, id: "2", customer_id: "c1", type: "cash_out" as const, amount: 40.1 },
      { ...entry, id: "3", customer_id: "c2", amount: 9999, remarks: "Other customer private transaction" },
      { ...entry, id: "4", remarks: "Unassigned private transaction" }];
    const original = JSON.stringify(entries);
    const pdf = createCashBookPdf({ settings, period: "October 2026", entries, customer }, font).output();
    for (const text of ["Customer Statement", customer.phone, customer.email, customer.address, customer.notes, "2 entries", "Rs. 60.15"]) expect(pdf).toContain(text);
    expect(pdf).not.toContain("Other customer private transaction");
    expect(pdf).not.toContain("Unassigned private transaction");
    expect(JSON.stringify(entries)).toBe(original);
  });
  it("includes the business, selected period, entries and cent-accurate totals", () => {
    const doc = createCashBookPdf({ settings, period: "October 2026", entries: [entry, { ...entry, id: "2", type: "cash_out", amount: 40.1 }] }, font);
    const pdf = doc.output();
    for (const text of ["Darul Quran", "October 2026", "2 entries", "Rs. 100.25", "Rs. 40.1", "Rs. 60.15", "Test customer", "Test note", "Page 1 of 1"]) expect(pdf).toContain(text);
    expect(pdf.startsWith("%PDF-")).toBe(true);
  });
  it("paginates all entries with repeated headers and page numbers", () => {
    const entries = Array.from({ length: 100 }, (_, index) => ({ ...entry, id: String(index), remarks: `Unique entry ${index}` }));
    const doc = createCashBookPdf({ settings, period: "All Dates", entries }, font);
    const pdf = doc.output();
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    for (let page = 1; page <= doc.getNumberOfPages(); page++) expect(pdf).toContain(`Page ${page} of ${doc.getNumberOfPages()}`);
    expect(pdf).toContain("Unique entry 99");
    expect(pdf.match(/\(Remarks\)/g)?.length).toBe(doc.getNumberOfPages());
  });
  it("embeds the Urdu-capable font without mutating input data", () => {
    const entries = [{ ...entry, customer_name: "محمد احمد", remarks: "فیس وصول ہوئی" }];
    const original = JSON.stringify(entries);
    const doc = createCashBookPdf({ settings, period: "All Dates", entries }, font);
    expect(doc.output()).toContain("Amiri");
    expect(JSON.stringify(entries)).toBe(original);
  });
});
