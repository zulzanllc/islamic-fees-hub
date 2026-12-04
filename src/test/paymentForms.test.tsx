import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { format } from "date-fns";
import Payments from "@/pages/Payments";
import PendingFees from "@/pages/PendingFees";
import StudentDetail from "@/pages/StudentDetail";

const mocks = vi.hoisted(() => ({ add: vi.fn(), update: vi.fn(), remove: vi.fn(), toast: vi.fn(), error: vi.fn() }));
vi.mock("@/store/useStore", () => ({
  useStudents: () => ({ students: [{ id: "s1", name: "Test Student", studentCode: "S1", classGrade: "Grade 1",
    guardianName: "Guardian", contact: "", status: "active", enrollmentDate: format(new Date(), "yyyy-MM-01"),
    monthlyFee: 5000, openingDueAmount: 1000, openingDueMonths: [] }], updateStudent: vi.fn() }),
  useFeeStructures: () => ({ fees: [] }),
  usePayments: () => ({ payments: [], addPayment: mocks.add, updatePayment: mocks.update, deletePayment: mocks.remove }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "collector", email: "collector@example.com" }, permissions: {
  canViewStudents: true, canEditStudents: true, canCollectFees: true, canManageRoles: true,
} }) }));
vi.mock("@/components/ProofUpload", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: mocks.toast } }));
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toast }));
type Page = "payments" | "pending" | "student";
function open(page: Page) {
  const Component = page === "payments" ? Payments : page === "pending" ? PendingFees : StudentDetail;
  render(<MemoryRouter initialEntries={["/students/s1"]}><Routes><Route path="/students/:id" element={<Component />} /></Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: page === "pending" ? "Collect" : "Record Payment" }));
  const dialog = screen.getByRole("dialog");
  if (page === "payments") {
    fireEvent.keyDown(within(dialog).getAllByRole("combobox")[0], { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: /Test Student/ }));
  }
  return dialog;
}
beforeEach(() => {
  vi.clearAllMocks(); HTMLElement.prototype.scrollIntoView = vi.fn();
  mocks.add.mockImplementation(async payment => ({ ...payment, id: "saved", receiptNumber: "RCP-ONE", proofImageUrl: "", receiptPrinted: false }));
});
afterEach(cleanup);

describe.each<Page>(["payments", "pending", "student"])("%s payment form", page => {
  it("blocks a second click and dismissal during a save", async () => {
    let finish!: (value: unknown) => void;
    mocks.add.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const dialog = open(page);
    const button = within(dialog).getByRole("button", { name: "Record Payment" });
    fireEvent.click(button); fireEvent.click(button);
    expect(mocks.add).toHaveBeenCalledOnce();
    expect(within(dialog).getByRole("button", { name: "Saving..." })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => { finish({ id: "saved" }); });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  it("keeps failed saves open and reuses the same request ID on retry", async () => {
    mocks.add.mockRejectedValueOnce(new Error("Connection interrupted"));
    const dialog = open(page);
    fireEvent.click(within(dialog).getByRole("button", { name: "Record Payment" }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Record Payment" })).toBeEnabled());
    expect(mocks.add).toHaveBeenCalledOnce();
    expect(mocks.error.mock.calls.length + mocks.toast.mock.calls.length).toBeGreaterThan(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Record Payment" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(mocks.add.mock.calls[0][1]).toBe(mocks.add.mock.calls[1][1]);
    expect(mocks.add.mock.calls[0][1]).toMatch(/^[a-f0-9-]{36}$/);
  });
});
