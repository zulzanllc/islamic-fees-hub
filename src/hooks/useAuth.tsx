import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { writeAppLog } from "@/lib/appLogger";

export interface UserPermissions {
  canViewReportCards?: boolean;
  canEditReportCards?: boolean;
  canPublishReportCards?: boolean;
  canManageReportSettings?: boolean;
  canViewStudents: boolean;
  canEditStudents: boolean;
  canEditFees: boolean;
  canCollectFees: boolean;
  canViewTeachers: boolean;
  canEditTeachers: boolean;
  canEditSalaries: boolean;
  canPaySalaries: boolean;
  canManageRoles: boolean;
  canManageCashBook?: boolean;
}

interface AuthContextType {
  session: Session | null;
  user: User | null;
  isAdmin: boolean;
  userRole: "admin" | "manager" | "user" | null;
  permissions: UserPermissions;
  loading: boolean;
  permissionError?: string | null;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const emptyPermissions: UserPermissions = {
  canViewStudents: false,
  canEditStudents: false,
  canEditFees: false,
  canCollectFees: false,
  canViewTeachers: false,
  canEditTeachers: false,
  canEditSalaries: false,
  canPaySalaries: false,
  canManageRoles: false,
  canManageCashBook: false,
};

const permissionsFromRole = (role: "admin" | "manager" | "user" | null): UserPermissions => {
  if (role === "admin") {
    return {
      canViewStudents: true,
      canEditStudents: true,
      canEditFees: true,
      canCollectFees: true,
      canViewTeachers: true,
      canEditTeachers: true,
      canEditSalaries: true,
      canPaySalaries: true,
      canManageRoles: true,
      canManageCashBook: true,
      canViewReportCards: true,
      canEditReportCards: true,
      canPublishReportCards: true,
      canManageReportSettings: true,
    };
  }
  if (role === "manager") {
    return {
      canViewStudents: true,
      canEditStudents: false,
      canEditFees: false,
      canCollectFees: false,
      canViewTeachers: true,
      canEditTeachers: false,
      canEditSalaries: false,
      canPaySalaries: false,
      canManageRoles: false,
    };
  }
  return {
    canViewStudents: true,
    canEditStudents: true,
    canEditFees: false,
    canCollectFees: true,
    canViewTeachers: false,
    canEditTeachers: false,
    canEditSalaries: false,
    canPaySalaries: false,
    canManageRoles: false,
  };
};

const normalizePermissions = (permissions: UserPermissions): UserPermissions => {
  const canManageBoth =
    permissions.canViewStudents &&
    permissions.canEditStudents &&
    permissions.canViewTeachers &&
    permissions.canEditTeachers;

  return {
    ...permissions,
    canManageCashBook: permissions.canManageRoles || permissions.canManageCashBook === true,
    canEditFees: permissions.canManageRoles || (canManageBoth && permissions.canEditFees),
    canEditSalaries: permissions.canManageRoles || (canManageBoth && permissions.canEditSalaries),
    canCollectFees:
      permissions.canManageRoles ||
      (canManageBoth && permissions.canEditFees) ||
      (permissions.canViewStudents && permissions.canEditStudents && !permissions.canViewTeachers),
    canPaySalaries:
      permissions.canManageRoles ||
      (canManageBoth && permissions.canEditSalaries) ||
      (permissions.canViewTeachers && permissions.canEditTeachers && !permissions.canViewStudents),
  };
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [userRole, setUserRole] = useState<"admin" | "manager" | "user" | null>(null);
  const [permissions, setPermissions] = useState<UserPermissions>(emptyPermissions);
  const [loading, setLoading] = useState(true);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    let accessRequest = 0;
    let authEventSeen = false;
    let accessUserId: string | null = null;

    const checkUserRole = async (userId: string, request: number, retry = true) => {
      const isCurrent = () => isMounted && request === accessRequest;
      let retryScheduled = false;
      try {
        const { data, error: roleError } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", userId)
          .order("role");
        if (roleError) throw roleError;
        if (!isCurrent()) return;
        if (data && data.length > 0) {
          const roles = data.map((r) => r.role);
          const nextRole = roles.includes("admin") ? "admin" : roles.includes("manager") ? "manager" : "user";
          const nextIsAdmin = roles.includes("admin");
          const { data: permissionData, error: permissionError } = await supabase
            .from("user_permissions")
            .select("*")
            .eq("user_id", userId)
            .maybeSingle();
          if (permissionError) throw permissionError;

          if (!isCurrent()) return;
          setIsAdmin(nextIsAdmin);
          setUserRole(nextRole);
          if (nextIsAdmin) {
            setPermissions(permissionsFromRole("admin"));
          } else if (permissionData) {
            setPermissions(normalizePermissions({
              canViewStudents: permissionData.can_view_students,
              canEditStudents: permissionData.can_edit_students,
              canEditFees: permissionData.can_edit_fees ?? permissionData.can_edit_students,
              canCollectFees: false,
              canViewTeachers: permissionData.can_view_teachers,
              canEditTeachers: permissionData.can_edit_teachers,
              canEditSalaries: permissionData.can_edit_salaries ?? permissionData.can_edit_teachers,
              canPaySalaries: false,
              canManageRoles: permissionData.can_manage_roles,
              canManageCashBook: permissionData.can_manage_cashbook ?? false,
              canViewReportCards: (permissionData as any).can_view_report_cards ?? false,
              canEditReportCards: (permissionData as any).can_edit_report_cards ?? false,
              canPublishReportCards: (permissionData as any).can_publish_report_cards ?? false,
              canManageReportSettings: (permissionData as any).can_manage_report_settings ?? false,
            }));
          } else {
            setPermissions(permissionsFromRole(nextRole));
          }
        } else if (isCurrent()) {
          setIsAdmin(false);
          setUserRole("user");
          setPermissions(permissionsFromRole("user"));
        }
        if (isCurrent()) setPermissionError(null);
      } catch (error) {
        if (isCurrent()) {
          const message = error && typeof error === "object" && "message" in error
            ? String(error.message) : "Could not load account permissions.";
          // PostgREST can return an AbortError as a message instead of throwing it.
          const aborted = (error && typeof error === "object" && "name" in error && error.name === "AbortError")
            || /^AbortError\b/.test(message);
          if (retry && aborted) {
            retryScheduled = true;
            setTimeout(() => {
              if (isCurrent()) void checkUserRole(userId, request, false);
            }, 300);
            return;
          }
          setIsAdmin(false);
          setUserRole("user");
          setPermissions(emptyPermissions);
          setPermissionError(message);
        }
      } finally {
        if (!retryScheduled && isCurrent()) setLoading(false);
      }
    };

    // Hold protected routes until the latest session's permissions are resolved.
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!isMounted) return;
        authEventSeen = true;
        const nextUserId = session?.user.id ?? null;
        const sameUser = nextUserId !== null && nextUserId === accessUserId;
        accessUserId = nextUserId;
        const request = ++accessRequest;
        setSession(session);
        setUser(session?.user ?? null);
        // Focus and token-refresh events for this user must not unmount active pages.
        // Refresh permissions in the background while retaining the current screen.
        if (!sameUser) {
          setPermissionError(null);
          setPermissions(emptyPermissions);
          setUserRole(null);
          setIsAdmin(false);
          setLoading(Boolean(session?.user));
        }

