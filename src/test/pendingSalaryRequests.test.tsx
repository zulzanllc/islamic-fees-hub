import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PendingSalaries from "@/pages/PendingSalaries";
import { format } from "date-fns";

vi.mock("@/hooks/useTeacherSecurity", () => ({ useTeacherSecurity: () => ({ schedule: null, loading: false, refresh: async () => {} }) }));

const mocks = vi.hoisted(() => ({ add: vi.fn() }));
vi.mock("@/store/useTeacherStore", () => ({
  useTeachers: () => ({ teachers: [{ id: "teacher1", name: "Test teacher", contact: "", cnic: "",
    joiningDate: "2026-01-01", status: "active", monthlySalary: 30000 }] }),
  useTeacherSalaries: () => ({ salaries: [], addSalary: mocks.add }),
  useTeacherLoans: () => ({ loans: [] }),
  useTeacherSalarySettings: () => ({ settings: { annualIncrementPercentage: 0 } }),
  useTeacherShortHours: () => ({ shortHours: [] }),
}));
vi.mock("@/store/useTeacherAdvances", () => ({ useTeacherAdvances: () => ({
  advances: [{ teacherId: "teacher1", month: format(new Date(), "yyyy-MM"), amount: 5000 }],
}) }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ permissions: {
  canViewTeachers: true, canPaySalaries: true, canViewStudents: true, canManageRoles: true,
} }) }));
vi.mock("@/components/ProofUpload", () => ({ default: () => null }));
function open() {
  render(<MemoryRouter><PendingSalaries /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /^Pay$/ }));
  return screen.getByRole("dialog");
}
beforeEach(() => { vi.clearAllMocks(); mocks.add.mockResolvedValue(undefined); });
afterEach(cleanup);
describe("Pending Salary integration requests", () => {
  it("preserves partial-payment amounts and uses one stable request across failure/retry", async () => {
    mocks.add.mockRejectedValueOnce(new Error("Network response unavailable"));
    const dialog = open();
    fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "10000" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay Salary" }));
    await waitFor(() => expect(mocks.add).toHaveBeenCalledOnce());
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Pay Salary" })).toBeEnabled());
    fireEvent.click(within(dialog).getByRole("button", { name: "Pay Salary" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(mocks.add.mock.calls[0][0]).toMatchObject({ netPaid: 10000, customAmount: 10000, loanDeduction: 5000 });
    expect(mocks.add.mock.calls[0][1]).toBe(mocks.add.mock.calls[1][1]);
    expect(mocks.add.mock.calls[0][1]).toMatch(/^[a-f0-9-]{36}$/);
  });
  it("blocks double submission and closing while awaiting a payment", async () => {
    let finish!: () => void;
    mocks.add.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
    const dialog = open(); const pay = within(dialog).getByRole("button", { name: "Pay Salary" });
    fireEvent.click(pay); fireEvent.click(pay);
    expect(mocks.add).toHaveBeenCalledOnce();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Saving..." })).toBeDisabled();
    await act(async () => finish());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
