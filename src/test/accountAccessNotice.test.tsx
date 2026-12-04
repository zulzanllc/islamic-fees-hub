import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import App from "@/App";

const mock = vi.hoisted(() => ({ error: null as string | null }));
vi.mock("@/hooks/useAuth", () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({ session: {}, user: { email: "shahrukh.rehman@zulzan.com" }, userRole: "user", loading: false,
    permissionError: mock.error, signOut: vi.fn(), permissions: {
      canViewStudents: false, canEditStudents: false, canEditFees: false, canCollectFees: false,
      canViewTeachers: false, canEditTeachers: false, canEditSalaries: false, canPaySalaries: false,
      canManageRoles: false, canManageCashBook: false,
    },
  }),
}));
afterEach(() => { cleanup(); mock.error = null; });
describe("account access diagnostics", () => {
  it("explains missing module permissions rather than showing a 404", () => {
    window.history.replaceState({}, "", "/"); render(<App />);
    expect(screen.getByRole("alert")).toHaveTextContent("No module access is assigned");
    expect(screen.getByText("shahrukh.rehman@zulzan.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload Access" })).toBeInTheDocument();
  });
  it("reports permission query failures without granting another module", () => {
    mock.error = "Permission lookup failed";
    window.history.replaceState({}, "", "/cash-book"); render(<App />);
    expect(screen.getByRole("alert")).toHaveTextContent("Permission lookup failed");
    expect(screen.queryByText("Cash Book Entries")).not.toBeInTheDocument();
  });
});
