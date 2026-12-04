import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import StudentSettings from "@/pages/StudentSettings";
import StudentLeaving from "@/pages/StudentLeaving";
import SubmitPayment from "@/pages/SubmitPayment";
import Payments from "@/pages/Payments";
import PendingFees from "@/pages/PendingFees";

const mocks = vi.hoisted(() => ({ write: vi.fn(), permissions: {
  canViewStudents: true, canEditStudents: false, canEditFees: false, canCollectFees: false,
  canViewTeachers: false, canEditTeachers: false, canEditSalaries: false, canPaySalaries: false, canManageRoles: false,
} }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({
  user: { id: "viewer", email: "viewer@example.com" }, permissions: mocks.permissions,
}) }));
vi.mock("@/hooks/useClasses", () => ({ useClasses: () => ({
  classes: [{ id: "c1", name: "Grade 1" }], classNames: ["Grade 1"],
  addClass: mocks.write, updateClass: mocks.write, deleteClass: mocks.write,
}) }));
vi.mock("@/store/useStore", () => ({
  useStudents: () => ({ students: [{ id: "s1", name: "Sample Student", studentCode: "S1", classGrade: "Grade 1",
    guardianName: "Guardian", contact: "", status: "active", enrollmentDate: "2026-07-01", monthlyFee: 5000,
    openingDueAmount: 500, openingDueMonths: [],
  }], updateStudent: mocks.write }),
  useFeeStructures: () => ({ fees: [] }),
  usePayments: () => ({ payments: [], addPayment: mocks.write, updatePayment: mocks.write, deletePayment: mocks.write }),
  useStudentPaymentSubmissions: () => ({ loading: false, submissions: [{ id: "sub1", feeMonth: new Date().toISOString().slice(0, 7),
    paymentMode: "cash", submissionDate: "2026-10-01", amountSubmitted: 100, notes: "Viewer-owned historical submission",
    submittedBy: "viewer", collectedBy: "viewer", collectedByEmail: "viewer@example.com",
    totalCollectedAtSubmission: 100, previouslySubmittedAmount: 0, remainingAfterSubmission: 0,
  }], addSubmission: mocks.write, updateSubmission: mocks.write, deleteSubmission: mocks.write }),
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("student read-only pages", () => {
  it("shows classes and student fees without settings mutations", () => {
    render(<MemoryRouter><StudentSettings /></MemoryRouter>);
    expect(screen.getByText("Sample Student")).toBeInTheDocument();
    expect(screen.getByText("Rs. 5,000")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add" })).not.toBeInTheDocument();
    expect(screen.queryByText("Actions")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply Fee Increase" })).not.toBeInTheDocument();
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("allows leaving history and preview without marking students left", () => {
    render(<MemoryRouter><StudentLeaving /></MemoryRouter>);
    expect(screen.getByText("Recently Left Students")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark Student as Left" })).not.toBeInTheDocument();
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("shows submissions without allowing edits even to viewer-owned records", () => {
    render(<MemoryRouter><SubmitPayment /></MemoryRouter>);
    expect(screen.getByText("Viewer-owned historical submission")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add Submission|Edit Submission|Delete Submission/ })).not.toBeInTheDocument();
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it.each([Payments, PendingFees])("does not offer fee collection", (Page) => {
    render(<MemoryRouter><Page /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: /Record Payment|Collect Fee|Collect Payment/ })).not.toBeInTheDocument();
    expect(mocks.write).not.toHaveBeenCalled();
  });
});
