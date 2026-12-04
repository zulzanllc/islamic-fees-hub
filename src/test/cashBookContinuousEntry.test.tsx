import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CashBookPage from "@/modules/cashbook/CashBookPage";
import type { CashBookData, TransactionInput } from "@/modules/cashbook/types";

const mocks = vi.hoisted(() => ({ data: {} as CashBookData, load: vi.fn(), save: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "staff" }, permissions: { canManageCashBook: true } }) }));
vi.mock("@/modules/cashbook/repository", () => ({
  loadCashBook: () => mocks.load(), saveCashBookTransaction: (...args: unknown[]) => mocks.save(...args),
  addCashBookOption: vi.fn(), deleteCashBookRecord: vi.fn(), saveCashBookCustomer: vi.fn(), saveCashBookSettings: vi.fn(),
}));
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><TooltipProvider><CashBookPage /></TooltipProvider></QueryClientProvider>);
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.data = {
    customers: [], transactions: [],
    categories: [{ id: "category", name: "Sales", created_at: "2026-01-01" }],
    paymentModes: [{ id: "mode", name: "Cash", created_at: "2026-01-01" }],
    settings: { id: 1, business_name: "School", currency: "PKR", updated_at: "2026-01-01" },
  } as CashBookData;
  mocks.load.mockImplementation(async () => structuredClone(mocks.data));
  mocks.save.mockImplementation(async (input: TransactionInput) => {
    mocks.data.transactions.push({ ...input, id: crypto.randomUUID(), created_at: "2026-01-01", updated_at: "2026-01-01" });
  });
});
afterEach(cleanup);
describe("Continuous Cash Book entry with real query invalidation", () => {
  it("accepts the next entry before the previous background refresh finishes", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "New Entry" }));
    let finish!: (data: CashBookData) => void;
    mocks.load.mockReturnValueOnce(new Promise<CashBookData>(resolve => { finish = resolve; }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Remarks"), { target: { value: "Batch first" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));
    await waitFor(() => expect(screen.getByLabelText("Amount")).toHaveValue(""));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Entry" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "200" } });
    fireEvent.change(screen.getByLabelText("Remarks"), { target: { value: "Batch second" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));
    await waitFor(() => expect(screen.getByLabelText("Amount")).toHaveValue(""));
    await act(async () => finish(structuredClone(mocks.data)));
    expect(mocks.save.mock.calls.map(call => call[0].amount)).toEqual([100, 200]);
    expect(screen.getByText("Batch first")).toBeInTheDocument();
    expect(screen.getByText("Batch second")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("retains the popup and next draft when a background refresh fails", async () => {
    open();fireEvent.click(await screen.findByRole("button", { name: "New Entry" }));
    mocks.load.mockRejectedValueOnce(new Error("Refresh connection failed"));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));
    await waitFor(() => expect(screen.getByLabelText("Amount")).toHaveValue(""));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "300" } });
    expect(await screen.findByText(/Cash Book data could not be refreshed/)).toBeInTheDocument();
    expect(screen.getByLabelText("Amount")).toHaveValue("300");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mocks.save).toHaveBeenCalledOnce();
  });

  it("retains entered values when saving fails", async () => {
    open();fireEvent.click(await screen.findByRole("button", { name: "New Entry" }));
    mocks.save.mockRejectedValueOnce(new Error("Save connection failed"));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "175" } });
    fireEvent.change(screen.getByLabelText("Remarks"), { target: { value: "Keep this draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole("button", { name: "Save Entry" })).toBeEnabled());
    expect(screen.getByLabelText("Amount")).toHaveValue("175");
    expect(screen.getByLabelText("Remarks")).toHaveValue("Keep this draft");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(mocks.load).toHaveBeenCalledOnce();
  });

  it("blocks overlapping submissions while the first entry is saving", async () => {
    open();fireEvent.click(await screen.findByRole("button", { name: "New Entry" }));
    let finish!: () => void;
    mocks.save.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Entry" }));
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
    await act(async () => finish());
    await waitFor(() => expect(screen.getByLabelText("Amount")).toHaveValue(""));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
