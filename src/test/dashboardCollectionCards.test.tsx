import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { Payment } from "@/types";
import Dashboard from "@/pages/Dashboard";

const mocks = vi.hoisted(() => ({ payments: [] as Payment[], admin: true }));
vi.mock("@/store/useStore", () => ({
  useStudents: () => ({ students: [{ id: "s1", name: "Student", enrollmentDate: "2026-01-01", status: "active", monthlyFee: 5000, openingDueAmount: 0, classGrade: "Grade 1" }] }),
  usePayments: () => ({ payments: mocks.payments }), useFeeStructures: () => ({ fees: [] }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "mine" }, permissions: {
  canManageRoles: mocks.admin, canViewStudents: true, canEditStudents: true, canViewTeachers: true,
} }) }));
vi.mock("@/components/DashboardDateFilter", () => ({ DashboardDateFilter: ({ value, onChange }: { value: object; onChange: (value: object) => void }) => <>
  <button onClick={() => onChange({ ...value, mode: "month", month: "2026-10" })}>October</button>
  <button onClick={() => onChange({ ...value, mode: "month", month: "2026-11" })}>November</button>
  <button onClick={() => onChange({ ...value, mode: "year", year: "2026" })}>Year</button>
  <button onClick={() => onChange({ ...value, mode: "custom", startDate: "2026-10-15", endDate: "2026-10-31" })}>Custom</button>
</> }));
vi.mock("@/components/ui/chart", () => ({ ChartContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>, ChartTooltip: () => null, ChartTooltipContent: () => null }));
vi.mock("recharts", () => ({ BarChart: ({ children }: { children: ReactNode }) => <div>{children}</div>, Bar: () => null, XAxis: () => null, YAxis: () => null }));
const entry = (id: string, month: string, amount: number, pending = 0, date = "2026-10-10", collector = "mine", type: Payment["feeType"] = "tuition"): Payment => ({
  id, feeMonth: month, amountPaid: amount, pendingFeePaid: pending, date, collectedBy: collector,
  studentId: "s1", feeType: type, receiptNumber: id, notes: "", paymentMode: "cash", receiptPrinted: false, proofImageUrl: "",
});
function card(title: string) {
  return within(screen.getByText(title, { exact: true }).closest(".rounded-lg")! as HTMLElement);
}
function open() { render(<MemoryRouter><Dashboard /></MemoryRouter>); fireEvent.click(screen.getByRole("button", { name: "October" })); }
beforeEach(() => {
  mocks.admin = true;
  mocks.payments = [entry("current", "2026-10", 5000, 500), entry("old", "2026-09", 3000, 100),
    entry("future", "2026-11", 2000), entry("pending", "", 0, 700), entry("unknown", "", 200),
    entry("registration", "2026-10", 1000, 0, "2026-10-10", "mine", "registration"),
    entry("outside", "2026-10", 9000, 0, "2026-11-10")];
});
afterEach(cleanup);
describe("Dashboard collection cards", () => {
  it("shows each amount once under a clear collection label", () => {
    open();
    expect(card("Total Collected").getByText("Rs. 12,500")).toBeInTheDocument();
    expect(card("October 2026 Tuition Collected").getByText("Rs. 5,000")).toBeInTheDocument();
    expect(card("Previous-Month Tuition Collected").getByText("Rs. 3,000")).toBeInTheDocument();
    expect(card("Pending Balance Collected").getByText("Rs. 1,300")).toBeInTheDocument();
    expect(card("Advance-Month Tuition Collected").getByText("Rs. 2,000")).toBeInTheDocument();
    expect(card("Unassigned-Month Tuition Collected").getByText("Rs. 200")).toBeInTheDocument();
    expect(card("Registration Collected").getByText("Rs. 1,000")).toBeInTheDocument();
    expect(screen.getByText("Unpaid Fees", { exact: true })).toBeInTheDocument();
  });
  it("preserves collector scope for users without all-payment access", () => {
    mocks.admin = false; mocks.payments.push(entry("other-collector", "2026-10", 50000, 0, "2026-10-10", "other"));
    open(); expect(card("Total Collected").getByText("Rs. 12,500")).toBeInTheDocument();
  });
  it("updates months and custom/year filters using actual collection dates", () => {
    open(); fireEvent.click(screen.getByRole("button", { name: "November" }));
    expect(card("Previous-Month Tuition Collected").getByText("Rs. 9,000")).toBeInTheDocument();
    expect(card("November 2026 Tuition Collected").getByText("Rs. 0")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Custom" }));
    expect(card("Total Collected").getByText("Rs. 0")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Year" }));
    expect(card("Selected-Period Tuition Collected").getByText("Rs. 19,000")).toBeInTheDocument();
  });
  it("handles an empty month without altering payment records", () => {
    mocks.payments = []; const before = JSON.stringify(mocks.payments); open();
    expect(card("Total Collected").getByText("Rs. 0")).toBeInTheDocument();
    expect(screen.queryByText("Advance-Month Tuition Collected")).not.toBeInTheDocument();
    expect(JSON.stringify(mocks.payments)).toBe(before);
  });
});
