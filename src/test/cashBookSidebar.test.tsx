import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({
  signOut: vi.fn(), user: { id: "cash-user", email: "cash@example.com" },
  permissions: {
    canViewStudents: false, canEditStudents: false, canEditFees: false, canCollectFees: false,
    canViewTeachers: false, canEditTeachers: false, canEditSalaries: false, canPaySalaries: false,
    canManageRoles: false, canManageCashBook: true,
  },
}) }));
afterEach(cleanup);
it("shows only the Cash Book module and sign out for a Cashbook-only user", () => {
  render(<MemoryRouter><SidebarProvider><AppSidebar /></SidebarProvider></MemoryRouter>);
  expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/cash-book"]);
  expect(screen.getByRole("button", { name: "Sign Out" })).toBeInTheDocument();
  expect(screen.queryByText("Role Management")).not.toBeInTheDocument();
  expect(screen.queryByText("Students")).not.toBeInTheDocument();
  expect(screen.queryByText("Teachers")).not.toBeInTheDocument();
});
