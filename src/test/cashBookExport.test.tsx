import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CashBookExportDialog } from "@/modules/cashbook/CashBookExportDialog";
import type { CashBookTransaction } from "@/modules/cashbook/types";

const mocks = vi.hoisted(() => ({ download: vi.fn(), pdf: vi.fn(), close: vi.fn() }));
vi.mock("@/lib/exportCsv", () => ({ downloadCSV: mocks.download }));
vi.mock("@/modules/cashbook/exportPdf", () => ({ downloadCashBookPdf: mocks.pdf }));
const settings = { business_name: "Darul Quran", currency: "PKR" };
const base: CashBookTransaction = {
  id: "income", type: "cash_in", amount: 100, transaction_date: "2026-10-01", transaction_time: "09:30:00",
  customer_id: null, customer_name: "No customer", category: "Sales", payment_mode: "Cash", remarks: "October income",
  created_at: "2026-10-01T09:30:00Z", updated_at: "2026-10-01T09:30:00Z",
};
const transactions: CashBookTransaction[] = [base,
  { ...base, id: "expense", type: "cash_out", amount: 40, transaction_date: "2026-10-02", remarks: "October expense" },
  { ...base, id: "september", transaction_date: "2026-09-30", remarks: "September income" },
  { ...base, id: "last-year", transaction_date: "2025-10-01", remarks: "Last year income" },
];
const open = (initialMonth = "", entries = transactions) => render(<CashBookExportDialog transactions={entries} initialMonth={initialMonth} settings={settings} onClose={mocks.close} />);
const choose = (name: string) => {
  const tab = screen.getByRole("tab", { name, exact: true });
  fireEvent.mouseDown(tab, { button: 0, ctrlKey: false }); fireEvent.click(tab);
};
const download = () => fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
const choosePaymentMode = (name: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Payment Mode" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name }));
};
const mixedModes = (): CashBookTransaction[] => [...transactions,
  { ...base, id: "online", amount: 500, payment_mode: "Online", remarks: "Online payment" },
  { ...base, id: "bank", amount: 70, payment_mode: "Bank Transfer", remarks: "Bank payment" },
  { ...base, id: "card", amount: 50, payment_mode: "Card", remarks: "Card payment" },
];
beforeEach(() => { vi.clearAllMocks(); mocks.pdf.mockResolvedValue(undefined); HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterEach(cleanup);

describe("Cash Book period downloads", () => {
  it("defaults to all payment modes and preserves the existing all-date export filename", () => {
    open("", mixedModes());
    expect(screen.getByRole("combobox", { name: "Payment Mode" })).toHaveTextContent("All Payment Modes");
    download();
    expect(mocks.download.mock.calls[0][0]).toBe("cashbook-all-dates.csv");
    expect(mocks.download.mock.calls[0][2]).toHaveLength(7);
  });
  it.each(["all", "month", "date", "range"])("combines Cash with the %s period for CSV downloads", period => {
    open("2026-10", mixedModes());
    choosePaymentMode("Cash");
    if (period === "all") choose("All Dates");
    if (period === "date") { choose("Date"); fireEvent.change(screen.getByLabelText("Export Date"), { target: { value: "2026-10-02" } }); }
    if (period === "range") {
      choose("Date Range");
      fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-09-30" } });
      fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-01" } });
    }
    download();
    const [filename,,rows] = mocks.download.mock.calls[0];
    expect(filename).toMatch(/-cash\.csv$/);
    expect(rows).toHaveLength(period === "all" ? 4 : period === "date" ? 1 : 2);
    expect(rows.every((row: string[]) => row[6] === "Cash")).toBe(true);
  });
  it.each([["Online", "online"], ["Bank Transfer", "bank-transfer"], ["Card", "card"]])("exports %s independently, including custom modes", (mode, suffix) => {
    open("2026-10", mixedModes()); choosePaymentMode(mode); download();
    expect(mocks.download.mock.calls[0][0]).toBe(`cashbook-2026-10-${suffix}.csv`);
    expect(mocks.download.mock.calls[0][2]).toHaveLength(1);
    expect(mocks.download.mock.calls[0][2][0][6]).toBe(mode);
  });
  it("matches modes without case/outer-space sensitivity and does not match similarly named modes", () => {
    open("", [...mixedModes(), { ...base, id: "legacy-cash", payment_mode: " cAsH " }, { ...base, id: "cashback", payment_mode: "Cashback" }]);
    choosePaymentMode("Cash"); download();
    const rows = mocks.download.mock.calls[0][2] as string[][];
    expect(rows).toHaveLength(5);
    expect(rows.every(row => row[6].trim().toLowerCase() === "cash")).toBe(true);
  });
  it("combines mode, customer and date range in PDFs before calculating balances", async () => {
    const customer = { id: "c1", name: "Customer", phone: "", email: "", address: "", notes: "", created_at: "", updated_at: "" };
    const entries: CashBookTransaction[] = [
      { ...base, customer_id: "c1" },
      { ...base, id: "cash-out", customer_id: "c1", type: "cash_out", amount: 40, transaction_date: "2026-10-02" },
      { ...base, id: "online", customer_id: "c1", payment_mode: "Online", amount: 5000 },
      { ...base, id: "other-customer", customer_id: "c2", amount: 900 },
      { ...base, id: "before-range", customer_id: "c1", transaction_date: "2026-09-30" },
    ];
    const original = JSON.stringify(entries);
    render(<CashBookExportDialog transactions={entries} initialMonth="" initialCustomerId="c1" customers={[customer]} settings={settings} onClose={mocks.close} />);
    choosePaymentMode("Cash"); choose("Date Range");
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-02" } });
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledOnce());
    const [filename, options] = mocks.pdf.mock.calls[0];
    expect(filename).toBe("cashbook-customer-c1-2026-10-01-to-2026-10-02-cash.pdf");
    expect(options.period).toBe("01-Oct-2026 to 02-Oct-2026 | Payment Mode: Cash");
    expect(options.customer).toEqual(customer);
    expect(options.entries.map((entry: { id: string; runningBalance: number }) => [entry.id, entry.runningBalance])).toEqual([["cash-out", 60], ["income", 100]]);
    expect(JSON.stringify(entries)).toBe(original);
  });
  it("blocks both downloads for an empty mode and restores all-mode results", () => {
    open(); choosePaymentMode("Online");
    expect(screen.getByRole("status")).toHaveTextContent("No entries");
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();
    choosePaymentMode("All Payment Modes");
    expect(screen.getByRole("status")).toHaveTextContent("4 entries");
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeEnabled();
    expect(mocks.download).not.toHaveBeenCalled(); expect(mocks.pdf).not.toHaveBeenCalled();
  });
  it("exports only the selected customer for the chosen period with customer details", async () => {
    const customer = { id: "c1", name: "Shared Name", phone: "03001234567", email: "customer@example.com", address: "Town", notes: "Account note", created_at: "", updated_at: "" };
    render(<CashBookExportDialog settings={settings} initialMonth="2026-10" initialCustomerId="c1" customers={[customer]}
      transactions={transactions.map((entry, index) => ({ ...entry, customer_id: index === 1 ? "other" : "c1", customer_name: "Shared Name" }))} onClose={mocks.close} />);
    expect(screen.getByRole("status")).toHaveTextContent("1 entries");
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledOnce());
    expect(mocks.pdf).toHaveBeenCalledWith("cashbook-customer-c1-2026-10.pdf", expect.objectContaining({ customer, period: "October 2026" }));
    expect(mocks.pdf.mock.calls[0][1].entries.map((entry: CashBookTransaction) => entry.id)).toEqual(["income"]);
  });
  it("combines customer selection with a date range and blocks an empty customer result", async () => {
    const customer = { id: "c1", name: "Customer", phone: "", email: "", address: "", notes: "", created_at: "", updated_at: "" };
    render(<CashBookExportDialog settings={settings} initialMonth="" customers={[customer]}
      transactions={transactions.map((entry, index) => ({ ...entry, customer_id: index === 1 ? "other" : "c1" }))} onClose={mocks.close} />);
    fireEvent.keyDown(screen.getByLabelText("Customer"), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: /^Customer$/ }));
    choose("Date Range");
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-01" } });
    expect(screen.getByRole("status")).toHaveTextContent("1 entries");
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-02" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-02" } });
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("No entries");
  });
  it("defaults to the selected page month and excludes the same month in other years", () => {
    open("2026-10");
    expect(screen.getByLabelText("Export Month")).toHaveTextContent("October 2026");
    expect(screen.getByRole("status")).toHaveTextContent("2 entries"); download();
    expect(mocks.download).toHaveBeenCalledWith("cashbook-2026-10.csv", expect.any(Array), expect.arrayContaining([
      ["2026-10-02", "09:30", "Cash Out", "40", "No customer", "Sales", "Cash", "October expense"],
      ["2026-10-01", "09:30", "Cash In", "100", "No customer", "Sales", "Cash", "October income"],
    ]));
    expect(mocks.download.mock.calls[0][2]).toHaveLength(2);
    expect(mocks.close).toHaveBeenCalledOnce();
  });
  it("lets users choose a different month using the portal's month format", () => {
    open(); choose("Month");
    fireEvent.keyDown(screen.getByLabelText("Export Month"), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "September 2026" })); download();
    expect(mocks.download.mock.calls[0][0]).toBe("cashbook-2026-09.csv");
    expect(mocks.download.mock.calls[0][2]).toEqual([expect.arrayContaining(["September income"])]);
  });
  it("downloads a single transaction date, independently of creation timestamps", () => {
    open(); choose("Date");
    fireEvent.change(screen.getByLabelText("Export Date"), { target: { value: "2026-10-02" } }); download();
    expect(mocks.download.mock.calls[0][0]).toBe("cashbook-2026-10-02.csv");
    expect(mocks.download.mock.calls[0][2]).toEqual([expect.arrayContaining(["October expense"])]);
  });
  it("includes both endpoints of a date range across month boundaries", () => {
    open(); choose("Date Range");
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-09-30" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-01" } }); download();
    expect(mocks.download.mock.calls[0][0]).toBe("cashbook-2026-09-30-to-2026-10-01.csv");
    expect(mocks.download.mock.calls[0][2]).toHaveLength(2);
    expect(mocks.download.mock.calls[0][2]).toEqual(expect.arrayContaining([expect.arrayContaining(["September income"]), expect.arrayContaining(["October income"])]));
  });
  it("supports a date range whose start and end are the same day", () => {
    open(); choose("Date Range");
    for (const label of ["From Date", "To Date"]) fireEvent.change(screen.getByLabelText(label), { target: { value: "2026-10-01" } });
    download(); expect(mocks.download.mock.calls[0][2]).toEqual([expect.arrayContaining(["October income"])]);
  });
  it("blocks reversed ranges rather than exporting misleading results", () => {
    open(); choose("Date Range");
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-03" } });
    expect(screen.getByRole("alert")).toHaveTextContent("From date must be on or before To date");
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled(); download();
    expect(mocks.download).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();
  });
  it.each(["date", "range"])("blocks incomplete %s selection", mode => {
    open(); choose(mode === "date" ? "Date" : "Date Range");
    fireEvent.change(screen.getByLabelText(mode === "date" ? "Export Date" : "From Date"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
  });
  it("does not download an empty period", () => {
    open(); choose("Date");
    fireEvent.change(screen.getByLabelText("Export Date"), { target: { value: "2026-12-01" } });
    expect(screen.getByRole("status")).toHaveTextContent("No entries for the selected period");
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeDisabled();
  });
  it("downloads all dates without limiting results to a displayed page", () => {
    const entries = Array.from({ length: 25 }, (_, index) => ({ ...base, id: `entry-${index}` }));
    open("2026-09", entries); choose("All Dates"); download();
    expect(mocks.download.mock.calls[0][0]).toBe("cashbook-all-dates.csv");
    expect(mocks.download.mock.calls[0][2]).toHaveLength(25);
  });
  it("cancels without downloading or changing transaction data", () => {
    const original = JSON.stringify(transactions); open(); choose("Date");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.close).toHaveBeenCalledOnce(); expect(mocks.download).not.toHaveBeenCalled();
    expect(JSON.stringify(transactions)).toBe(original);
  });
  it.each(["month", "date", "range", "all"])("downloads PDF for the selected %s period", async mode => {
    open("2026-10");
    if (mode === "date") {
      choose("Date"); fireEvent.change(screen.getByLabelText("Export Date"), { target: { value: "2026-10-02" } });
    } else if (mode === "range") {
      choose("Date Range");
      fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-09-30" } });
      fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-01" } });
    } else if (mode === "all") choose("All Dates");
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(mocks.close).toHaveBeenCalledOnce());
    const [filename, options] = mocks.pdf.mock.calls[0];
    const expected = mode === "month" ? ["expense", "income"] : mode === "date" ? ["expense"] : mode === "range" ? ["income", "september"] : ["expense", "income", "september", "last-year"];
    expect(options.entries.map((entry: CashBookTransaction) => entry.id)).toEqual(expected);
    expect(options.settings).toEqual(settings);
    expect(filename).toBe(`cashbook-${mode === "month" ? "2026-10" : mode === "date" ? "2026-10-02" : mode === "range" ? "2026-09-30-to-2026-10-01" : "all-dates"}.pdf`);
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("keeps the dialog open after failure and allows PDF retry", async () => {
    mocks.pdf.mockRejectedValueOnce(new Error("Font unavailable")); open();
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("PDF download failed");
    expect(mocks.close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(mocks.close).toHaveBeenCalledOnce());
    expect(mocks.pdf).toHaveBeenCalledTimes(2);
  });
  it("blocks duplicate exports while the PDF is being prepared", async () => {
    let finish!: () => void;
    mocks.pdf.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; })); open();
    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Preparing PDF..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    finish(); await waitFor(() => expect(mocks.close).toHaveBeenCalledOnce());
  });
});
