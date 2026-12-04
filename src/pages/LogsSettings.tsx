import { formatPortalDateTime } from "@/lib/formatDate";
import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { FileClock, RefreshCw, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useAppLogs, useAppLogSettings } from "@/hooks/useAppLogs";
import { useAuth } from "@/hooks/useAuth";
import { useStudents, usePayments, useStudentPaymentSubmissions } from "@/store/useStore";
import { useTeachers, useTeacherLoans, useTeacherSalaries, useTeacherAttendance, useTeacherShortHours } from "@/store/useTeacherStore";
import { useTeacherAdvances } from "@/store/useTeacherAdvances";
import { useTeacherBonuses } from "@/store/useTeacherBonuses";
import { writeAppLog, type AppLogEntry } from "@/lib/appLogger";
import { formatPKR } from "@/lib/currency";
import { toast } from "sonner";

const entityLabels: Record<string, string> = {
  app_log_settings: "Log Settings",
  auth_user: "User Account",
  class: "Class",
  fee_structure: "Fee Structure",
  payment: "Student Payment",
  route: "Page",
  student: "Student",
  student_payment_submission: "Submitted Payment",
  teacher: "Teacher",
  teacher_advance: "Advance Salary",
  teacher_attendance: "Teacher Attendance",
  teacher_bonus: "Teacher Bonus",
  teacher_loan: "Teacher Loan",
  teacher_salary: "Teacher Salary",
  teacher_salary_settings: "Salary Settings",
  teacher_short_hours: "Short Hours",
};

