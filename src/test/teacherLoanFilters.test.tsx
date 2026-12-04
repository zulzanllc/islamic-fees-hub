import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import TeacherLoans from "@/pages/TeacherLoans";
import type { TeacherLoan } from "@/types";

const mocks = vi.hoisted(() => ({
  loans: [] as TeacherLoan[], loading: false, canEdit: true,
  add: vi.fn(), update: vi.fn(), fetch: vi.fn(), bonus: vi.fn(), removeBonus: vi.fn(), from: vi.fn(), error: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ permissions: { canEditTeachers: mocks.canEdit } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@/components/ProofUpload", () => ({ default: () => null }));
vi.mock("@/store/useTeacherStore", () => ({
  useTeachers: () => ({ teachers: [
    { id: "ali", name: "Ali Hassan", status: "active", monthlySalary: 30000, contact: "", cnic: "", joiningDate: "2025-01-01" },
    { id: "zainab", name: "Zainab Ahmed", status: "inactive", monthlySalary: 30000, contact: "", cnic: "", joiningDate: "2025-01-01" },
  ] }),
  useTeacherLoans: () => ({ loans: mocks.loans, loading: mocks.loading, addLoan: mocks.add, updateLoan: mocks.update, fetchLoans: mocks.fetch }),
  useTeacherSalaries: () => ({ salaries: [{ teacherId: "ali", month: "2026-10", datePaid: "2026-10-20", baseSalary: 30000, loanDeduction: 2000 }] }),
}));
vi.mock("@/store/useTeacherAdvances", () => ({ useTeacherAdvances: () => ({ advances: [] }) }));
vi.mock("@/store/useTeacherBonuses", () => ({ useTeacherBonuses: () => ({
  bonuses: [{ id: "bonus", teacherId: "zainab", amount: 1000, month: "2026-09", dateGiven: "2026-09-15", paymentMode: "cash", notes: "Independent bonus" }],
  loading: false, addBonus: mocks.bonus, deleteBonus: mocks.removeBonus,
}) }));

const base: TeacherLoan = {
  id: "october", teacherId: "ali", amount: 10000, remaining: 8000, dateIssued: "2026-10-01", notes: "October Ali loan",
  status: "active", repaymentType: "manual", repaymentMonth: null, repaymentPercentage: null, repaymentAmount: null, deductionStartMonth: null,
};
beforeEach(() => {
  vi.clearAllMocks(); mocks.loading = false; mocks.canEdit = true;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  mocks.loans = [base,
    { ...base, id: "september", dateIssued: "2026-09-30", notes: "September Ali loan" },
    { ...base, id: "last-year", dateIssued: "2025-10-01", notes: "Last year Ali loan" },
    { ...base, id: "zainab-loan", teacherId: "zainab", dateIssued: "2026-10-02", notes: "October Zainab loan", status: "paid", remaining: 0 },
  ];
});
afterEach(cleanup);
const open = () => render(<TooltipProvider><TeacherLoans /></TooltipProvider>);
const chooseMonth = (name: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Issued Month" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name, exact: true }));
};

describe("teacher loan table filters", () => {
  it("blocks past deduction/return months in Add Loan and accepts current/future months", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-26T12:00:00+05:00"));
    const popup = vi.spyOn(window, "open").mockReturnValue(null);
    try {
      mocks.add.mockResolvedValue({ ...base, id: "new-loan" });
      open(); fireEvent.click(screen.getByRole("button", { name: "Add Loan" }));
      const dialog = screen.getByRole("dialog");
      fireEvent.keyDown(within(dialog).getAllByRole("combobox")[0], { key: "Enter" });
      fireEvent.click(screen.getByRole("option", { name: "Ali Hassan" }));
      fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "5000" } });
      fireEvent.keyDown(within(dialog).getAllByRole("combobox")[2], { key: "Enter" });
      fireEvent.click(screen.getByRole("option", { name: "Return in specific month" }));
      const start = screen.getByLabelText("Deduction Start Month");
      const end = screen.getByLabelText("Return Month");
      expect(start).toHaveAttribute("min", "2026-11");
      expect(end).toHaveAttribute("min", "2026-11");
      fireEvent.change(start, { target: { value: "2026-10" } });
      fireEvent.change(end, { target: { value: "2026-12" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Record Loan" }));
      expect(mocks.error).toHaveBeenLastCalledWith("Deduction start month must be the current month or later.");
      expect(mocks.add).not.toHaveBeenCalled();
      fireEvent.change(start, { target: { value: "2026-11" } });
      fireEvent.change(end, { target: { value: "2026-10" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Record Loan" }));
      expect(mocks.error).toHaveBeenLastCalledWith("Return month must be the deduction start month or later.");
      expect(mocks.add).not.toHaveBeenCalled();
      fireEvent.change(start, { target: { value: "2026-12" } });
      expect(end).toHaveAttribute("min", "2026-12");
      fireEvent.change(start, { target: { value: "2026-11" } });
      fireEvent.change(end, { target: { value: "2026-12" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Record Loan" }));
      await waitFor(() => expect(mocks.add).toHaveBeenCalledWith(expect.objectContaining({ deductionStartMonth: "2026-11", repaymentMonth: "2026-12" }), expect.any(String)));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    } finally { popup.mockRestore(); vi.useRealTimers(); }
  });
  it("keeps a failed loan open and reuses the request ID while blocking double-clicks", async () => {
    const popup=vi.spyOn(window,"open").mockReturnValue(null);
    mocks.add.mockRejectedValueOnce({message:"Cash Book posting failed"});
    open(); fireEvent.click(screen.getByRole("button",{name:"Add Loan"}));
    const dialog=screen.getByRole("dialog");
    fireEvent.keyDown(within(dialog).getAllByRole("combobox")[0],{key:"Enter"});
    fireEvent.click(screen.getByRole("option",{name:"Ali Hassan"}));
    fireEvent.change(within(dialog).getByRole("spinbutton"),{target:{value:"5000"}});
    const button=within(dialog).getByRole("button",{name:"Record Loan"});
    fireEvent.click(button);
    await waitFor(()=>expect(button).toBeEnabled());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    let finish!:(value:TeacherLoan)=>void;
    mocks.add.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    fireEvent.click(button); fireEvent.click(button);
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(mocks.add.mock.calls[0][1]).toBe(mocks.add.mock.calls[1][1]);
    fireEvent.keyDown(dialog,{key:"Escape"}); expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async()=>finish({...base,id:"new-loan"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    popup.mockRestore();
  });
  it("retains all loans initially and provides year-aware month names", () => {
    open();
    expect(screen.getByText("October Ali loan")).toBeInTheDocument();
    expect(screen.getByText("October Zainab loan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear loan filters" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Issued Month" }), { key: "Enter" });
    expect(screen.getAllByRole("option").map(item => item.textContent)).toEqual(["All Months", "October 2026", "September 2026", "October 2025"]);
    fireEvent.click(screen.getByRole("option", { name: "October 2026" }));
    expect(screen.queryByText("Last year Ali loan")).not.toBeInTheDocument();
    expect(screen.queryByText("September Ali loan")).not.toBeInTheDocument();
    expect(screen.getByText("October Zainab loan")).toBeInTheDocument();
  });

  it("matches teacher names case-insensitively, including inactive teachers", () => {
    open();
    fireEvent.change(screen.getByLabelText("Teacher Name"), { target: { value: "  ZAINAB  " } });
    expect(screen.getByText("October Zainab loan")).toBeInTheDocument();
    expect(screen.queryByText("October Ali loan")).not.toBeInTheDocument();
    expect(screen.getByText("Independent bonus")).toBeInTheDocument();
  });

  it("combines name, issue month and an inclusive date range", () => {
    open(); chooseMonth("October 2026");
    fireEvent.change(screen.getByLabelText("Teacher Name"), { target: { value: "Ali" } });
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-02" } });
    expect(screen.getByText("October Ali loan")).toBeInTheDocument();
    expect(screen.queryByText("October Zainab loan")).not.toBeInTheDocument();
    expect(screen.queryByText("Last year Ali loan")).not.toBeInTheDocument();
    expect(screen.queryByText("September Ali loan")).not.toBeInTheDocument();
    expect(screen.getByText("Independent bonus")).toBeInTheDocument();
  });

  it("supports a single issue date and open-ended ranges", () => {
    open();
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-02" } });
    expect(screen.getByText("October Zainab loan")).toBeInTheDocument();
    expect(screen.queryByText("October Ali loan")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-02" } });
    expect(screen.getByText("October Zainab loan")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-09-30" } });
    expect(screen.getByText("September Ali loan")).toBeInTheDocument();
    expect(screen.queryByText("October Zainab loan")).not.toBeInTheDocument();
  });

  it("validates reversed dates and restores all filters with reset", () => {
    open(); chooseMonth("October 2026");
    fireEvent.change(screen.getByLabelText("Teacher Name"), { target: { value: "Ali" } });
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-03" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-01" } });
    expect(screen.getByRole("alert")).toHaveTextContent("From date must be on or before To date");
    expect(screen.getByText("No loans match the selected filters.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear loan filters" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Teacher Name")).toHaveValue("");
    expect(screen.getByLabelText("From Date")).toHaveValue("");
    expect(screen.getByLabelText("To Date")).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Issued Month" })).toHaveTextContent("All Months");
    expect(screen.getByText("Last year Ali loan")).toBeInTheDocument();
  });

  it("does not filter repayment calculations by loan issue dates or write to the database", () => {
    mocks.loans.push({ ...base, id: "automatic", dateIssued: "2026-10-02", notes: "Automatic loan", remaining: 10000, repaymentType: "custom_amount", repaymentAmount: 2000, deductionStartMonth: "2026-10" });
    const snapshot = JSON.stringify(mocks.loans);
    open(); chooseMonth("October 2026");
    fireEvent.change(screen.getByLabelText("From Date"), { target: { value: "2026-10-02" } });
    fireEvent.change(screen.getByLabelText("To Date"), { target: { value: "2026-10-02" } });
    const row = screen.getByText("Automatic loan").closest("tr")!;
    expect(within(row).getByText("Rs. 8,000")).toBeInTheDocument();
    expect(JSON.stringify(mocks.loans)).toBe(snapshot);
    expect(mocks.add).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.from).not.toHaveBeenCalled();
  });

  it("keeps filters available to read-only teacher users without showing mutation controls", () => {
    mocks.canEdit = false; open(); chooseMonth("September 2026");
    expect(screen.getByText("September Ali loan")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New Loan" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit Loan" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Actions" })).not.toBeInTheDocument();
  });

  it("distinguishes no recorded loans from no matching filtered loans", () => {
    open(); fireEvent.change(screen.getByLabelText("Teacher Name"), { target: { value: "missing" } });
    expect(screen.getByText("No loans match the selected filters.")).toBeInTheDocument(); cleanup();
    mocks.loans = []; open(); expect(screen.getByText("No loans recorded.")).toBeInTheDocument();
  });
});
