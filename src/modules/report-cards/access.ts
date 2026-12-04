import type { UserPermissions } from "@/hooks/useAuth";
export function canAccessReportCards(permissions: UserPermissions) {
    return Boolean(permissions.canViewReportCards || permissions.canEditReportCards || permissions.canPublishReportCards || permissions.canManageReportSettings);
}
