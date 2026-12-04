import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTeacherSalaries } from "@/store/useTeacherStore";
import type { TeacherSalary } from "@/types";

const mocks = vi.hoisted(() => ({ insert: vi.fn(), existing: vi.fn(), order: vi.fn(), log: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@/lib/appLogger", () => ({ writeAppLog: mocks.log }));
const salary: Omit<TeacherSalary, "id"> = { teacherId: "teacher1", month: "2026-10", baseSalary: 30000,
  loanDeduction: 7000, otherDeduction: 0, shortMinutes: 0, attendanceDeduction: 0,
  bonusAmount: 0, netPaid: 23000, datePaid: "2026-10-30", notes: "Salary payment",
  paymentMode: "cash", receiptUrl: "", proofImageUrl: "", customAmount: 0 };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.mockResolvedValue({ data: [], error: null });
  mocks.insert.mockResolvedValue({ error: null });
  mocks.existing.mockResolvedValue({ data: null, error: null });
  mocks.from.mockReturnValue({ insert: mocks.insert, select: () => ({ order: mocks.order,
    eq: () => ({ maybeSingle: mocks.existing }) }) });
});
afterEach(cleanup);

describe("salary request identity", () => {
  it("inserts only the salary with the supplied request ID and unchanged net deductions", async () => {
    const { result } = renderHook(useTeacherSalaries);
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(() => result.current.addSalary(salary, "request-id"));
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ id: "request-id", net_paid: 23000, loan_deduction: 7000 }));
    expect(mocks.from.mock.calls.every(([table]) => table === "teacher_salaries")).toBe(true);
    expect(mocks.log).toHaveBeenCalledOnce();
  });
  it("treats an exact duplicate-ID retry as already saved, without another success log", async () => {
    const { result } = renderHook(useTeacherSalaries);
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(() => result.current.addSalary(salary, "same-request"));
    const savedRow = mocks.insert.mock.calls[0][0];
    mocks.insert.mockResolvedValueOnce({ error: { code: "23505", message: "Duplicate ID" } });
    mocks.existing.mockResolvedValueOnce({ data: savedRow, error: null });
    await act(() => result.current.addSalary(salary, "same-request"));
    expect(mocks.insert.mock.calls.map(([row]) => row.id)).toEqual(["same-request", "same-request"]);
    expect(mocks.log).toHaveBeenCalledOnce();
  });
  it("does not report success for a conflicting ID with different salary details", async () => {
    const { result } = renderHook(useTeacherSalaries);
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.insert.mockResolvedValueOnce({ error: { code: "23505", message: "Conflicting salary" } });
    mocks.existing.mockResolvedValueOnce({ data: { id: "same-request", net_paid: 1 }, error: null });
    await expect(result.current.addSalary(salary, "same-request")).rejects.toMatchObject({ code: "23505" });
    expect(mocks.log).not.toHaveBeenCalled();
  });
  it("propagates atomic database errors instead of reporting a successful salary", async () => {
    const { result } = renderHook(useTeacherSalaries);
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.insert.mockResolvedValueOnce({ error: { code: "P0001", message: "Cash Book failure" } });
    await expect(result.current.addSalary(salary, "request-id")).rejects.toMatchObject({ message: "Cash Book failure" });
    expect(mocks.log).not.toHaveBeenCalled();
  });
});
