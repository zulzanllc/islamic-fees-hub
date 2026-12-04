import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Payments from "@/pages/Payments";

const mocks = vi.hoisted(() => ({ download: vi.fn() }));
vi.mock("@/lib/exportCsv", () => ({ downloadCSV: mocks.download }));
vi.mock("@/components/ProofUpload", () => ({ default: () => null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "user" }, permissions: {} }) }));
vi.mock("@/store/useStore", () => {
  const base = { studentId: "s1", feeType: "tuition", paymentMode: "cash", notes: "", proofImageUrl: "", receiptPrinted: false };
  return {
    useStudents: () => ({ students: [{ id: "s1", name: "Student", studentCode: "S1", enrollmentDate: "2026-01-01", classGrade: "Class A", monthlyFee: 1000 }] }),
    useFeeStructures: () => ({ fees: [] }),
    usePayments: () => ({ payments: [
      { ...base, id: "a", receiptNumber: "RCP-A", date: "2026-10-01", feeMonth: "2026-09", amountPaid: 1000 },
      { ...base, id: "b", receiptNumber: "RCP-B", date: "2026-10-15", feeMonth: "2026-10", amountPaid: 2000, pendingFeePaid: 500 },
      { ...base, id: "c", receiptNumber: "RCP-C", date: "2026-10-31", feeMonth: "2026-10", amountPaid: 3000 },
      { ...base, id: "d", receiptNumber: "RCP-D", date: "2026-11-01", feeMonth: "2026-10", amountPaid: 4000 },
    ], addPayment: vi.fn(), updatePayment: vi.fn(), deletePayment: vi.fn() }),
  };
});
function setRange(start: string, end: string) {
  fireEvent.change(screen.getByLabelText("Start Date (payment date)"), { target: { value: start } });
  fireEvent.change(screen.getByLabelText("End Date (payment date)"), { target: { value: end } });
}
beforeEach(() => { vi.clearAllMocks(); HTMLElement.prototype.scrollIntoView = vi.fn(); });
afterEach(cleanup);

describe("Student Payments date filters", () => {
  it("includes both payment-date boundaries and updates collection totals and counts", () => {
    render(<Payments />);
    setRange("2026-10-01", "2026-10-31");
    for (const receipt of ["RCP-A", "RCP-B", "RCP-C"]) expect(screen.getByText(receipt)).toBeInTheDocument();
    expect(screen.queryByText("RCP-D")).not.toBeInTheDocument();
    expect(screen.getByText("Total Collected (All)").parentElement).toHaveTextContent("6,500");
    expect(screen.getByText("3 record(s)")).toBeInTheDocument();
    setRange("2026-10-15", "2026-10-15");
    expect(screen.getByText("1 record(s)")).toBeInTheDocument();
    expect(screen.getByText("RCP-B")).toBeInTheDocument();
  });

  it("combines payment dates with fee month and exports the matching rows", () => {
    render(<Payments />);
    setRange("2026-10-01", "2026-10-31");
    fireEvent.keyDown(screen.getAllByRole("combobox")[1], { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "October 2026" }));
    expect(screen.queryByText("RCP-A")).not.toBeInTheDocument();
    expect(screen.getByText("2 record(s)")).toBeInTheDocument();
    expect(screen.getByText("Total Collected (October 2026)").parentElement).toHaveTextContent("5,500");
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(mocks.download.mock.calls[0][2].map((row: string[]) => row[8])).toEqual(["RCP-C", "RCP-B"]);
  });

  it("supports open-ended dates, validates reversed ranges and clears all date filters", () => {
    render(<Payments />);
    setRange("2026-10-31", "");
    expect(screen.getByText("2 record(s)")).toBeInTheDocument();
    setRange("", "2026-10-01");
    expect(screen.getByText("1 record(s)")).toBeInTheDocument();
    setRange("2026-10-31", "2026-10-01");
    expect(screen.getByRole("alert")).toHaveTextContent("End date must be on or after start date");
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(screen.getByLabelText("Start Date (payment date)")).toHaveValue("");
    expect(screen.getByLabelText("End Date (payment date)")).toHaveValue("");
    expect(screen.getByText("4 record(s)")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
