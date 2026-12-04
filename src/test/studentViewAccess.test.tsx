import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { UserPermissions } from "@/hooks/useAuth";
import App from "@/App";

const auth = vi.hoisted(() => ({
  permissions: {
    canViewStudents: true, canEditStudents: false, canEditFees: false, canCollectFees: false,
    canViewTeachers: false, canEditTeachers: false, canEditSalaries: false, canPaySalaries: false, canManageRoles: false,
  },
}));
vi.mock("@/hooks/useAuth", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({ session: {}, user: { id: "viewer" }, userRole: "user", loading: false, permissions: auth.permissions }),
}));
vi.mock("@/components/AppLayout", () => ({ AppLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/ActivityMonitor", () => ({ ActivityMonitor: () => null }));
vi.mock("@/pages/Students", () => ({ default: () => <div>Student list screen</div> }));
vi.mock("@/pages/StudentDetail", () => ({ default: () => <div>Student details screen</div> }));
vi.mock("@/pages/NotFound", () => ({ default: () => <div>Unavailable screen</div> }));
vi.mock("@/pages/Payments", () => ({ default: () => <div>Payment screen</div> }));
vi.mock("@/pages/Dashboard", () => ({ default: () => <div>Dashboard screen</div> }));
vi.mock("@/pages/Receipts", () => ({ default: () => <div>Receipts screen</div> }));
vi.mock("@/pages/SubmitPayment", () => ({ default: () => <div>Submissions screen</div> }));
vi.mock("@/pages/PendingFees", () => ({ default: () => <div>Pending fees screen</div> }));
vi.mock("@/pages/OutstandingPendingFees", () => ({ default: () => <div>Outstanding fees screen</div> }));
vi.mock("@/pages/StudentSettings", () => ({ default: () => <div>Settings screen</div> }));
vi.mock("@/pages/StudentLeaving", () => ({ default: () => <div>Leaving screen</div> }));

const viewerPermissions: UserPermissions = { ...auth.permissions };
afterEach(() => { cleanup(); auth.permissions = { ...viewerPermissions }; });

describe("student view only route access", () => {
  it("opens the student dashboard after sign-in", async () => {
    window.history.replaceState({}, "", "/");
    render(<App />);
    expect(await screen.findByText("Dashboard screen")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("allows individual student details", () => {
    window.history.replaceState({}, "", "/students/student-1");
    render(<App />);
    expect(screen.getByText("Student details screen")).toBeInTheDocument();
  });

  it.each([
    ["/students", "Student list screen"], ["/payments", "Payment screen"], ["/receipts", "Receipts screen"],
    ["/submit-payment", "Submissions screen"], ["/pending-fees", "Pending fees screen"],
    ["/outstanding-pending-fees", "Outstanding fees screen"], ["/student-settings", "Settings screen"],
    ["/student-leaving", "Leaving screen"],
  ])("allows view access to %s", (path, text) => {
    window.history.replaceState({}, "", path);
    render(<App />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each(["/teachers", "/teacher-dashboard", "/roles", "/logs"])("blocks direct access to %s", (path) => {
    window.history.replaceState({}, "", path);
    render(<App />);
    expect(screen.getByText("Unavailable screen")).toBeInTheDocument();
  });

  it("preserves payment-page access for existing student collectors", () => {
    auth.permissions = { ...viewerPermissions, canEditStudents: true, canCollectFees: true };
    window.history.replaceState({}, "", "/payments");
    render(<App />);
    expect(screen.getByText("Payment screen")).toBeInTheDocument();
  });
});
