import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { writeAppLog } from "@/lib/appLogger";

const mocks = vi.hoisted(() => ({
  listener: undefined as undefined | ((event: string, session: unknown) => void),
  sessionRead: vi.fn(), permissionRead: vi.fn(),
}));
vi.mock("@/lib/appLogger", () => ({ writeAppLog: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: {
    getSession: () => mocks.sessionRead(),
    onAuthStateChange: (listener: typeof mocks.listener) => { mocks.listener = listener; return { data: { subscription: { unsubscribe: vi.fn() } } }; },
  },
  from: () => {
    const query = { select: () => query, eq: () => query, order: async () => ({ data: [{ role: "user" }], error: null }), maybeSingle: () => mocks.permissionRead() };
    return query;
  },
} }));

const session = { user: { id: "cash-user", email: "shahrukh.rehman@zulzan.com" } };
const permissions = { data: { can_manage_cashbook: true, can_manage_roles: false,
  can_view_students: false, can_edit_students: false, can_edit_fees: false,
  can_view_teachers: false, can_edit_teachers: false, can_edit_salaries: false,
}, error: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function Status() {
  const auth = useAuth();
  if (auth.loading) return <p>Loading access</p>;
  if (!auth.session) return <p>Signed out</p>;
  if (auth.permissionError) return <p>Permission error: {auth.permissionError}</p>;
  return <><p>{auth.permissions.canManageCashBook ? "Cash Book ready" : "Access unavailable"}</p><input aria-label="Unsaved draft" /></>;
}

beforeEach(() => { vi.clearAllMocks(); mocks.sessionRead.mockResolvedValue({ data: { session: null } }); mocks.permissionRead.mockResolvedValue(permissions); });
afterEach(cleanup);

describe("permission loading after login", () => {
  it.each(["SIGNED_IN", "TOKEN_REFRESHED"])("retains the current page and draft during same-user %s", async (event) => {
    render(<AuthProvider><Status /></AuthProvider>);
    await screen.findByText("Signed out");
    act(() => mocks.listener!("SIGNED_IN", session));
    await screen.findByText("Cash Book ready");
    fireEvent.change(screen.getByLabelText("Unsaved draft"), { target: { value: "Work in progress" } });
    const pending = deferred<typeof permissions>();
    mocks.permissionRead.mockReturnValue(pending.promise);
    act(() => mocks.listener!(event, { ...session, access_token: "refreshed-token" }));
    await waitFor(() => expect(mocks.permissionRead).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Loading access")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Unsaved draft")).toHaveValue("Work in progress");
    await act(async () => pending.resolve(permissions));
    expect(screen.getByLabelText("Unsaved draft")).toHaveValue("Work in progress");
    expect(writeAppLog).toHaveBeenCalledTimes(1);
  });

  it("still blocks the previous account's screen when the signed-in user changes", async () => {
    render(<AuthProvider><Status /></AuthProvider>);
    await screen.findByText("Signed out");
    act(() => mocks.listener!("SIGNED_IN", session));
    await screen.findByText("Cash Book ready");
    const pending = deferred<typeof permissions>();
    mocks.permissionRead.mockReturnValue(pending.promise);
    act(() => mocks.listener!("SIGNED_IN", { user: { id: "different-user" } }));
    expect(screen.getByText("Loading access")).toBeInTheDocument();
    expect(screen.queryByLabelText("Unsaved draft")).not.toBeInTheDocument();
    await act(async () => pending.resolve(permissions));
    await screen.findByText("Cash Book ready");
  });
  it("defers sign-in logging and recovers from an aborted permission read", async () => {
    mocks.permissionRead.mockResolvedValueOnce({
      data: null,
      error: { message: "AbortError: signal is aborted without reason" },
    });
    render(<AuthProvider><Status /></AuthProvider>);
    await screen.findByText("Signed out");
    act(() => {
      mocks.listener!("SIGNED_IN", session);
      expect(writeAppLog).not.toHaveBeenCalled();
    });

    await waitFor(() => expect(mocks.permissionRead).toHaveBeenCalledTimes(1));
    expect(screen.getByText("Loading access")).toBeInTheDocument();
    expect(await screen.findByText("Cash Book ready")).toBeInTheDocument();
    expect(mocks.permissionRead).toHaveBeenCalledTimes(2);
    expect(writeAppLog).toHaveBeenCalledWith(expect.objectContaining({ action: "sign_in" }));
  });

  it("does not render unavailable routes while the new session's permissions are pending", async () => {
    const pending = deferred<typeof permissions>(); mocks.permissionRead.mockReturnValue(pending.promise);
    render(<AuthProvider><Status /></AuthProvider>);
    await screen.findByText("Signed out");
    act(() => mocks.listener!("SIGNED_IN", session));
    expect(screen.getByText("Loading access")).toBeInTheDocument();
    await waitFor(() => expect(mocks.permissionRead).toHaveBeenCalled());
    expect(screen.queryByText("Access unavailable")).not.toBeInTheDocument();
    await act(async () => pending.resolve(permissions));
    expect(await screen.findByText("Cash Book ready")).toBeInTheDocument();
  });

  it("ignores a late initial session result after a newer sign-in", async () => {
    const initial = deferred<{ data: { session: null } }>(); mocks.sessionRead.mockReturnValue(initial.promise);
    render(<AuthProvider><Status /></AuthProvider>);
    act(() => mocks.listener!("SIGNED_IN", session));
    await screen.findByText("Cash Book ready");
    await act(async () => initial.resolve({ data: { session: null } }));
    expect(screen.getByText("Cash Book ready")).toBeInTheDocument();
  });

  it("does not restore permissions from an older request after sign-out", async () => {
    const pending = deferred<typeof permissions>(); mocks.permissionRead.mockReturnValue(pending.promise);
    render(<AuthProvider><Status /></AuthProvider>);
    await screen.findByText("Signed out");
    act(() => mocks.listener!("SIGNED_IN", session));
    await waitFor(() => expect(mocks.permissionRead).toHaveBeenCalled());
    act(() => mocks.listener!("SIGNED_OUT", null));
    await act(async () => pending.resolve(permissions));
    expect(screen.getByText("Signed out")).toBeInTheDocument();
    expect(screen.queryByText("Cash Book ready")).not.toBeInTheDocument();
  });
});
