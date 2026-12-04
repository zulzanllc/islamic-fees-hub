import type { UserPermissions } from "@/hooks/useAuth";

export function canAccessCashBook(permissions: Pick<UserPermissions, "canManageRoles" | "canManageCashBook">) {
  return permissions.canManageRoles || permissions.canManageCashBook === true;
}
