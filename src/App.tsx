import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { AppLayout } from "@/components/AppLayout";
import Dashboard from "@/pages/Dashboard";
import Students from "@/pages/Students";
import StudentDetail from "@/pages/StudentDetail";
import Payments from "@/pages/Payments";
import Receipts from "@/pages/Receipts";
import Teachers from "@/pages/Teachers";
import TeacherSalaries from "@/pages/TeacherSalaries";
import TeacherAdvances from "@/pages/TeacherAdvances";
import TeacherLoans from "@/pages/TeacherLoans";
import TeacherAttendance from "@/pages/TeacherAttendance";
import TeacherShortHours from "@/pages/TeacherShortHours";
import TeacherDashboard from "@/pages/TeacherDashboard";
import TeacherDetail from "@/pages/TeacherDetail";
import RoleManagement from "@/pages/RoleManagement";
import StudentSettings from "@/pages/StudentSettings";
import StudentLeaving from "@/pages/StudentLeaving";
import PendingFees from "@/pages/PendingFees";
import OutstandingPendingFees from "@/pages/OutstandingPendingFees";
import SubmitPayment from "@/pages/SubmitPayment";
import TeacherSettings from "@/pages/TeacherSettings";
import TeacherSecurityDeposits from "@/pages/TeacherSecurityDeposits";
import PendingSalaries from "@/pages/PendingSalaries";
import LogsSettings from "@/pages/LogsSettings";
import Login from "@/pages/Login";
import NotFound from "./pages/NotFound";
import { ActivityMonitor } from "@/components/ActivityMonitor";
import { lazy, Suspense } from "react";
import { canAccessCashBook } from "@/lib/cashBookAccess";
import { CashBookErrorBoundary } from "@/modules/cashbook/CashBookErrorBoundary";
import { canAccessReportCards } from "@/modules/report-cards/access";
import { ReportErrorBoundary } from "@/modules/report-cards/ReportErrorBoundary";
import { Button } from "@/components/ui/button";

const CashBookPage = lazy(() => import("@/modules/cashbook/CashBookPage"));
const ReportCardsPage = lazy(() => import("@/modules/report-cards/ReportCardsPage"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false },
  },
});

function ProtectedRoutes() {
  const { session, userRole, permissions, loading, permissionError } = useAuth();
  const teachersOnlyAccess =
    permissions.canViewTeachers &&
    permissions.canPaySalaries &&
    !permissions.canViewStudents &&
    !permissions.canManageRoles;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!session) return <Navigate to="/login" replace />;
  if (permissionError) return <AccountAccessNotice message="Your account permissions could not be loaded." detail={permissionError} />;
  if (!userRole) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!permissions.canViewStudents && !permissions.canViewTeachers && !canAccessCashBook(permissions) && !canAccessReportCards(permissions)) {
    return <AccountAccessNotice message="No module access is assigned to this account." detail="Ask an administrator to reapply your access profile. Cashbook-only accounts need the Cash Book permission enabled." />;
  }

  return (
    <AppLayout>
      <ActivityMonitor />
      <Routes>
        <Route
          path="/"
          element={
            permissions.canViewStudents ? (
              <Dashboard />
            ) : permissions.canViewTeachers ? (
              <Navigate to={teachersOnlyAccess ? "/pending-salaries" : "/teacher-dashboard"} replace />
            ) : canAccessCashBook(permissions) ? (
              <Navigate to="/cash-book" replace />
            ) : canAccessReportCards(permissions) ? (
              <Navigate to="/report-cards" replace />
            ) : (
              <NotFound />
            )
          }
        />

        {permissions.canViewStudents && (
          <>
            <Route path="/students" element={<Students />} />
            <Route path="/students/:id" element={<StudentDetail />} />
            <Route path="/pending-fees" element={<PendingFees />} />
            <Route path="/outstanding-pending-fees" element={<OutstandingPendingFees />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/receipts" element={<Receipts />} />
            <Route path="/submit-payment" element={<SubmitPayment />} />
            <Route path="/student-leaving" element={<StudentLeaving />} />
            <Route path="/student-settings" element={<StudentSettings />} />
          </>
        )}

        {permissions.canViewTeachers && (
          <>
            <Route path="/pending-salaries" element={<PendingSalaries />} />
            {!teachersOnlyAccess && (
              <>
                <Route path="/teachers" element={<Teachers />} />
                <Route path="/teachers/:id" element={<TeacherDetail />} />
                <Route path="/teacher-salaries" element={<TeacherSalaries />} />
                <Route path="/teacher-security-deposits" element={<TeacherSecurityDeposits />} />
                <Route path="/teacher-advances" element={<TeacherAdvances />} />
                <Route path="/teacher-loans" element={<TeacherLoans />} />
                <Route path="/teacher-attendance" element={<TeacherAttendance />} />
                <Route path="/teacher-short-hours" element={<TeacherShortHours />} />
                <Route path="/teacher-dashboard" element={<TeacherDashboard />} />
                {permissions.canEditSalaries && <Route path="/teacher-settings" element={<TeacherSettings />} />}
              </>
            )}
          </>
        )}

        {canAccessCashBook(permissions) && <Route path="/cash-book" element={<CashBookErrorBoundary><Suspense fallback={<p className="py-8 text-center text-muted-foreground">Loading Cash Book...</p>}><CashBookPage /></Suspense></CashBookErrorBoundary>} />}
        {canAccessReportCards(permissions) && <Route path="/report-cards" element={<ReportErrorBoundary><Suspense fallback={<p className="py-8 text-center">Loading Report Cards…</p>}><ReportCardsPage /></Suspense></ReportErrorBoundary>} />}
        {permissions.canManageRoles && <Route path="/roles" element={<RoleManagement />} />}
        {permissions.canManageRoles && <Route path="/logs" element={<LogsSettings />} />}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AppLayout>
  );
}

function AccountAccessNotice({ message, detail }: { message: string; detail: string }) {
  const { user, signOut } = useAuth();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-lg space-y-4">
        <h1 className="text-xl font-semibold">Account Access</h1>
        <p className="break-all text-sm text-muted-foreground">{user?.email}</p>
        <div role="alert" className="space-y-2 rounded-md border border-border p-4 text-sm">
          <p className="font-medium">{message}</p><p className="break-words text-muted-foreground">{detail}</p>
        </div>
        <div className="flex gap-2"><Button onClick={() => window.location.reload()}>Reload Access</Button><Button variant="outline" onClick={() => void signOut()}>Sign Out</Button></div>
      </div>
    </div>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/*" element={<ProtectedRoutes />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
