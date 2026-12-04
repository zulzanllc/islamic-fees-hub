import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/hooks/useAuth";

const mock = vi.hoisted(() => ({ fail: false, role: "user", cashbook: true }));
vi.mock("@/lib/appLogger", () => ({ writeAppLog: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: {
    getSession: async () => ({ data: { session: { user: { id: "cash-user", email: "cash@example.com" } } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
  },
  from: () => {
    const query = {
      select: () => query, eq: () => query,
      order: async () => ({ data: [{ role: mock.role }], error: null }),
      maybeSingle: async () => ({ data: mock.fail ? null : {
        can_manage_cashbook: mock.cashbook, can_manage_roles: false,
        can_view_students: false, can_edit_students: false, can_edit_fees: false,
        can_view_teachers: false, can_edit_teachers: false, can_edit_salaries: false,
      }, error: mock.fail ? { message: "Permission lookup failed" } : null }),
    };
    return query;
  },
} }));

function Permissions() {
  const auth = useAuth();
  if (auth.loading) return <p>Loading permissions</p>;
  return <output data-testid="permissions">{JSON.stringify(auth.permissions)}</output>;
}

beforeEach(() => { mock.fail = false; mock.role = "user"; mock.cashbook = true; });
afterEach(cleanup);
describe("Cash Book authentication permission mapping", () => {
  it("loads Cashbook-only access without inferring student or salary privileges", async () => {
    render(<AuthProvider><Permissions /></AuthProvider>);
    const permissions = JSON.parse((await screen.findByTestId("permissions")).textContent!);
    expect(permissions).toMatchObject({ canManageCashBook: true, canManageRoles: false, canViewStudents: false, canEditStudents: false, canCollectFees: false, canViewTeachers: false, canPaySalaries: false });
  });

  it("does not fall back to student editing when the permissions lookup fails", async () => {
    mock.fail = true;
    render(<AuthProvider><Permissions /></AuthProvider>);
    const permissions = JSON.parse((await screen.findByTestId("permissions")).textContent!);
    expect(Object.values(permissions).every((value) => value === false)).toBe(true);
  });

  it("preserves full Cash Book access for existing administrators", async () => {
    mock.role = "admin"; mock.cashbook = false;
    render(<AuthProvider><Permissions /></AuthProvider>);
    const permissions = JSON.parse((await screen.findByTestId("permissions")).textContent!);
    expect(permissions).toMatchObject({ canManageCashBook: true, canManageRoles: true, canViewStudents: true, canViewTeachers: true });
  });
});