function humanize(value: string | null | undefined) {
  if (!value) return "";
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function detailString(log: AppLogEntry, key: string) {
  const value = log.details?.[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function detailNumber(log: AppLogEntry, keys: string[]) {
  for (const key of keys) {
    const value = log.details?.[key];
    const numberValue = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (Number.isFinite(numberValue)) return numberValue;
  }
  return null;
}

function getLogType(log: AppLogEntry) {
  if (log.source === "navigation" || log.entityType === "route" || log.action === "route_view") {
    return "route";
  }
  if (["sign_in", "sign_in_failed", "sign_out", "sign_out_requested"].includes(log.action)) {
    return "sign_in";
  }
  if (log.entityType === "teacher_salary" || log.action.startsWith("teacher_salary_")) {
    return "teacher_payment";
  }
  if (
    log.entityType === "payment" ||
    log.entityType === "student_payment_submission" ||
    log.action.startsWith("payment_")
  ) {
    return "student_payment";
  }
  return "other";
}

export default function LogsSettings() {
  const { logs, loading, fetchLogs } = useAppLogs();
  const { settings, loading: settingsLoading, updateSettings } = useAppLogSettings();
  const { user } = useAuth();
  const { students } = useStudents();
  const { payments } = usePayments();
  const { submissions } = useStudentPaymentSubmissions();
  const { teachers } = useTeachers();
  const { loans } = useTeacherLoans();
  const { salaries } = useTeacherSalaries();
  const { attendance } = useTeacherAttendance();
  const { shortHours } = useTeacherShortHours();
  const { advances } = useTeacherAdvances();
  const { bonuses } = useTeacherBonuses();
  const [retentionDays, setRetentionDays] = useState(String(settings.retentionDays));
  const [saving, setSaving] = useState(false);
  const [sourceFilter, setSourceFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [logTypeFilter, setLogTypeFilter] = useState("all");
  const [search, setSearch] = useState("");

  const lookups = useMemo(() => {
    const studentById = new Map(students.map((student) => [student.id, student]));
    const teacherById = new Map(teachers.map((teacher) => [teacher.id, teacher]));
    const paymentById = new Map(payments.map((payment) => [payment.id, payment]));
    const submissionById = new Map(submissions.map((submission) => [submission.id, submission]));
    const loanById = new Map(loans.map((loan) => [loan.id, loan]));
    const salaryById = new Map(salaries.map((salary) => [salary.id, salary]));
    const attendanceById = new Map(attendance.map((entry) => [entry.id, entry]));
    const shortHoursById = new Map(shortHours.map((entry) => [entry.id, entry]));
    const advanceById = new Map(advances.map((advance) => [advance.id, advance]));
    const bonusById = new Map(bonuses.map((bonus) => [bonus.id, bonus]));

    const resolveStudentName = (log: AppLogEntry) => {
      const payment = log.entityType === "payment" && log.entityId ? paymentById.get(log.entityId) : undefined;
      const studentId =
        detailString(log, "studentId") ||
        payment?.studentId ||
        (log.entityType === "student" ? log.entityId : null);
      return studentId ? studentById.get(studentId)?.name ?? null : null;
    };

    const resolveTeacherName = (log: AppLogEntry) => {
      const loan = log.entityType === "teacher_loan" && log.entityId ? loanById.get(log.entityId) : undefined;
      const salary = log.entityType === "teacher_salary" && log.entityId ? salaryById.get(log.entityId) : undefined;
      const attendanceEntry = log.entityType === "teacher_attendance" && log.entityId ? attendanceById.get(log.entityId) : undefined;
      const shortHoursEntry = log.entityType === "teacher_short_hours" && log.entityId ? shortHoursById.get(log.entityId) : undefined;
      const advance = log.entityType === "teacher_advance" && log.entityId ? advanceById.get(log.entityId) : undefined;
      const bonus = log.entityType === "teacher_bonus" && log.entityId ? bonusById.get(log.entityId) : undefined;
      const teacherId =
        detailString(log, "teacherId") ||
        loan?.teacherId ||
        salary?.teacherId ||
        attendanceEntry?.teacherId ||
        shortHoursEntry?.teacherId ||
        advance?.teacherId ||
        bonus?.teacherId ||
        (log.entityType === "teacher" || log.entityType?.startsWith("teacher_") ? log.entityId : null);
      return teacherId ? teacherById.get(teacherId)?.name ?? null : null;
    };

    const resolveAmount = (log: AppLogEntry) => {
      if (log.entityType === "payment") {
        const payment = log.entityId ? paymentById.get(log.entityId) : undefined;
        return payment ? payment.amountPaid + (payment.pendingFeePaid ?? 0) : detailNumber(log, ["amountPaid"]);
      }
      if (log.entityType === "student_payment_submission") {
        const submission = log.entityId ? submissionById.get(log.entityId) : undefined;
        return submission?.amountSubmitted ?? detailNumber(log, ["amountSubmitted"]);
      }
      if (log.entityType === "teacher_loan") {
        const loan = log.entityId ? loanById.get(log.entityId) : undefined;
        return loan?.amount ?? detailNumber(log, ["amount"]);
      }
      if (log.entityType === "teacher_salary") {
        const salary = log.entityId ? salaryById.get(log.entityId) : undefined;
        return salary?.netPaid ?? detailNumber(log, ["netPaid"]);
      }
      return detailNumber(log, ["amount", "netPaid", "monthlyFee", "deductionAmount"]);
    };

    return { resolveStudentName, resolveTeacherName, resolveAmount };
  }, [students, teachers, payments, submissions, loans, salaries, attendance, shortHours, advances, bonuses]);

  const displayLogs = useMemo(() => logs.map((log) => {
    const entityLabel = entityLabels[log.entityType ?? ""] ?? humanize(log.entityType) ?? "System";
    const studentName = lookups.resolveStudentName(log);
    const teacherName = lookups.resolveTeacherName(log);
    const relatedName = studentName || teacherName;
    const amount = lookups.resolveAmount(log);
    const month = detailString(log, "month") || detailString(log, "feeMonth");
    const entityDisplay = log.entityType ? [entityLabel, relatedName].filter(Boolean).join(" - ") : "System";
    const messageParts = [entityLabel || humanize(log.action)];

    if (relatedName) messageParts.push(relatedName);
    if (amount !== null) messageParts.push(`Amount: ${formatPKR(amount)}`);
    if (month) messageParts.push(`Month: ${month}`);
    if (!relatedName && amount === null && !month) messageParts.push(log.message);

    return {
      ...log,
      actionDisplay: humanize(log.action),
      entityDisplay,
      messageDisplay: messageParts.filter(Boolean).join(" - "),
      logType: getLogType(log),
    };
  }), [logs, lookups]);

  useEffect(() => {
    setRetentionDays(String(settings.retentionDays));
  }, [settings.retentionDays]);

  const filteredLogs = useMemo(() => {
    const query = search.trim().toLowerCase();
    return displayLogs.filter((log) => {
      if (sourceFilter !== "all" && log.source !== sourceFilter) return false;
      if (severityFilter !== "all" && log.severity !== severityFilter) return false;
      if (logTypeFilter !== "all" && log.logType !== logTypeFilter) return false;
      if (!query) return true;
      return (
        log.messageDisplay.toLowerCase().includes(query) ||
        log.entityDisplay.toLowerCase().includes(query) ||
        log.actionDisplay.toLowerCase().includes(query) ||
        (log.actorEmail ?? "").toLowerCase().includes(query) ||
        (log.entityType ?? "").toLowerCase().includes(query) ||
        (log.action ?? "").toLowerCase().includes(query)
      );
    });
  }, [displayLogs, search, severityFilter, sourceFilter, logTypeFilter]);

  const handleSave = async () => {
    const nextRetention = Number(retentionDays);
    if (!Number.isFinite(nextRetention) || nextRetention < 1) {
      toast.error("Retention days must be at least 1");
      return;
    }

    setSaving(true);
    const error = await updateSettings(nextRetention, user?.id ?? null);
    setSaving(false);

    if (error) {
      toast.error("Failed to update log settings");
      return;
    }

    await writeAppLog({
      source: "admin",
      action: "log_settings_updated",
      entityType: "app_log_settings",
      entityId: "1",
      message: `Updated log retention to ${nextRetention} days`,
      details: { retentionDays: nextRetention },
    });
    toast.success("Log retention updated");
    fetchLogs();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <FileClock className="h-6 w-6" /> Logs Settings
          </h1>
          <p className="text-sm text-muted-foreground">
            Review audit logs and control how long they stay in the system.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => fetchLogs()}>
          <RefreshCw className="h-4 w-4 mr-1" /> Refresh
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Retention</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-sm space-y-2">
            <Label>Retention Days</Label>
            <Input
              type="number"
              min={1}
              value={retentionDays}
              onChange={(event) => setRetentionDays(event.target.value)}
              disabled={settingsLoading || saving}
            />
            <p className="text-sm text-muted-foreground">
              Logs older than this will be cleared automatically during app activity.
            </p>
          </div>
          <Button onClick={handleSave} disabled={settingsLoading || saving}>
            <Save className="h-4 w-4 mr-1" />
            {saving ? "Saving..." : "Save Settings"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Activity Log</CardTitle>
          <div className="flex flex-wrap gap-3 mt-3">
            <Input
              className="max-w-xs"
              placeholder="Search message, email, action..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Select value={sourceFilter} onValueChange={setSourceFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="All Sources" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sources</SelectItem>
                <SelectItem value="user">User</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="auth">Auth</SelectItem>
                <SelectItem value="navigation">Navigation</SelectItem>
                <SelectItem value="system">System</SelectItem>
                <SelectItem value="error">Error</SelectItem>
              </SelectContent>
            </Select>
            <Select value={logTypeFilter} onValueChange={setLogTypeFilter}>
              <SelectTrigger className="w-[190px]">
                <SelectValue placeholder="All Log Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Log Types</SelectItem>
                <SelectItem value="route">Route View</SelectItem>
                <SelectItem value="sign_in">Sign In / Sign Out</SelectItem>
                <SelectItem value="teacher_payment">Teacher Payment</SelectItem>
                <SelectItem value="student_payment">Student Payment</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
            <Select value={severityFilter} onValueChange={setSeverityFilter}>
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder="All Levels" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Levels</SelectItem>
                <SelectItem value="info">Info</SelectItem>
                <SelectItem value="warning">Warning</SelectItem>
                <SelectItem value="error">Error</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground text-center py-8">Loading logs...</p>
          ) : filteredLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">No logs found.</p>
          ) : (
            <div className="max-h-[70vh] overflow-auto rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Entity</TableHead>
                    <TableHead>Message</TableHead>
                    <TableHead>Level</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLogs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap">
                        {formatPortalDateTime(log.createdAt, undefined, true)}
                      </TableCell>
                      <TableCell>{log.actorEmail || "System"}</TableCell>
                      <TableCell className="capitalize">{log.source}</TableCell>
                      <TableCell className="font-medium">{log.actionDisplay}</TableCell>
                      <TableCell>{log.entityDisplay}</TableCell>
                      <TableCell className="min-w-[320px]">{log.messageDisplay}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            log.severity === "error"
                              ? "destructive"
                              : log.severity === "warning"
                                ? "secondary"
                                : "outline"
                          }
                        >
                          {log.severity}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
