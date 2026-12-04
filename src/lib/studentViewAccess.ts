import type { UserPermissions } from "@/hooks/useAuth";

export function isStudentViewOnly(permissions: UserPermissions) {
  return permissions.canViewStudents &&
    !permissions.canEditStudents &&
    !permissions.canEditFees &&
    !permissions.canCollectFees &&
    !permissions.canViewTeachers &&
    !permissions.canManageRoles;
}
