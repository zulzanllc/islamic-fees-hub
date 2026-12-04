import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import OutstandingPendingFees from "@/pages/OutstandingPendingFees";

vi.mock("@/store/useStore", () => ({
  useStudents: () => ({ loading: false, students: [
    { id: "partial", studentCode: "S1", name: "Partial Student", classGrade: "Grade 1", guardianName: "Guardian", contact: "", openingDueAmount: 10000, createdAt: "2026-07-01T10:00:00Z", importedAt: "2026-07-01T10:00:00Z", enrollmentDate: "2026-06-01", monthlyFee: 8000, status: "active" },
    { id: "unpaid", studentCode: "S2", name: "Unpaid Student", classGrade: "Grade 2", guardianName: "Guardian", contact: "", openingDueAmount: 5000 },
    { id: "paid", studentCode: "S3", name: "Paid Student", classGrade: "Grade 1", guardianName: "Guardian", contact: "", openingDueAmount: 3000 },
    { id: "monthly", studentCode: "S4", name: "Monthly Only", classGrade: "Grade 1", guardianName: "Guardian", contact: "", openingDueAmount: 0 },
  ] }),
  usePayments: () => ({ loading: false, payments: [
    { id: "p1", studentId: "partial", amountPaid: 8000, pendingFeePaid: 2000, feeMonth: "2026-07", date: "2026-07-02", createdAt: "2026-07-02T10:00:00Z", receiptNumber: "RCP-1", paymentMode: "cash", collectedByEmail: "collector@example.com", notes: "First pending payment" },
    { id: "p2", studentId: "partial", amountPaid: 0, pendingFeePaid: 1000, feeMonth: "", date: "2026-07-05", receiptNumber: "RCP-2", paymentMode: "bank_transfer" },
    { studentId: "paid", amountPaid: 0, pendingFeePaid: 3000, feeMonth: "" },
  ] }),
}));

describe("outstanding standalone pending fees", () => {
  it("shows unpaid standalone balances, excludes tuition and settled students, and filters totals", () => {
    render(<MemoryRouter><OutstandingPendingFees /></MemoryRouter>);
    expect(screen.getByText("Rs. 12,000")).toBeInTheDocument();
    const row = screen.getByText("Partial Student").closest("tr")!;
    expect(within(row).getByText("Rs. 7,000")).toBeInTheDocument();
    expect(within(row).getByText("Rs. 3,000")).toBeInTheDocument();
    expect(screen.queryByText("Paid Student")).not.toBeInTheDocument();
    expect(screen.queryByText("Monthly Only")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /submit/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "S2" } });
    expect(screen.queryByText("Partial Student")).not.toBeInTheDocument();
    expect(screen.getByText("Unpaid Student")).toBeInTheDocument();
    expect(screen.queryByText("Rs. 12,000")).not.toBeInTheDocument();
  });

  it("shows recorded creation/import dates in Pakistan time and the payments behind the balance", () => {
    render(<MemoryRouter><OutstandingPendingFees /></MemoryRouter>);
    const row = screen.getByText("Partial Student").closest("tr")!;
    expect(within(row).getAllByText("01-Jul-2026, 15:00 PKT")).toHaveLength(2);
    expect(within(row).getByText("02-Jul-2026")).toBeInTheDocument();
    expect(within(row).getByText("05-Jul-2026")).toBeInTheDocument();
    const unpaidRow = screen.getByText("Unpaid Student").closest("tr")!;
    expect(within(unpaidRow).getAllByText("Not recorded").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "View pending fee payments for Partial Student" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("RCP-1")).toBeInTheDocument();
    expect(within(dialog).getByText("RCP-2")).toBeInTheDocument();
    expect(within(dialog).getByText("collector@example.com")).toBeInTheDocument();
    expect(within(dialog).getByText("First pending payment")).toBeInTheDocument();
    expect(within(dialog).getByText("No month")).toBeInTheDocument();
    expect(within(dialog).getByText("Rs. 7,000")).toBeInTheDocument();
  });
});