        // Logging also calls Supabase Auth, so start it after the auth callback returns.
        setTimeout(() => {
          if (event === "SIGNED_IN" && session?.user && !sameUser) {
            void writeAppLog({
              source: "auth",
              action: "sign_in",
              entityType: "auth_user",
              entityId: session.user.id,
              actorEmail: session.user.email ?? null,
              message: "User signed in",
            });
          }

          if (event === "SIGNED_OUT") {
            void writeAppLog({
              source: "auth",
              action: "sign_out",
              entityType: "auth_user",
              message: "User signed out",
            });
          }

          if (session?.user && isMounted && request === accessRequest) {
            void checkUserRole(session.user.id, request);
          }
        }, 0);
      }
    );

    // A newer auth event takes precedence over a late initial session response.
    const initializeAuth = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!isMounted || authEventSeen) return;

        setSession(session);
        setUser(session?.user ?? null);
        accessUserId = session?.user.id ?? null;

        if (session?.user) {
          await checkUserRole(session.user.id, ++accessRequest);
        } else {
          setUserRole(null);
          setPermissions(emptyPermissions);
          setLoading(false);
        }
      } catch {
        if (isMounted && !authEventSeen) {
          setPermissionError("Could not read your sign-in session. Please reload and try again.");
          setLoading(false);
        }
      }
    };

    initializeAuth();

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      void writeAppLog({
        source: "auth",
        severity: "warning",
        action: "sign_in_failed",
        entityType: "auth_user",
        actorEmail: email,
        message: error.message,
      });
    }
    return { error: error?.message ?? null };
  };



  const signOut = async () => {
    void writeAppLog({
      source: "auth",
      action: "sign_out_requested",
      entityType: "auth_user",
      entityId: user?.id ?? null,
      actorEmail: user?.email ?? null,
      message: "User requested sign out",
    });
    await supabase.auth.signOut();
    setIsAdmin(false);
    setUserRole(null);
    setPermissions(emptyPermissions);
    setPermissionError(null);
  };

  return (
    <AuthContext.Provider value={{ session, user, isAdmin, userRole, permissions, loading, permissionError, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
