import { formatPortalDate } from "@/lib/formatDate";
import { DateInput } from "@/components/DateInput";
import { useEffect, useMemo, useState } from "react";
import { useStudents, usePayments, useFeeStructures } from "@/store/useStore";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Plus, Download, FileText, Search, Pencil, Trash2 } from "lucide-react";
import { downloadCSV } from "@/lib/exportCsv";
import { format } from "date-fns";
import { formatPKR } from "@/lib/currency";
import { formatFeeMonth } from "@/lib/formatMonth";
import { getStudentFeeStartDate, getStudentMonthlyDue, isJoiningMonth, isLeavingMonth } from "@/lib/proration";
import { getStudentMonthlyFee } from "@/lib/studentFees";
import { getPaymentTotalAmount, getStudentPendingFeeBalance } from "@/lib/studentPendingFees";
import { toast } from "sonner";
import ProofUpload from "@/components/ProofUpload";
import { usePaymentSubmission } from "@/hooks/usePaymentSubmission";

export default function Payments() {
  const { students } = useStudents();
  const { payments, addPayment, updatePayment, deletePayment } = usePayments();
  const submission = usePaymentSubmission(addPayment);
  const [savingEdit, setSavingEdit] = useState(false);
  const saving = submission.saving || savingEdit;
  const { fees } = useFeeStructures();
  const { user, permissions } = useAuth();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [filterFeeType, setFilterFeeType] = useState("all");
  const [filterMonth, setFilterMonth] = useState("all");
  const [filterMode, setFilterMode] = useState("all");
  const [filterCollector, setFilterCollector] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const invalidDateRange = Boolean(startDate && endDate && startDate > endDate);
  const [searchReceipt, setSearchReceipt] = useState("");
  const [searchStudentName, setSearchStudentName] = useState("");
  const [studentSearch, setStudentSearch] = useState("");

  const currentMonth = format(new Date(), "yyyy-MM");
  const [form, setForm] = useState({
    studentId: "",
    feeType: "tuition" as "tuition" | "registration",
    amountPaid: 0,
    pendingFeePaid: 0,
    date: format(new Date(), "yyyy-MM-dd"),
    feeMonth: currentMonth,
    paymentMode: "cash",
    notes: "",
    proofImageUrl: "",
  });

  const selectedStudent = students.find((s) => s.id === form.studentId);
  const editingPayment = editingPaymentId ? payments.find((payment) => payment.id === editingPaymentId) : undefined;
  const selectedFee = selectedStudent
    ? fees.find((f) => f.classGrade === selectedStudent.classGrade && f.feeType === form.feeType)
    : undefined;
  const selectedStudentMonthlyFee = getStudentMonthlyFee(selectedStudent, fees);
  const selectedStudentPendingFees = useMemo(() => {
    if (!selectedStudent || selectedStudentMonthlyFee <= 0) return [];

    const feeStartDate = getStudentFeeStartDate(selectedStudent.enrollmentDate);
    if (!feeStartDate) return [];

    const monthCursor = new Date(feeStartDate.getFullYear(), feeStartDate.getMonth(), 1);
    const thisMonth = new Date();
    const currentMonthStart = new Date(thisMonth.getFullYear(), thisMonth.getMonth(), 1);
    const leavingDate = selectedStudent.leavingDate
      ? new Date(`${formatPortalDate(selectedStudent.leavingDate)}T00:00:00`)
      : null;
    const feeEndMonth =
      leavingDate && !Number.isNaN(leavingDate.getTime()) && leavingDate < currentMonthStart
        ? new Date(leavingDate.getFullYear(), leavingDate.getMonth(), 1)
        : currentMonthStart;
    const pendingMonths: Array<{ month: string; expected: number; paid: number; pending: number }> = [];

    while (monthCursor <= feeEndMonth) {
      const month = format(monthCursor, "yyyy-MM");
      const expected = getStudentMonthlyDue(
            selectedStudentMonthlyFee,
            selectedStudent.enrollmentDate,
            month,
            selectedStudent.leavingDate
          );
      const paid = payments
        .filter((payment) => payment.studentId === selectedStudent.id && payment.feeType === "tuition" && payment.feeMonth === month)
        .reduce((sum, payment) => sum + payment.amountPaid, 0);
      const pending = Math.max(0, expected - paid);

      if (pending > 0) {
        pendingMonths.push({ month, expected, paid, pending });
      }
      monthCursor.setMonth(monthCursor.getMonth() + 1);
    }

    return pendingMonths;
    }, [selectedStudent, selectedStudentMonthlyFee, payments, currentMonth]);
  const nextPendingFee = selectedStudentPendingFees[0];
  const pendingMonthsCount = selectedStudentPendingFees.length;
  const standalonePendingFeeBalance = getStudentPendingFeeBalance(selectedStudent, payments);
  const availablePendingFeeBalance =
    standalonePendingFeeBalance + (editingPayment && selectedStudent && editingPayment.studentId === selectedStudent.id ? editingPayment.pendingFeePaid ?? 0 : 0);
  const selectedMonthTuitionDue = selectedStudent
    ? getStudentMonthlyDue(
        selectedStudentMonthlyFee,
        selectedStudent.enrollmentDate,
        form.feeMonth,
        selectedStudent.leavingDate
      )
    : 0;
  const selectedMonthTuitionPaid = selectedStudent
    ? payments
        .filter((payment) => payment.studentId === selectedStudent.id && payment.feeType === "tuition" && payment.feeMonth === form.feeMonth)
        .reduce((sum, payment) => sum + payment.amountPaid, 0)
    : 0;
  const selectedMonthTuitionPending = Math.max(0, selectedMonthTuitionDue - selectedMonthTuitionPaid);
  const availableSelectedMonthTuitionPending =
    selectedMonthTuitionPending +
    (editingPayment && selectedStudent && editingPayment.studentId === selectedStudent.id && editingPayment.feeType === "tuition" && editingPayment.feeMonth === form.feeMonth
      ? editingPayment.amountPaid
      : 0);
  const monthlyAmountLocked = form.feeType === "tuition";
  const pendingPaymentMessage =
    form.feeType === "tuition" && selectedStudent
      ? `Monthly fee must be paid in full. Pending fee balance can be paid partially: ${formatPKR(standalonePendingFeeBalance)} remaining.`
      : "";
  const expectedAmount =
    selectedStudent
      ? form.feeType === "tuition"
        ? nextPendingFee?.pending ?? availableSelectedMonthTuitionPending
        : selectedFee?.amount ?? 0
      : 0;
  const isProrated =
    Boolean(selectedStudent) &&
    form.feeType === "tuition" &&
    (isJoiningMonth(selectedStudent?.enrollmentDate ?? "", form.feeMonth) ||
      isLeavingMonth(selectedStudent?.leavingDate, form.feeMonth));

  useEffect(() => {
    if (editingPaymentId || !form.studentId) return;

    if (form.feeType === "tuition") {
      setForm((current) => ({
        ...current,
        feeMonth: nextPendingFee?.month ?? currentMonth,
        amountPaid: nextPendingFee?.pending ?? availableSelectedMonthTuitionPending,
        pendingFeePaid: 0,
      }));
      return;
    }

    if (expectedAmount > 0) {
      setForm((current) => ({ ...current, amountPaid: expectedAmount, pendingFeePaid: 0, feeMonth: currentMonth }));
    }
  }, [editingPaymentId, form.studentId, form.feeType, nextPendingFee?.month, nextPendingFee?.pending, expectedAmount, currentMonth, availableSelectedMonthTuitionPending]);

  const resetForm = () => {
    setForm({
      studentId: "",
      feeType: "tuition",
      amountPaid: 0,
      pendingFeePaid: 0,
      date: format(new Date(), "yyyy-MM-dd"),
      feeMonth: currentMonth,
      paymentMode: "cash",
      notes: "",
      proofImageUrl: "",
    });
    setEditingPaymentId(null);
    setStudentSearch("");
  };

  const handleSubmit = async () => {
    if (submission.busy.current || savingEdit) return;
    if (editingPaymentId ? !permissions.canManageRoles : !permissions.canCollectFees) return;
    const totalPaymentAmount = form.amountPaid + form.pendingFeePaid;
    if (!form.studentId || totalPaymentAmount <= 0) return;
    if (form.feeType === "tuition" && availableSelectedMonthTuitionPending > 0 && form.amountPaid !== availableSelectedMonthTuitionPending) {
      toast.error(`Monthly fee must be paid in full: ${formatPKR(availableSelectedMonthTuitionPending)}`);
      return;
    }
    if (form.pendingFeePaid > availablePendingFeeBalance) {
      toast.error(`Pending fee payment cannot exceed ${formatPKR(availablePendingFeeBalance)}`);
      return;
    }
    if (form.paymentMode === "online" && !form.proofImageUrl) {
      toast.error("Please upload payment proof for online payment");
      return;
    }
    try {
      if (editingPaymentId) {
        setSavingEdit(true);
        const error = await updatePayment(editingPaymentId, { ...form });
        if (error) throw error;
      } else {
        const saved = await submission.submit({
          ...form, collectedBy: user?.id ?? null, collectedByEmail: user?.email ?? null,
        });
        if (!saved) return;
      }
      resetForm();
      setDialogOpen(false);
    } catch (error) {
      toast.error(error && typeof error === "object" && "message" in error ? String(error.message) : "Payment was not confirmed. Please retry.");
    } finally {
      setSavingEdit(false);
    }
  };

  const startEditPayment = (paymentId: string) => {
    if (!permissions.canManageRoles) return;
    const payment = payments.find((p) => p.id === paymentId);
    if (!payment) return;
    setEditingPaymentId(payment.id);
    setForm({
      studentId: payment.studentId,
      feeType: payment.feeType,
      amountPaid: payment.amountPaid,
      pendingFeePaid: payment.pendingFeePaid ?? 0,
      date: payment.date,
      feeMonth: payment.feeMonth,
      paymentMode: payment.paymentMode,
      notes: payment.notes,
      proofImageUrl: payment.proofImageUrl,
    });
    setStudentSearch(getStudentName(payment.studentId));
    setDialogOpen(true);
  };

  const handleDeletePayment = async (paymentId: string) => {
    if (!permissions.canManageRoles) return;
    const error = await deletePayment(paymentId);
    if (error) {
      toast.error("Failed to delete payment");
      return;
    }
    toast.success("Payment deleted");
  };

  const getStudentName = (id: string) =>
    students.find((s) => s.id === id)?.name ?? "Unknown";
  const getStudent = (id: string) => students.find((s) => s.id === id);
  const formatPaymentMode = (mode?: string) =>
    (mode || "cash")
      .replace(/_/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());
  const getCollectorEmail = (payment: { collectedBy: string | null; collectedByEmail?: string | null }) =>
    payment.collectedByEmail ||
    (payment.collectedBy === user?.id ? user?.email : null) ||
    "";
  const filteredStudentsForSelect = students
    .filter((student) => {
      const query = studentSearch.trim().toLowerCase();
      if (!query) return true;
      return (
        student.name.toLowerCase().includes(query) ||
        student.classGrade.toLowerCase().includes(query) ||
        student.studentCode.toLowerCase().includes(query) ||
        student.guardianName.toLowerCase().includes(query)
      );
    });

  const generateFeeSlip = (paymentId: string) => {
    const payment = payments.find((p) => p.id === paymentId);
    if (!payment) return;
    const student = getStudent(payment.studentId);
    const remainingPendingFee = getStudentPendingFeeBalance(student, payments);

    const printWindow = window.open("", "_blank");
    if (!printWindow) return;

    printWindow.document.write(`
      <html>
        <head><title>Fee Slip - ${payment.receiptNumber}</title>
        <style>
          body { font-family: system-ui, sans-serif; padding: 40px; max-width: 600px; margin: auto; color: #1a1a1a; font-weight: 700; }
          .header { text-align: center; border-bottom: 3px solid #1a6b4a; padding-bottom: 16px; margin-bottom: 28px; }
          .header h1 { color: #1a6b4a; margin: 0; font-size: 24px; }
          .header p { color: #666; margin: 4px 0 0; font-size: 13px; }
          .header .slip-title { font-size: 16px; font-weight: 700; margin-top: 8px; color: #333; text-transform: uppercase; letter-spacing: 2px; }
          .section { margin-bottom: 20px; }
          .section-title { font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: #999; margin-bottom: 8px; font-weight: 600; }
          .row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #eee; }
          .label { color: #666; font-size: 14px; font-weight: 700; }
          .value { font-weight: 700; font-size: 14px; }
          .amount-row { background: #f0faf5; padding: 12px; border-radius: 8px; margin-top: 12px; }
          .amount-row .value { font-size: 22px; color: #1a6b4a; }
          .footer { text-align: center; margin-top: 40px; padding-top: 16px; border-top: 1px solid #eee; color: #999; font-size: 11px; }
          .stamp { text-align: right; margin-top: 40px; }
          .stamp-line { display: inline-block; width: 200px; border-top: 1px solid #333; padding-top: 4px; font-size: 12px; color: #666; text-align: center; font-weight: 700; }
          @media print { body { padding: 20px; } }
        </style></head>
        <body>
          <div class="header">
            <h1>☪ Madrasa Darul Quran Education System</h1>
            <p>Fee Payment Slip</p>
            <div class="slip-title">Fee Slip</div>
          </div>
          <div class="section">
            <div class="section-title">Student Information</div>
            <div class="row"><span class="label">Student Name</span><span class="value">${student?.name ?? "Unknown"}</span></div>
            <div class="row"><span class="label">Student Code</span><span class="value">${student?.studentCode ?? "—"}</span></div>
            <div class="row"><span class="label">Class / Grade</span><span class="value">${student?.classGrade ?? "—"}</span></div>
            <div class="row"><span class="label">Guardian</span><span class="value">${student?.guardianName ?? "—"}</span></div>
          </div>
          <div class="section">
            <div class="section-title">Payment Details</div>
            <div class="row"><span class="label">Receipt #</span><span class="value">${payment.receiptNumber}</span></div>
            <div class="row"><span class="label">Payment Date</span><span class="value">${formatPortalDate(payment.date)}</span></div>
            <div class="row"><span class="label">Payment Mode</span><span class="value">${formatPaymentMode(payment.paymentMode)}</span></div>
            <div class="row"><span class="label">Fee Type</span><span class="value" style="text-transform:capitalize">${payment.feeType}</span></div>
            ${payment.notes ? `<div class="row"><span class="label">Notes</span><span class="value">${payment.notes}</span></div>` : ""}
            <div class="row"><span class="label">Monthly / Fee Amount</span><span class="value">Rs. ${payment.amountPaid.toLocaleString()}</span></div>
            <div class="row"><span class="label">Pending Fee Paid</span><span class="value">Rs. ${(payment.pendingFeePaid ?? 0).toLocaleString()}</span></div>
            <div class="row"><span class="label">Remaining Pending Fee</span><span class="value">Rs. ${remainingPendingFee.toLocaleString()}</span></div>
            <div class="row amount-row"><span class="label" style="font-size:16px">Total Amount Paid</span><span class="value">Rs. ${getPaymentTotalAmount(payment).toLocaleString()}</span></div>
          </div>
          <div class="stamp">
            <span class="stamp-line">Authorized Signature</span>
          </div>
          <div class="footer">
            Thank you for your payment. May Allah bless you.<br/>
            Generated on ${formatPortalDate(new Date())}
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.print();
  };

  const collectorOptions = useMemo(() => {
    const collectors = new Map<string, string>();
    payments.forEach((payment) => {
      const email = getCollectorEmail(payment);
      if (!email) return;
      collectors.set(email.toLowerCase(), email);
    });
    return Array.from(collectors.values()).sort((a, b) => a.localeCompare(b));
  }, [payments, user?.email, user?.id]);

  const visiblePayments = useMemo(
    () =>
      filterCollector === "all"
        ? payments
        : payments.filter((payment) => getCollectorEmail(payment).toLowerCase() === filterCollector.toLowerCase()),
    [payments, filterCollector, user?.email, user?.id]
  );

  const sortedPayments = [...visiblePayments].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );

  const filteredPayments = sortedPayments.filter((p) => {
    if (invalidDateRange) return false;
    if (startDate && p.date < startDate) return false;
    if (endDate && p.date > endDate) return false;
    if (searchReceipt && !p.receiptNumber.toLowerCase().includes(searchReceipt.toLowerCase())) return false;
    if (searchStudentName && !getStudentName(p.studentId).toLowerCase().includes(searchStudentName.toLowerCase())) return false;
    if (filterFeeType !== "all" && p.feeType !== filterFeeType) return false;
    if (filterMonth !== "all" && p.feeMonth !== filterMonth) return false;
    if (filterMode !== "all" && p.paymentMode !== filterMode) return false;
    return true;
  });

  const paymentMonths = [...new Set(visiblePayments.map((p) => p.feeMonth).filter(Boolean))].sort().reverse();

  const totalCollected = filteredPayments.reduce((sum, p) => sum + getPaymentTotalAmount(p), 0);
  const totalCount = filteredPayments.length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Payments</h1>
          <p className="text-sm text-muted-foreground">
            Record and track fee payments
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={invalidDateRange}
            onClick={() => {
              const headers = ["S.No", "Date", "Fee Month", "Student", "Fee Type", "Monthly/Fee Amount", "Pending Fee Paid", "Total Amount", "Receipt #", "Notes"];
              const rows = filteredPayments.map((p, index) => [
                String(index + 1),
                p.date,
                p.feeMonth,
                getStudentName(p.studentId),
                p.feeType,
                String(p.amountPaid),
                String(p.pendingFeePaid ?? 0),
                String(getPaymentTotalAmount(p)),
                p.receiptNumber,
                p.notes,
              ]);
              downloadCSV("payments.csv", headers, rows);
            }}
          >
            <Download className="h-4 w-4 mr-1" /> Export CSV
          </Button>
        <Dialog open={dialogOpen} onOpenChange={(open) => { if (submission.busy.current || savingEdit) return; setDialogOpen(open); if (!open) resetForm(); }}>
          {permissions.canCollectFees && (
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="h-4 w-4 mr-1" /> Record Payment
              </Button>
            </DialogTrigger>
          )}
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingPaymentId ? "Edit Payment" : "Record Payment"}</DialogTitle>
            </DialogHeader>
            <fieldset disabled={saving} className="min-w-0 space-y-4 pt-2">
              <div>
                <Label>Student *</Label>
                <div className="relative mb-2">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search student by name, code, class or guardian"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    className="pl-8"
                  />
                </div>
                <Select
                  value={form.studentId}
                  onValueChange={(v) => {
                    setForm({ ...form, studentId: v });
                    setStudentSearch(getStudentName(v));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select student" />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredStudentsForSelect.length === 0 ? (
                      <div className="px-2 py-3 text-sm text-muted-foreground">No students found.</div>
                    ) : (
                      filteredStudentsForSelect.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name} ({s.classGrade}){s.studentCode ? ` - ${s.studentCode}` : ""}{s.leavingDate ? ` - Left ${formatPortalDate(s.leavingDate)}` : ""}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Fee Type *</Label>
                <Select
                  value={form.feeType}
                  onValueChange={(v: "tuition" | "registration") =>
                    setForm({ ...form, feeType: v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="tuition">Tuition</SelectItem>
                    <SelectItem value="registration">Registration</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{form.feeType === "tuition" ? "Monthly Fee (PKR) *" : "Amount (PKR) *"}</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.amountPaid || ""}
                  readOnly={monthlyAmountLocked}
                  disabled={monthlyAmountLocked}
                  className={monthlyAmountLocked ? "bg-muted" : ""}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      amountPaid: parseFloat(e.target.value) || 0,
                    })
                  }
                />
                {selectedStudent && (form.feeType === "tuition" ? selectedStudentMonthlyFee > 0 : Boolean(selectedFee)) && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Suggested {form.feeType === "tuition" ? "tuition" : "fee"}: {formatPKR(expectedAmount)}
                    {isProrated ? " (prorated for joining/leaving date)" : ""}
                  </p>
                )}
                {pendingPaymentMessage && (
                  <p className="mt-1 text-xs font-medium text-primary">
                    {pendingPaymentMessage}
                  </p>
                )}
              </div>
              {form.feeType === "tuition" && selectedStudent && (
                <div>
                  <Label>Pending Fee Payment (PKR)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={availablePendingFeeBalance}
                    value={form.pendingFeePaid || ""}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        pendingFeePaid: Math.max(0, parseFloat(e.target.value) || 0),
                      })
                    }
                    placeholder="0"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Remaining standalone pending fee: {formatPKR(standalonePendingFeeBalance)}
                  </p>
                </div>
              )}
              <div>
                <Label>{form.feeType === "tuition" ? "Fee Month (auto-calculated)" : "Fee Month *"}</Label>
                <Input
                  type="month"
                  value={form.feeMonth}
                  readOnly={form.feeType === "tuition"}
                  disabled={form.feeType === "tuition"}
                  className={form.feeType === "tuition" ? "bg-muted" : ""}
                  onChange={(e) => setForm({ ...form, feeMonth: e.target.value })}
                />
                {form.feeType === "tuition" && nextPendingFee && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Automatically selected: {formatFeeMonth(nextPendingFee.month)}
                  </p>
                )}
              </div>
              <div>
                <Label>Payment Date</Label>
                <DateInput
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                />
              </div>
              <div>
                <Label>Payment Mode *</Label>
                <Select
                  value={form.paymentMode}
                  onValueChange={(v) => setForm({ ...form, paymentMode: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value="online">Online</SelectItem>
                    <SelectItem value="cheque">Cheque</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {form.paymentMode === "online" && (
                <ProofUpload
                  value={form.proofImageUrl}
                  onChange={(url) => setForm({ ...form, proofImageUrl: url })}
                  required
                />
              )}
              <div>
                <Label>Notes</Label>
                <Textarea
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Optional notes"
                />
              </div>
              <Button onClick={handleSubmit} disabled={saving} className="w-full">
                {saving ? "Saving..." : editingPaymentId ? "Update Payment" : "Record Payment"}
              </Button>
            </fieldset>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Total Collected {filterMonth !== "all" ? `(${formatFeeMonth(filterMonth)})` : "(All)"}</p>
            <p className="text-2xl font-bold text-foreground">{formatPKR(totalCollected)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Payments Count</p>
            <p className="text-2xl font-bold text-foreground">{totalCount}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="pt-4">
          <div className="mb-4 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="payments-receipt-search" className="text-xs text-muted-foreground">Receipt number</Label>
              <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="payments-receipt-search"
                placeholder="Search Receipt #"
                value={searchReceipt}
                onChange={(e) => setSearchReceipt(e.target.value)}
                className="w-full pl-8"
              />
              </div>
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="payments-student-search" className="text-xs text-muted-foreground">Student name</Label>
              <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="payments-student-search"
                placeholder="Search student name"
                value={searchStudentName}
                onChange={(e) => setSearchStudentName(e.target.value)}
                className="w-full pl-8"
              />
              </div>
            </div>
            <div className="min-w-0 space-y-2">
            <Label htmlFor="payments-type-filter" className="text-xs text-muted-foreground">Fee type</Label>
            <Select value={filterFeeType} onValueChange={setFilterFeeType}>
              <SelectTrigger id="payments-type-filter" className="w-full"><SelectValue placeholder="Fee Type" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="tuition">Tuition</SelectItem>
                <SelectItem value="registration">Registration</SelectItem>
              </SelectContent>
            </Select>
            </div>
            <div className="min-w-0 space-y-2">
            <Label htmlFor="payments-month-filter" className="text-xs text-muted-foreground">Fee month</Label>
            <Select value={filterMonth} onValueChange={setFilterMonth}>
              <SelectTrigger id="payments-month-filter" className="w-full"><SelectValue placeholder="Fee Month" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Months</SelectItem>
                {paymentMonths.map((m) => (
                  <SelectItem key={m} value={m}>{formatFeeMonth(m)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            </div>
            <div className="min-w-0 space-y-2">
            <Label htmlFor="payments-mode-filter" className="text-xs text-muted-foreground">Payment mode</Label>
            <Select value={filterMode} onValueChange={setFilterMode}>
              <SelectTrigger id="payments-mode-filter" className="w-full"><SelectValue placeholder="Mode" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Modes</SelectItem>
                <SelectItem value="cash">Cash</SelectItem>
                <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                <SelectItem value="online">Online</SelectItem>
                <SelectItem value="cheque">Cheque</SelectItem>
              </SelectContent>
            </Select>
            </div>
            <div className="min-w-0 space-y-2">
            <Label htmlFor="payments-collector-filter" className="text-xs text-muted-foreground">Collected by</Label>
            <Select value={filterCollector} onValueChange={setFilterCollector}>
              <SelectTrigger id="payments-collector-filter" className="w-full"><SelectValue placeholder="Collected By" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Collectors</SelectItem>
                {collectorOptions.length === 0 ? (
                  <div className="px-2 py-3 text-sm text-muted-foreground">No collectors found.</div>
                ) : (
                  collectorOptions.map((collector) => (
                    <SelectItem key={collector} value={collector}>
                      {collector}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
            </div>
            </div>
            <div className="flex flex-col gap-4 border-t pt-4 sm:flex-row sm:items-end sm:justify-between">
            <fieldset className="min-w-0 w-full space-y-2 sm:max-w-md">
              <legend className="text-xs font-medium text-muted-foreground">Payment date range</legend>
              <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="payments-start-date" className="text-xs">From</Label>
              <DateInput id="payments-start-date" value={startDate}
                aria-label="Start Date (payment date)"
                onValueChange={(date) => setStartDate(date)}
                aria-invalid={invalidDateRange}
                aria-describedby={invalidDateRange ? "payments-date-error" : undefined}
                className="min-w-0 w-full" />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="payments-end-date" className="text-xs">To</Label>
              <DateInput id="payments-end-date" value={endDate}
                aria-label="End Date (payment date)"
                onValueChange={(date) => setEndDate(date)}
                aria-invalid={invalidDateRange}
                aria-describedby={invalidDateRange ? "payments-date-error" : undefined}
                className="min-w-0 w-full" />
            </div>
              </div>
            </fieldset>
            <div className="flex items-center justify-between gap-3 sm:justify-end">
            {(searchReceipt || searchStudentName || filterFeeType !== "all" || filterMonth !== "all" || filterMode !== "all" || filterCollector !== "all" || startDate || endDate) && (
              <Button variant="ghost" size="sm" onClick={() => { setSearchReceipt(""); setSearchStudentName(""); setFilterFeeType("all"); setFilterMonth("all"); setFilterMode("all"); setFilterCollector("all"); setStartDate(""); setEndDate(""); }}>
                Clear Filters
              </Button>
            )}
            <span className="whitespace-nowrap rounded-full bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">{filteredPayments.length} record(s)</span>
            </div>
            </div>
          </div>
          {invalidDateRange && <p id="payments-date-error" role="alert" className="mb-4 text-sm text-destructive">End date must be on or after start date.</p>}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>S.No</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Fee Month</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Fee Type</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Receipt #</TableHead>
                <TableHead>Collected By</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredPayments.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={10}
                    className="text-center py-8 text-muted-foreground"
                  >
                    No payments recorded yet.
                  </TableCell>
                </TableRow>
              ) : (
                filteredPayments.map((p, index) => (
                  <TableRow key={p.id}>
                    <TableCell className="text-xs text-muted-foreground font-mono">{index + 1}</TableCell>
                    <TableCell>{formatPortalDate(p.date)}</TableCell>
                    <TableCell>{formatFeeMonth(p.feeMonth)}</TableCell>
                    <TableCell className="font-medium">
                      {getStudentName(p.studentId)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary" className="capitalize">
                        {p.feeType}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="capitalize">
                        {p.paymentMode.replace("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {formatPKR(getPaymentTotalAmount(p))}
                      {(p.pendingFeePaid ?? 0) > 0 && (
                        <p className="text-xs text-muted-foreground">
                          Fee {formatPKR(p.amountPaid)} + Pending {formatPKR(p.pendingFeePaid ?? 0)}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {p.receiptNumber}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {p.collectedByEmail || (p.collectedBy === user?.id ? user?.email : null) || (p.collectedBy ? "Unknown user" : "—")}
                    </TableCell>
                    <TableCell className="text-right">
                      {permissions.canManageRoles && (
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => startEditPayment(p.id)}
                          title="Edit Payment"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => generateFeeSlip(p.id)}
                        title="Generate Fee Slip"
                      >
                        <FileText className="h-4 w-4" />
                      </Button>
                      {permissions.canManageRoles && (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              title="Delete Payment"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Delete Payment</AlertDialogTitle>
                              <AlertDialogDescription>
                                This will permanently delete receipt {p.receiptNumber} for {getStudentName(p.studentId)} ({formatPKR(getPaymentTotalAmount(p))}). This action cannot be undone.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => handleDeletePayment(p.id)}
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                              >
                                Delete
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
