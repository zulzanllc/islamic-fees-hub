import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import App from "@/App";

const auth = vi.hoisted(() => ({ admin: false, cashbookOnly: false }));
vi.mock("@/hooks/useAuth", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({ session: {}, user: { id: "cashbook-account" }, userRole: "user", loading: false, permissions: {
    canViewStudents: !auth.cashbookOnly, canEditStudents: false, canEditFees: false, canCollectFees: false,
    canViewTeachers: false, canEditTeachers: false, canEditSalaries: false, canPaySalaries: false, canManageRoles: auth.admin,
    canManageCashBook: auth.cashbookOnly,
  } }),
}));
vi.mock("@/components/AppLayout", () => ({ AppLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/ActivityMonitor", () => ({ ActivityMonitor: () => null }));
vi.mock("@/modules/cashbook/CashBookPage", () => ({ default: () => <div>Isolated Cash Book screen</div> }));
vi.mock("@/pages/NotFound", () => ({ default: () => <div>Unavailable screen</div> }));

afterEach(() => { cleanup(); auth.admin = false; auth.cashbookOnly = false; });
describe("independent Cash Book route authorization", () => {
  it("denies student viewers direct route access", () => {
    window.history.replaceState({}, "", "/cash-book"); render(<App />);
    expect(screen.getByText("Unavailable screen")).toBeInTheDocument();
    expect(screen.queryByText("Isolated Cash Book screen")).not.toBeInTheDocument();
  });
  it("opens the lazy Cash Book module for portal administrators", async () => {
    auth.admin = true;
    window.history.replaceState({}, "", "/cash-book"); render(<App />);
    expect(await screen.findByText("Isolated Cash Book screen")).toBeInTheDocument();
  });

  it("sends Cashbook-only users to Cash Book after login", async () => {
    auth.cashbookOnly = true;
    window.history.replaceState({}, "", "/"); render(<App />);
    expect(await screen.findByText("Isolated Cash Book screen")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/cash-book");
  });

  it.each(["/students", "/students/s1", "/payments", "/pending-fees", "/outstanding-pending-fees", "/submit-payment", "/receipts", "/student-leaving", "/student-settings", "/teachers", "/teacher-dashboard", "/pending-salaries", "/teacher-salaries", "/teacher-settings", "/roles", "/logs"])("denies Cashbook-only users access to %s", (path) => {
    auth.cashbookOnly = true;
    window.history.replaceState({}, "", path); render(<App />);
    expect(screen.getByText("Unavailable screen")).toBeInTheDocument();
  });
});
