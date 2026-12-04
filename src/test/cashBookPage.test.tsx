import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import CashBookPage from "@/modules/cashbook/CashBookPage";
import type { CashBookData } from "@/modules/cashbook/types";
import { formatFeeMonth } from "@/lib/formatMonth";

const mocks = vi.hoisted(() => ({ data: undefined as CashBookData | undefined, allowed: true, error: null as Error | null,
  saveEntry: vi.fn(), saveCustomer: vi.fn(), remove: vi.fn(), option: vi.fn(), settings: vi.fn(), refetch: vi.fn(), export: vi.fn(), pdf: vi.fn(),
}));
vi.mock("@/modules/cashbook/useCashBook", () => ({ useCashBook: () => ({ allowed: mocks.allowed, data: mocks.data, isPending: false,
  isError: Boolean(mocks.error), error: mocks.error, saving: false, isFetching: false, refetch: mocks.refetch,
  run: async (operation: () => Promise<void>) => operation(),
}) }));
vi.mock("@/modules/cashbook/repository", () => ({ saveCashBookTransaction: mocks.saveEntry, saveCashBookCustomer: mocks.saveCustomer,
  deleteCashBookRecord: mocks.remove, addCashBookOption: mocks.option, saveCashBookSettings: mocks.settings,
}));
vi.mock("@/lib/exportCsv", () => ({ downloadCSV: mocks.export }));
vi.mock("@/modules/cashbook/exportPdf", () => ({ downloadCashBookPdf: mocks.pdf }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.clearAllMocks(); mocks.allowed = true; mocks.error = null;
  mocks.pdf.mockResolvedValue(undefined);
  mocks.saveEntry.mockResolvedValue(undefined); mocks.saveCustomer.mockResolvedValue(undefined); mocks.remove.mockResolvedValue(undefined);
  mocks.data = {
    customers: [{ id: "c1", name: "Cash Book Customer", phone: "03000000000", email: "contact@example.com", address: "Town", notes: "Private account", created_at: "2026-10-01T09:00:00Z", updated_at: "2026-10-01T09:00:00Z" }],
    transactions: [
      { id: "t1", type: "cash_in", amount: 100, transaction_date: "2026-10-01", transaction_time: "09:00", customer_id: "c1", customer_name: "Cash Book Customer", category: "Sales", payment_mode: "Cash", remarks: "Only Cash Book income", created_at: "2026-10-01T09:00:00Z", updated_at: "2026-10-01T09:00:00Z" },
      { id: "t2", type: "cash_out", amount: 40, transaction_date: "2026-10-02", transaction_time: "09:00", customer_id: "c1", customer_name: "Cash Book Customer", category: "Sales", payment_mode: "Cash", remarks: "Only Cash Book expense", created_at: "2026-10-02T09:00:00Z", updated_at: "2026-10-02T09:00:00Z" },
    ],
    categories: [{ id: "cat1", name: "Sales", created_at: "2026-10-01T09:00:00Z" }],
    paymentModes: [{ id: "mode1", name: "Cash", created_at: "2026-10-01T09:00:00Z" }],
    settings: { id: 1, business_name: "Darul Quran", currency: "PKR", updated_at: "2026-10-01T09:00:00Z" },
  };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const open = () => render(<TooltipProvider><CashBookPage /></TooltipProvider>);
const chooseTab = (name: string) => { const tab = screen.getByRole("tab", { name }); fireEvent.mouseDown(tab, { button: 0, ctrlKey: false }); fireEvent.click(tab); };
const selectMonth = (month: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Month" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: month ? formatFeeMonth(month) : "All Months" }));
};
function addOtherMonths() {
  const entry = mocks.data!.transactions[0];
  mocks.data!.transactions.push(
    { ...entry, id: "old-month", transaction_date: "2026-09-30", amount: 900, remarks: "Previous month income" },
    { ...entry, id: "old-year", transaction_date: "2025-10-01", amount: 300, remarks: "Previous year income" },
  );
}

describe("Cash Book portal UI", () => {
  it("shows 25, 50 or 100 entries per page and resets to the first page when the size changes", () => {
    const entry = mocks.data!.transactions[0];
    mocks.data!.transactions = Array.from({ length: 120 }, (_, index) => ({ ...entry, id: `size-${index}`, amount: 10, remarks: `Page size record ${index}` }));
    open();
    const visibleRows = () => within(screen.getByRole("table")).getAllByRole("row").length - 1;
    const chooseSize = (size: string) => {
      fireEvent.keyDown(screen.getByRole("combobox", { name: "Entries per page" }), { key: "Enter" });
      fireEvent.click(screen.getByRole("option", { name: size }));
    };
    expect(screen.getByRole("combobox", { name: "Entries per page" })).toHaveTextContent("25");
    expect(visibleRows()).toBe(25);
    fireEvent.click(screen.getByRole("button", { name: "Next entries page" }));
    expect(screen.getByText("Page 2 of 5")).toBeInTheDocument();
    chooseSize("50");
    expect(visibleRows()).toBe(50); expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next entries page" }));
    chooseSize("100");
    expect(visibleRows()).toBe(100); expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next entries page" }));
    expect(visibleRows()).toBe(20); expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next entries page" })).toBeDisabled();
    expect(screen.getByText("Net Balance").closest("div[class*=rounded]")).toHaveTextContent("Rs. 1,200");
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(mocks.export.mock.calls[0][2]).toHaveLength(120);
    expect(mocks.saveEntry).not.toHaveBeenCalled(); expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("opens the customer search first, filters names and clears search on reopening", async () => {
    const customer=mocks.data!.customers[0];
    mocks.data!.customers.push({...customer,id:"c2",name:"Ali Hassan"});
    mocks.data!.transactions.push({...mocks.data!.transactions[0],id:"ali-entry",customer_id:"c2",customer_name:"Ali Hassan",remarks:"Ali payment"});
    open();
    const trigger=screen.getByRole("combobox",{name:"Customer"});
    fireEvent.click(trigger);
    const search=screen.getByPlaceholderText("Search customer name...");
    await waitFor(()=>expect(search).toHaveFocus());
    fireEvent.change(search,{target:{value:"  ALI  "}});
    expect(screen.getByRole("option",{name:"Ali Hassan"})).toBeInTheDocument();
    expect(screen.queryByRole("option",{name:"Cash Book Customer"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option",{name:"Ali Hassan"}));
    expect(trigger).toHaveTextContent("Ali Hassan");
    expect(screen.getByText("Ali payment")).toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book expense")).not.toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.getByPlaceholderText("Search customer name...")).toHaveValue("");
    expect(screen.getByRole("option",{name:"Cash Book Customer"})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option",{name:"All Customers"}));
    expect(screen.getByText("Only Cash Book expense")).toBeInTheDocument();
    expect(mocks.saveEntry).not.toHaveBeenCalled();
  });
  it("searches Urdu customer names and shows a clear no-match state", () => {
    mocks.data!.customers.push({...mocks.data!.customers[0],id:"c2",name:"اقبال صاحب"});
    open(); fireEvent.click(screen.getByRole("combobox",{name:"Customer"}));
    const search=screen.getByPlaceholderText("Search customer name...");
    fireEvent.change(search,{target:{value:"اقبال"}});
    expect(screen.getByRole("option",{name:"اقبال صاحب"})).toBeInTheDocument();
    expect(screen.queryByRole("option",{name:"Cash Book Customer"})).not.toBeInTheDocument();
    fireEvent.change(search,{target:{value:"no such customer"}});
    expect(screen.getByText("No customers found.")).toBeInTheDocument();
  });
  it("filters categories alongside month and payment mode and updates summary totals", () => {
    const entry = mocks.data!.transactions[0];
    mocks.data!.transactions.push(
      {...entry, id:"salary-cash", category:"Salary", type:"cash_out", amount:3000, remarks:"Cash salary"},
      {...entry, id:"salary-online", category:" salary ", type:"cash_out", amount:2000, payment_mode:"Online", remarks:"Online salary"},
      {...entry, id:"salary-old", category:"Salary", type:"cash_out", amount:9000, transaction_date:"2026-09-30", remarks:"Old salary"},
      {...entry, id:"advance", category:"Advance Salary", type:"cash_out", amount:500, remarks:"Advance payment"},
    );
    open(); selectMonth("2026-10");
    fireEvent.keyDown(screen.getByRole("combobox",{name:"Payment Mode"}),{key:"Enter"});
    fireEvent.click(screen.getByRole("option",{name:/^Both$/}));
    const chooseCategory=(name:string)=>{
      fireEvent.keyDown(screen.getByRole("combobox",{name:"Category"}),{key:"Enter"});
      fireEvent.click(screen.getByRole("option",{name:new RegExp(`^${name}$`,"i")}));
    };
    chooseCategory("Salary");
    expect(screen.getByText("Cash salary")).toBeInTheDocument();
    expect(screen.getByText("Online salary")).toBeInTheDocument();
    expect(screen.queryByText("Old salary")).not.toBeInTheDocument();
    expect(screen.queryByText("Advance payment")).not.toBeInTheDocument();
    expect(screen.getByRole("heading",{name:"Cash Out"}).closest("div[class*=rounded]")).toHaveTextContent("Rs. 5,000");
    fireEvent.keyDown(screen.getByRole("combobox",{name:"Payment Mode"}),{key:"Enter"});
    fireEvent.click(screen.getByRole("option",{name:/^Online$/}));
    expect(screen.queryByText("Cash salary")).not.toBeInTheDocument();
    expect(screen.getByRole("heading",{name:"Net Balance"}).closest("div[class*=rounded]")).toHaveTextContent("Rs. -2,000");
    chooseCategory("Teacher Loan");
    expect(screen.getByText("No Cash Book entries found.")).toBeInTheDocument();
    expect(screen.getByRole("heading",{name:"Cash Out"}).closest("div[class*=rounded]")).toHaveTextContent("Rs. 0");
    chooseCategory("All Categories");
    expect(screen.getByText("Online salary")).toBeInTheDocument();
    expect(screen.getByRole("combobox",{name:"Month"})).toHaveTextContent("October 2026");
    expect(mocks.saveEntry).not.toHaveBeenCalled();
  });
  it("offers custom categories from saved entries and resets pagination when category changes", () => {
    const entry=mocks.data!.transactions[0];
    mocks.data!.transactions.push(...Array.from({length:26},(_,index)=>({...entry,id:`extra-${index}`})),
      {...entry,id:"custom",category:"Utilities",remarks:"Custom category payment"});
    open(); fireEvent.click(screen.getByRole("button",{name:"Next entries page"}));
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox",{name:"Category"}),{key:"Enter"});
    fireEvent.click(screen.getByRole("option",{name:"Utilities"}));
    expect(screen.getByText("Custom category payment")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
  });
  it("downloads the customer PDF directly from the customer details", async () => {
    open(); chooseTab("Customers");
    fireEvent.click(screen.getByRole("button", { name: "Cash Book Customer" }));
    fireEvent.click(screen.getByRole("button", { name: "Download Customer PDF" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledOnce());
    expect(mocks.pdf.mock.calls[0][1].customer.id).toBe("c1");
    expect(screen.queryByText("Export Cash Book")).not.toBeInTheDocument();
  });
  it("downloads a customer statement directly from table actions for the selected month", async () => {
    addOtherMonths();
    mocks.data!.transactions.push({ ...mocks.data!.transactions[0], id: "another-customer", customer_id: "c2" });
    open(); selectMonth("2026-10");
    const row = screen.getAllByRole("row").find(row => within(row).queryByText("Only Cash Book expense"))!;
    fireEvent.click(within(row).getByRole("button", { name: "Download customer PDF for Cash Book Customer" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledOnce());
    expect(mocks.pdf).toHaveBeenCalledWith("cashbook-customer-c1-2026-10.pdf", expect.objectContaining({ period: "October 2026" }));
    expect(mocks.pdf.mock.calls[0][1].entries.map((entry: { id: string }) => entry.id).sort()).toEqual(["t1", "t2"]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("offers a direct PDF action in each customer directory row", async () => {
    open(); chooseTab("Customers");
    fireEvent.click(screen.getByRole("button", { name: "Download customer PDF for Cash Book Customer" }));
    await waitFor(() => expect(mocks.pdf).toHaveBeenCalledOnce());
    expect(mocks.pdf.mock.calls[0][1].period).toBe("All Dates");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it.each(["Salary", "Loan", "Advance"] as const)("shows %s links read-only while leaving manual entries editable", label => {
    const key = label === "Salary" ? "source_salary_id" : label === "Loan" ? "source_loan_id" : "source_advance_id";
    mocks.data!.transactions[1][key] = "source-reference-1";
    open();
    const rows = screen.getAllByRole("row");
    const linked = rows.find(row => within(row).queryByText(`${label}-linked`))!;
    expect(within(linked).queryByRole("button", { name: /^Edit entry/ })).not.toBeInTheDocument();
    expect(within(linked).queryByRole("button", { name: /^Delete entry/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Edit entry/ })).toHaveLength(1);
    fireEvent.click(within(linked).getByRole("button", { name: /^View entry/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("source-reference-1")).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Edit Entry" })).not.toBeInTheDocument();
    expect(mocks.saveEntry).not.toHaveBeenCalled(); expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("filters Cash and Online entries and restores all modes with Both", () => {
    const entry = mocks.data!.transactions[0];
    mocks.data!.transactions.push(
      { ...entry, id: "online-in", payment_mode: "Online", remarks: "Online income" },
      { ...entry, id: "online-out", type: "cash_out", payment_mode: " online ", remarks: "Online expense" },
      { ...entry, id: "custom-mode", payment_mode: "Cheque", remarks: "Cheque entry" },
    );
    const original = JSON.stringify(mocks.data);
    open();
    const chooseMode = (name: string) => {
      fireEvent.keyDown(screen.getByRole("combobox", { name: "Payment Mode" }), { key: "Enter" });
      fireEvent.click(screen.getByRole("option", { name, exact: true }));
    };
    const expectSummary = (cashIn: string, cashOut: string, net: string) => {
      for (const [label, value] of [["Cash In", cashIn], ["Cash Out", cashOut], ["Net Balance", net]]) {
        expect(screen.getByRole("heading", { name: label }).closest("div[class*=rounded]")).toHaveTextContent(`Rs. ${value}`);
      }
    };
    expect(screen.getByRole("combobox", { name: "Payment Mode" })).toHaveTextContent("Cash");
    expectSummary("100", "40", "60");
    expect(screen.queryByText("Online income")).not.toBeInTheDocument();
    expect(screen.queryByText("Cheque entry")).not.toBeInTheDocument();
    chooseMode("Both");
    expect(screen.getByText("Cheque entry")).toBeInTheDocument();
    expectSummary("300", "140", "160");
    chooseMode("Cash");
    expectSummary("100", "40", "60");
    expect(screen.getByText("Only Cash Book income")).toBeInTheDocument();
    expect(screen.getByText("Only Cash Book expense")).toBeInTheDocument();
    expect(screen.queryByText("Online income")).not.toBeInTheDocument();
    expect(screen.queryByText("Cheque entry")).not.toBeInTheDocument();
    chooseMode("Online");
    expectSummary("100", "100", "0");
    expect(screen.getByText("Online income")).toBeInTheDocument();
    expect(screen.getByText("Online expense")).toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book income")).not.toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book expense")).not.toBeInTheDocument();
    expect(screen.queryByText("Cheque entry")).not.toBeInTheDocument();
    chooseMode("Both");
    expectSummary("300", "140", "160");
    expect(screen.getByText("Only Cash Book income")).toBeInTheDocument();
    expect(screen.getByText("Online income")).toBeInTheDocument();
    expect(screen.getByText("Cheque entry")).toBeInTheDocument();
    expect(JSON.stringify(mocks.data)).toBe(original);
    expect(mocks.saveEntry).not.toHaveBeenCalled();
  });

  it("resets pagination for payment modes and shows an empty Online result", () => {
    const entry = mocks.data!.transactions[0];
    mocks.data!.transactions.push(...Array.from({ length: 26 }, (_, index) => ({ ...entry, id: `cash-${index}` })));
    open(); fireEvent.click(screen.getByRole("button", { name: "Next entries page" }));
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Payment Mode" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Online", exact: true }));
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("No Cash Book entries found.")).toBeInTheDocument();
    for (const label of ["Cash In", "Cash Out", "Net Balance"]) {
      expect(screen.getByRole("heading", { name: label }).closest("div[class*=rounded]")).toHaveTextContent("Rs. 0");
    }
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Payment Mode" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Both", exact: true }));
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
  });

  it("combines summary payment mode and month with cent-accurate negative balances", () => {
    const entry = mocks.data!.transactions[0];
    mocks.data!.transactions.push(
      { ...entry, id: "online-in", amount: 123.45, payment_mode: "ONLINE" },
      { ...entry, id: "online-out", amount: 200, type: "cash_out", payment_mode: " Online " },
      { ...entry, id: "old-online", amount: 9999, payment_mode: "Online", transaction_date: "2026-09-30" },
    );
    open(); selectMonth("2026-10");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Payment Mode" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: /^Online$/ }));
    for (const [label, value] of [["Cash In", "123.45"], ["Cash Out", "200"], ["Net Balance", "-76.55"]]) {
      expect(screen.getByRole("heading", { name: label }).closest("div[class*=rounded]")).toHaveTextContent(`Rs. ${value}`);
    }
    selectMonth("2026-09");
    expect(screen.getByRole("heading", { name: "Net Balance" }).closest("div[class*=rounded]")).toHaveTextContent("Rs. 9,999");
  });

  it("combines payment mode with date, month, type, search and customer filters", () => {
    const entry = mocks.data!.transactions[0];
    mocks.data!.transactions.push(
      { ...entry, id: "online-match", payment_mode: "ONLINE", transaction_date: "2026-10-02", remarks: "Online matching entry" },
      { ...entry, id: "online-old", payment_mode: "Online", transaction_date: "2026-09-30", remarks: "Online old entry" },
      { ...entry, id: "online-no-customer", customer_id: null, payment_mode: "Online", transaction_date: "2026-10-02", remarks: "Online unlinked entry" },
    );
    open(); selectMonth("2026-10");
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-02" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-02" } });
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "Online" } });
    for (const [label, option] of [["Payment Mode", "Online"], ["Type", "Cash In"], ["Customer", "Cash Book Customer"]]) {
      fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
      fireEvent.click(screen.getByRole("option", { name: option, exact: true }));
    }
    expect(screen.getByText("Online matching entry")).toBeInTheDocument();
    expect(screen.queryByText("Online old entry")).not.toBeInTheDocument();
    expect(screen.queryByText("Online unlinked entry")).not.toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book expense")).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Payment Mode" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Cash", exact: true }));
    expect(screen.getByText("No Cash Book entries found.")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Month" })).toHaveTextContent("October 2026");
    expect(screen.getByLabelText("From Date")).toHaveValue("2026-10-02");
  });

  it("filters table transaction dates inclusively and clears the range without changing month totals", () => {
    addOtherMonths(); open();
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-09-30" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-01" } });
    expect(screen.getByText("Previous month income")).toBeInTheDocument();
    expect(screen.getByText("Only Cash Book income")).toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book expense")).not.toBeInTheDocument();
    expect(screen.queryByText("Previous year income")).not.toBeInTheDocument();
    expect(screen.getByText("Net Balance").closest("div[class*=rounded]")).toHaveTextContent("Rs. 1,260");
    fireEvent.click(screen.getByRole("button", { name: "Clear date filter" }));
    expect(screen.getByLabelText("From Date")).toHaveValue("");
    expect(screen.getByLabelText("To Date")).toHaveValue("");
    expect(screen.getByText("Previous year income")).toBeInTheDocument();
    expect(screen.getByText("Only Cash Book expense")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear date filter" })).toBeDisabled();
  });

  it("supports single-day and open-ended table ranges", () => {
    open();
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-02" } });
    expect(screen.queryByText("Only Cash Book income")).not.toBeInTheDocument();
    expect(screen.getByText("Only Cash Book expense")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-02" } });
    expect(screen.getByText("Only Cash Book expense")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-01" } });
    expect(screen.getByText("Only Cash Book income")).toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book expense")).not.toBeInTheDocument();
  });

  it("validates reversed ranges and shows empty dates without exposing other rows", () => {
    open();
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-03" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-01" } });
    expect(screen.getByRole("alert")).toHaveTextContent("From date must be on or before To date");
    expect(screen.getByText("No Cash Book entries found.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-04" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("No Cash Book entries found.")).toBeInTheDocument();
    expect(mocks.saveEntry).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("resets pagination and combines dates with month, search, type, and customer", () => {
    const entry = mocks.data!.transactions[0];
    mocks.data!.transactions.push(...Array.from({ length: 26 }, (_, index) => ({ ...entry, id: `old-${index}`, transaction_date: "2026-09-30", remarks: `September ${index}` })));
    open(); fireEvent.click(screen.getByRole("button", { name: "Next entries page" }));
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-01" } });
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    selectMonth("2026-10");
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "income" } });
    for (const [label, option] of [["Type", "Cash In"], ["Customer", "Cash Book Customer"]]) {
      fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
      fireEvent.click(screen.getByRole("option", { name: option }));
    }
    expect(screen.getByText("Only Cash Book income")).toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book expense")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-02" } });
    expect(screen.getByText("No Cash Book entries found.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear date filter" }));
    expect(screen.getByText("Only Cash Book income")).toBeInTheDocument();
    expect(screen.getByLabelText("Search")).toHaveValue("income");
    expect(screen.getByRole("combobox", { name: "Month" })).toHaveTextContent("October 2026");
  });

  it("filters by transaction month and year, updates totals and running balances, and clears to all months", () => {
    addOtherMonths(); open(); selectMonth("2026-10");
    expect(screen.queryByText("Previous month income")).not.toBeInTheDocument();
    expect(screen.queryByText("Previous year income")).not.toBeInTheDocument();
    expect(screen.getByText("Net Balance").closest("div[class*=rounded]")).toHaveTextContent("Rs. 60");
    const row = screen.getByText("Only Cash Book expense").closest("tr")!;
    expect(within(row).getByText("Rs. 60")).toBeInTheDocument();
    selectMonth("");
    expect(screen.getByText("Previous month income")).toBeInTheDocument();
    expect(screen.getByText("Previous year income")).toBeInTheDocument();
    expect(screen.getByText("Net Balance").closest("div[class*=rounded]")).toHaveTextContent("Rs. 1,260");
  });

  it("uses the selected month for reports, customer balances, payment modes, and exports", () => {
    addOtherMonths(); open(); selectMonth("2026-10");
    chooseTab("Reports");
    expect(screen.getByText("Sales").closest("tr")).toHaveTextContent("Rs. 140");
    chooseTab("Payment Modes");
    expect(screen.getByText("Cash").closest("tr")).toHaveTextContent("Rs. 60");
    chooseTab("Customers");
    expect(screen.getByRole("button", { name: "Cash Book Customer" }).closest("tr")).toHaveTextContent("Rs. 60");
    fireEvent.click(screen.getByRole("button", { name: "Cash Book Customer" }));
    expect(screen.getByText("Balance: Rs. 60")).toBeInTheDocument();
    expect(screen.queryByText("Previous month income")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(mocks.export).toHaveBeenCalledWith("cashbook-2026-10.csv", expect.any(Array), expect.arrayContaining([expect.arrayContaining(["Only Cash Book income"])]));
    expect(mocks.export.mock.calls[0][2]).toHaveLength(2);
  });

  it("shows zero totals and disables export for a month with no entries", () => {
    const view = open(); selectMonth("2026-10");
    mocks.data = { ...mocks.data!, transactions: [] };
    view.rerender(<TooltipProvider><CashBookPage /></TooltipProvider>);
    expect(screen.getByRole("combobox", { name: "Month" })).toHaveTextContent("October 2026");
    expect(screen.getByText("No Cash Book entries found.")).toBeInTheDocument();
    expect(screen.getByText("Net Balance").closest("div[class*=rounded]")).toHaveTextContent("Rs. 0");
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
  });

  it("places the Payments-style month dropdown in Entries and Reports and keeps them synchronized", () => {
    addOtherMonths(); open();
    const month = screen.getByRole("combobox", { name: "Month" });
    expect(screen.getByLabelText("Search").closest("div.flex.flex-wrap")).toContainElement(month);
    expect(month).toHaveTextContent("All Months");
    fireEvent.keyDown(month, { key: "Enter" });
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["All Months", "October 2026", "September 2026", "October 2025"]);
    fireEvent.click(screen.getByRole("option", { name: "September 2026" }));
    chooseTab("Reports");
    expect(screen.getByRole("combobox", { name: "Month" })).toHaveTextContent("September 2026");
    expect(screen.getByText("Sales").closest("tr")).toHaveTextContent("Rs. 900");
    selectMonth("2026-10");
    expect(screen.getByText("Sales").closest("tr")).toHaveTextContent("Rs. 140");
    chooseTab("Entries");
    expect(screen.getByRole("combobox", { name: "Month" })).toHaveTextContent("October 2026");
    expect(screen.queryByText("Previous month income")).not.toBeInTheDocument();
  });

  it("resets pagination on month changes and composes month filtering with search", () => {
    const entry = mocks.data!.transactions[0];
    mocks.data!.transactions.push(...Array.from({ length: 26 }, (_, index) => ({ ...entry, id: `september-${index}`, transaction_date: "2026-09-01", remarks: `September entry ${index}` })));
    open(); fireEvent.click(screen.getByRole("button", { name: "Next entries page" }));
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
    selectMonth("2026-10");
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "income" } });
    expect(screen.getByText("Only Cash Book income")).toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book expense")).not.toBeInTheDocument();
    expect(screen.getByText("Net Balance").closest("div[class*=rounded]")).toHaveTextContent("Rs. 60");
  });

  it("shows independent totals and filtering does not change the global totals", () => {
    open();
    expect(screen.getByText("Net Balance").closest("div[class*=rounded]")).toHaveTextContent("Rs. 60");
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "income" } });
    expect(screen.queryByText("Only Cash Book expense")).not.toBeInTheDocument();
    expect(screen.getByText("Only Cash Book income")).toBeInTheDocument();
    expect(screen.getByText("Net Balance").closest("div[class*=rounded]")).toHaveTextContent("Rs. 60");
  });

  it("saves amount expressions through the isolated repository", async () => {
    open(); fireEvent.click(screen.getByRole("button", { name: "New Entry" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Amount"), { target: { value: "100 + 200 * 3" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Entry" }));
    expect(mocks.saveEntry).toHaveBeenCalledWith(expect.objectContaining({ amount: 700, customer_id: null, customer_name: "No customer", category: "Sales", payment_mode: "Cash" }), undefined);
    await waitFor(() => expect(screen.getByLabelText("Amount")).toHaveValue(""));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("does not save invalid amount expressions", () => {
    open(); fireEvent.click(screen.getByRole("button", { name: "New Entry" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "2 / 0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(mocks.saveEntry).not.toHaveBeenCalled();
  });

  it.each(["Cash In", "Cash Out"])("saves %s without a customer even when the directory is empty", async (type) => {
    mocks.data!.customers = [];
    open(); fireEvent.click(screen.getByRole("button", { name: "New Entry" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Customer (optional)")).toHaveTextContent("No customer");
    expect(within(dialog).getByRole("radio", { name: "Cash Out" })).toHaveAttribute("aria-checked", "true");
    if (type === "Cash In") fireEvent.click(within(dialog).getByRole("radio", { name: "Cash In" }));
    fireEvent.change(within(dialog).getByLabelText("Amount"), { target: { value: "250" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Entry" }));
    expect(mocks.saveEntry).toHaveBeenCalledWith(expect.objectContaining({ type: type === "Cash In" ? "cash_in" : "cash_out", amount: 250, customer_id: null, customer_name: "No customer" }), undefined);
    await waitFor(() => expect(screen.getByLabelText("Amount")).toHaveValue(""));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("preserves the selected customer when editing a linked entry", async () => {
    open(); fireEvent.click(screen.getAllByRole("button", { name: "Edit entry for Cash Book Customer" })[0]);
    expect(screen.getByLabelText("Customer (optional)")).toHaveTextContent("Cash Book Customer");
    fireEvent.click(screen.getByRole("button", { name: "Update Entry" }));
    expect(mocks.saveEntry).toHaveBeenCalledWith(expect.objectContaining({ customer_id: "c1", customer_name: "Cash Book Customer" }), "t2");
    await waitFor(() => expect(mocks.saveEntry).toHaveBeenCalledOnce());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("confirms deletions and targets only the Cash Book transaction", async () => {
    open(); fireEvent.click(screen.getAllByRole("button", { name: "Delete entry for Cash Book Customer" })[0]);
    const confirmation = screen.getByRole("alertdialog");
    expect(mocks.remove).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole("button", { name: "Delete" }));
    expect(mocks.remove).toHaveBeenCalledWith("cashbook_transactions", "t2");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("exposes original reports, customer details, payment modes, and settings", () => {
    open(); chooseTab("Reports");
    expect(screen.getByText("Total Activity")).toBeInTheDocument();
    expect(screen.getByText("Rs. 140")).toBeInTheDocument();
    chooseTab("Customers"); fireEvent.click(screen.getByRole("button", { name: "Cash Book Customer" }));
    expect(screen.getByText("Private account")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    chooseTab("Payment Modes"); expect(screen.getByRole("button", { name: "Add Payment Mode" })).toBeInTheDocument();
    chooseTab("Settings"); expect(screen.getByLabelText("Business Name")).toHaveValue("Darul Quran");
  });

  it("exports Cash Book records only", () => {
    open(); fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    const rows = mocks.export.mock.calls[0][2];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Only Cash Book expense");
  });

  it("downloads a chosen date without changing the page's month, search, or totals", () => {
    addOtherMonths(); open(); selectMonth("2026-10");
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "expense" } });
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const dateTab = screen.getByRole("tab", { name: "Date", exact: true });
    fireEvent.mouseDown(dateTab, { button: 0, ctrlKey: false }); fireEvent.click(dateTab);
    fireEvent.change(screen.getByLabelText("Export Date"), { target: { value: "2026-09-30" } });
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(mocks.export.mock.calls[0][0]).toBe("cashbook-2026-09-30.csv");
    expect(mocks.export.mock.calls[0][2]).toEqual([expect.arrayContaining(["Previous month income"])]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Month" })).toHaveTextContent("October 2026");
    expect(screen.getByLabelText("Search")).toHaveValue("expense");
    expect(screen.getByText("Only Cash Book expense")).toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book income")).not.toBeInTheDocument();
    expect(screen.getByText("Net Balance").closest("div[class*=rounded]")).toHaveTextContent("Rs. 60");
  });

  it("shows setup errors instead of demo balances or local-write controls", () => {
    mocks.error = new Error("Cash Book database setup is required"); mocks.data = undefined; open();
    expect(screen.getByRole("alert")).toHaveTextContent("setup is required");
    expect(screen.queryByRole("button", { name: "New Entry" })).not.toBeInTheDocument();
  });

  it("keeps new entries open through repeated saves and closes only with the Close button", async () => {
    open(); fireEvent.click(screen.getByRole("button", { name: "New Entry" }));
    fireEvent.click(screen.getByRole("radio", { name: "Cash In" }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Remarks"), { target: { value: "First entry" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));
    await waitFor(() => expect(screen.getByLabelText("Amount")).toHaveValue(""));
    expect(screen.getByLabelText("Remarks")).toHaveValue("");
    expect(screen.getByRole("radio", { name: "Cash In" })).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));
    await waitFor(() => expect(mocks.saveEntry).toHaveBeenCalledTimes(2));
    expect(mocks.saveEntry.mock.calls.map(call => call[0].amount)).toEqual([100, 200]);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not expose Cash Book data to an unauthorized account", () => {
    mocks.allowed = false; open();
    expect(screen.getByText("Cash Book access is required.")).toBeInTheDocument();
    expect(screen.queryByText("Only Cash Book income")).not.toBeInTheDocument();
  });
});
