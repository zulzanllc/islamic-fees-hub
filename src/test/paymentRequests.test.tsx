import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePayments } from "@/store/useStore";
import { usePaymentSubmission } from "@/hooks/usePaymentSubmission";
import { paymentInsertRow, type NewPayment } from "@/lib/paymentRequest";
import type { Payment } from "@/types";

const mocks = vi.hoisted(() => ({ insert: vi.fn(), single: vi.fn(), existing: vi.fn(), order: vi.fn(), log: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@/lib/appLogger", () => ({ writeAppLog: mocks.log }));
const payment: NewPayment = { studentId: "s1", feeType: "tuition", amountPaid: 5000, pendingFeePaid: 1000,
  date: "2026-11-02", feeMonth: "2026-10", notes: "Fees", collectedBy: "collector1", paymentMode: "bank_transfer" };
const saved: Payment = { ...payment, id: "saved", receiptNumber: "RCP-ORIGINAL", receiptPrinted: false, proofImageUrl: "" };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.mockResolvedValue({ data: [], error: null });
  mocks.existing.mockResolvedValue({ data: null, error: null });
  mocks.log.mockResolvedValue(undefined);
  mocks.single.mockImplementation(async () => ({ data: { ...mocks.insert.mock.calls.at(-1)![0], created_at: "2026-11-02T10:00:00Z" }, error: null }));
  mocks.insert.mockReturnValue({ select: () => ({ single: mocks.single }) });
  mocks.from.mockReturnValue({ insert: mocks.insert, select: () => ({ order: mocks.order, eq: () => ({ maybeSingle: mocks.existing }) }) });
});
afterEach(cleanup);

describe("student payment request storage", () => {
  it("uses the request UUID as the database primary key without changing amounts", async () => {
    const { result } = renderHook(usePayments);
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(() => result.current.addPayment(payment, "request1"));
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ id: "request1", amount_paid: 5000, pending_fee_paid: 1000 }));
    expect(mocks.from.mock.calls.every(([table]) => table === "payments")).toBe(true);
  });
  it("returns the original payment and receipt on a duplicate-key retry", async () => {
    const { result } = renderHook(usePayments);
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.single.mockResolvedValueOnce({ data: null, error: { code: "23505", message: "Already inserted" } });
    mocks.existing.mockResolvedValueOnce({ data: { ...paymentInsertRow(payment), id: "request1", receipt_number: "RCP-ORIGINAL" }, error: null });
    let answer: Payment | null = null;
    await act(async () => { answer = await result.current.addPayment(payment, "request1"); });
    expect(answer).toMatchObject({ id: "request1", receiptNumber: "RCP-ORIGINAL" });
    expect(mocks.log).not.toHaveBeenCalled();
  });
  it("rejects conflicting UUIDs instead of treating another payment as success", async () => {
    const { result } = renderHook(usePayments);
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.single.mockResolvedValueOnce({ data: null, error: { code: "23505", message: "Conflict" } });
    mocks.existing.mockResolvedValueOnce({ data: { ...paymentInsertRow(payment), amount_paid: 1 }, error: null });
    await expect(result.current.addPayment(payment, "request1")).rejects.toMatchObject({ code: "23505" });
    expect(mocks.log).not.toHaveBeenCalled();
  });
  it("propagates database failures and never claims success with missing data", async () => {
    const { result } = renderHook(usePayments);
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.single.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "Denied" } });
    await expect(result.current.addPayment(payment, "request1")).rejects.toMatchObject({ code: "42501" });
    mocks.single.mockResolvedValueOnce({ data: null, error: null });
    await expect(result.current.addPayment(payment, "request1")).rejects.toThrow(/not confirmed/);
    expect(mocks.log).not.toHaveBeenCalled();
  });
  it("does not report a confirmed save as failed if refresh or logging fails", async () => {
    const { result } = renderHook(usePayments);
    await waitFor(() => expect(result.current.loading).toBe(false));
    mocks.order.mockRejectedValueOnce(new Error("Refresh offline")); mocks.log.mockRejectedValueOnce(new Error("Log offline"));
    await act(async () => { expect(await result.current.addPayment(payment, "request1")).toMatchObject({ id: "request1" }); });
    expect(result.current.loading).toBe(false);
  });
});

describe("payment submit protection", () => {
  it("blocks immediate concurrent clicks before React rerenders", async () => {
    let finish!: (value: Payment) => void;
    const save = vi.fn().mockReturnValue(new Promise<Payment>(resolve => { finish = resolve; }));
    const { result } = renderHook(() => usePaymentSubmission(save));
    let first!: Promise<Payment | null>;
    await act(async () => { first = result.current.submit(payment); expect(await result.current.submit(payment)).toBeNull(); });
    expect(save).toHaveBeenCalledOnce(); expect(result.current.saving).toBe(true);
    await act(async () => { finish(saved); await first; });
    expect(result.current.saving).toBe(false);
  });
  it("reuses the UUID after a lost response and permits a new legitimate payment after success", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("Response lost")).mockResolvedValue(saved);
    const { result } = renderHook(() => usePaymentSubmission(save));
    await act(async () => { await expect(result.current.submit(payment)).rejects.toThrow("Response lost"); });
    await act(() => result.current.submit(payment));
    expect(save.mock.calls[0][1]).toBe(save.mock.calls[1][1]);
    await act(() => result.current.submit(payment));
    expect(save.mock.calls[2][1]).not.toBe(save.mock.calls[1][1]);
  });
  it("does not silently retry an uncertain payment with changed financial details", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("Response lost")).mockResolvedValue(saved);
    const { result } = renderHook(() => usePaymentSubmission(save));
    await act(async () => { await expect(result.current.submit(payment)).rejects.toThrow(); });
    await act(async () => { await expect(result.current.submit({ ...payment, amountPaid: 1 })).rejects.toThrow(/previous payment is unconfirmed/); });
    expect(save).toHaveBeenCalledOnce();
    await act(() => result.current.submit(payment));
    expect(save.mock.calls[0][1]).toBe(save.mock.calls[1][1]);
  });
});
