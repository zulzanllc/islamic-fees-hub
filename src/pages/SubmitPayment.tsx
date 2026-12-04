import { DateInput } from "@/components/DateInput";
import { formatPortalDate, formatPortalDateTime } from "@/lib/formatDate";
import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { usePayments, useStudentPaymentSubmissions } from "@/store/useStore";
import { useAuth } from "@/hooks/useAuth";
import { isStudentViewOnly } from "@/lib/studentViewAccess";
import { formatPKR } from "@/lib/currency";
import { formatFeeMonth } from "@/lib/formatMonth";
import { getPaymentTotalAmount } from "@/lib/studentPendingFees";
import { format, subMonths } from "date-fns";
import { Pencil, Plus, Printer, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { StudentPaymentSubmission } from "@/types";

export default function SubmitPayment() {
  const { payments } = usePayments();
  const { submissions, loading, addSubmission, updateSubmission, deleteSubmission } = useStudentPaymentSubmissions();
  const { user, permissions } = useAuth();
  const readOnly = isStudentViewOnly(permissions);
  const [selectedMonth, setSelectedMonth] = useState(format(new Date(), "yyyy-MM"));
  const [emailFilter, setEmailFilter] = useState("");
  const [collectorFilterInitialized, setCollectorFilterInitialized] = useState(false);
  const [open, setOpen] = useState(false);
  const [editingSubmission, setEditingSubmission] = useState<StudentPaymentSubmission | null>(null);
  const [form, setForm] = useState({
    amountSubmitted: "",
    submissionDate: format(new Date(), "yyyy-MM-dd"),
    paymentMode: "cash",
    notes: "",
  });

  const monthOptions = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 18 }, (_, index) => {
      const month = subMonths(now, index);
      return { value: format(month, "yyyy-MM"), label: format(month, "MMMM yyyy") };
    });
    return [{ value: "all", label: "All Months" }, ...months];
  }, []);

  const getSubmissionClasses = (submission: StudentPaymentSubmission) =>
    submission.classGrades ?? (submission.classGrade ? [submission.classGrade] : []);
  const getPaymentCollectorEmail = (payment: { collectedBy: string | null; collectedByEmail?: string | null }) =>
    payment.collectedByEmail ||
    (payment.collectedBy === user?.id ? user?.email : null) ||
    "";
  const getSubmissionCollectorEmail = (submission: StudentPaymentSubmission) =>
    submission.collectedByEmail ||
    (submission.collectedBy === user?.id ? user?.email : null) ||
    (submission.collectedBy ? "Unknown user" : "All collectors");
  const isCurrentUserSubmission = (submission: StudentPaymentSubmission) =>
    Boolean(
      user &&
        (submission.collectedBy === user.id ||
          submission.submittedBy === user.id ||
          (user.email && submission.collectedByEmail?.toLowerCase() === user.email.toLowerCase()))
    );
  const canEditSubmission = (submission: StudentPaymentSubmission) =>
    !readOnly && (permissions.canManageRoles || isCurrentUserSubmission(submission));
  const escapeHtml = (value: unknown) =>
    String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");

  useEffect(() => {
    if (collectorFilterInitialized || !user?.email) return;
    setEmailFilter(readOnly ? "" : user.email);
    setCollectorFilterInitialized(true);
  }, [collectorFilterInitialized, user?.email, readOnly]);

  const collectorQuery = emailFilter.trim().toLowerCase();
  const collectorOptions = useMemo(() => {
    const collectors = new Map<string, { id: string | null; email: string }>();
    if (user?.email) {
      collectors.set(user.email.toLowerCase(), { id: user.id, email: user.email });
    }
    payments
      .filter((payment) => (selectedMonth === "all" || payment.feeMonth === selectedMonth) && payment.paymentMode === "cash")
      .forEach((payment) => {
        const email = getPaymentCollectorEmail(payment);
        if (!email) return;
        collectors.set(email.toLowerCase(), { id: payment.collectedBy, email });
      });
    return Array.from(collectors.values()).sort((a, b) => a.email.localeCompare(b.email));
  }, [payments, selectedMonth, user?.email, user?.id]);
  const selectedCollector =
    collectorQuery === ""
      ? null
      : collectorOptions.find((collector) => collector.email.toLowerCase() === collectorQuery) ?? null;

  const totalCollected = useMemo(
    () =>
      payments
        .filter(
          (payment) =>
            (selectedMonth === "all" || payment.feeMonth === selectedMonth) &&
            payment.paymentMode === "cash" &&
            (collectorQuery === "" || getPaymentCollectorEmail(payment).toLowerCase().includes(collectorQuery))
        )
        .reduce((sum, payment) => sum + getPaymentTotalAmount(payment), 0),
    [payments, selectedMonth, collectorQuery, user?.email, user?.id]
  );

  const monthSubmissions = useMemo(
    () =>
      submissions
        .filter(
          (submission) =>
            (selectedMonth === "all" || submission.feeMonth === selectedMonth) &&
            submission.paymentMode === "cash" &&
            (collectorQuery === "" || getSubmissionCollectorEmail(submission).toLowerCase().includes(collectorQuery))
        )
        .sort((a, b) => new Date(b.submissionDate).getTime() - new Date(a.submissionDate).getTime()),
    [submissions, selectedMonth, collectorQuery, user?.email, user?.id]
  );

  const alreadySubmitted = monthSubmissions.reduce(
    (sum, submission) => sum + submission.amountSubmitted,
    0
  );
  const filteredHistorySubmissions = monthSubmissions;
  const hasEditableSubmissions = filteredHistorySubmissions.some((submission) => canEditSubmission(submission));
  const remainingToSubmit = Math.max(0, totalCollected - alreadySubmitted);
  const editableRemainingToSubmit = editingSubmission
    ? Math.max(0, totalCollected - (alreadySubmitted - editingSubmission.amountSubmitted))
    : remainingToSubmit;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setForm({
        amountSubmitted: String(remainingToSubmit),
        submissionDate: format(new Date(), "yyyy-MM-dd"),
        paymentMode: "cash",
        notes: "",
      });
    } else {
      setEditingSubmission(null);
    }
  };


  const openEditDialog = (submission: StudentPaymentSubmission) => {
    if (!canEditSubmission(submission)) return;
    setSelectedMonth(submission.feeMonth);
    setEditingSubmission(submission);
    setForm({
      amountSubmitted: String(submission.amountSubmitted),
      submissionDate: submission.submissionDate,
      paymentMode: "cash",
      notes: submission.notes,
    });
    setOpen(true);
  };

  const handleSubmit = async () => {
    if (readOnly) return;
    if (selectedMonth === "all") {
      toast.error("Select a specific fee month before submitting");
      return;
    }
    if (!editingSubmission && !permissions.canManageRoles) {
      toast.error("Only admins can submit payments");
      return;
    }
    if (editingSubmission && !canEditSubmission(editingSubmission)) {
      toast.error("You can only edit your own submissions");
      return;
    }
    const amount = Number(form.amountSubmitted);
    if (!amount || amount <= 0) {
      toast.error("Enter a valid amount");
      return;
    }
    if (amount > editableRemainingToSubmit) {
      toast.error(`Maximum amount available to submit is ${formatPKR(editableRemainingToSubmit)}`);
      return;
    }
    if (collectorQuery && !selectedCollector) {
      toast.error("Select one matching collected-by email before submitting");
      return;
    }

    const previouslySubmittedAmount = editingSubmission
      ? alreadySubmitted - editingSubmission.amountSubmitted
      : alreadySubmitted;
    const remainingAfterSubmission = Math.max(0, totalCollected - previouslySubmittedAmount - amount);

    const payload = {
      feeMonth: selectedMonth,
      classGrade: editingSubmission ? editingSubmission.classGrade : null,
      classGrades: editingSubmission ? editingSubmission.classGrades ?? (editingSubmission.classGrade ? [editingSubmission.classGrade] : null) : null,
      amountSubmitted: amount,
      totalCollectedAtSubmission: totalCollected,
      previouslySubmittedAmount,
      remainingAfterSubmission,
      submissionDate: form.submissionDate,
      paymentMode: "cash",
      notes: form.notes,
      collectedBy: selectedCollector?.id ?? editingSubmission?.collectedBy ?? null,
      collectedByEmail: selectedCollector?.email ?? editingSubmission?.collectedByEmail ?? null,
      submittedBy: editingSubmission?.submittedBy ?? user?.id ?? null,
      submittedByEmail: editingSubmission?.submittedByEmail ?? user?.email ?? null,
    };

    const error = editingSubmission
      ? await updateSubmission(editingSubmission.id, payload)
      : await addSubmission(payload);

    if (error) {
      toast.error(error.message);
      return;
    }

    toast.success(
      editingSubmission
        ? `Updated submission to ${formatPKR(amount)}`
        : `Submitted ${formatPKR(amount)} to administration`
    );
    setOpen(false);
  };

  const handleDeleteSubmission = async (submission: StudentPaymentSubmission) => {
    if (!permissions.canManageRoles) return;
    const error = await deleteSubmission(submission.id);
    if (error) {
      toast.error(error.message || "Failed to delete submission");
      return;
    }
    toast.success(`Submission of ${formatPKR(submission.amountSubmitted)} deleted`);
  };

  const printSubmissionReceipt = (submission: StudentPaymentSubmission) => {
    const receiptWindow = window.open("", "_blank");
    if (!receiptWindow) {
      toast.error("Unable to open receipt window");
      return;
    }

    const receiptNo = `SUB-${submission.id.slice(0, 8).toUpperCase()}`;
    const classes = getSubmissionClasses(submission);
    const classLabel = classes.length > 0 ? classes.join(", ") : "All Classes";
    const collectorEmail = getSubmissionCollectorEmail(submission);
    const submittedByEmail = submission.submittedByEmail || "-";

    receiptWindow.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Submission Receipt - ${escapeHtml(receiptNo)}</title>
          <style>
            body { font-family: Arial, sans-serif; color: #111827; margin: 0; padding: 24px; }
            .receipt { max-width: 760px; margin: 0 auto; border: 1px solid #d1d5db; padding: 24px; }
            .header { text-align: center; border-bottom: 2px solid #1a6b4a; padding-bottom: 16px; margin-bottom: 20px; }
            .header h1 { margin: 0; color: #1a6b4a; font-size: 24px; }
            .header h2 { margin: 8px 0 0; font-size: 18px; font-weight: 700; }
            .meta { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 18px; font-size: 13px; }
            .section-title { margin-top: 18px; font-size: 15px; font-weight: 700; }
            table { width: 100%; border-collapse: collapse; margin-top: 12px; }
            td, th { border: 1px solid #d1d5db; padding: 10px; text-align: left; font-size: 14px; }
            th { background: #f3f4f6; }
            .amount { font-weight: 700; color: #1a6b4a; }
            .remaining { font-weight: 700; color: #b91c1c; }
            .notes { min-height: 48px; white-space: pre-wrap; }
            .footer { display: flex; justify-content: space-between; margin-top: 44px; font-size: 13px; }
            .signature { border-top: 1px solid #111827; padding-top: 8px; width: 220px; text-align: center; }
            .print-date { text-align: center; margin-top: 28px; color: #6b7280; font-size: 12px; }
            @media print { body { padding: 0; } .receipt { border: none; } }
          </style>
        </head>
        <body>
          <div class="receipt">
            <div class="header">
              <h1>Madrasa Darul Quran Education System</h1>
              <h2>Student Fee Submission Receipt</h2>
            </div>
            <div class="meta">
              <div><strong>Receipt No:</strong> ${escapeHtml(receiptNo)}</div>
              <div><strong>Printed:</strong> ${escapeHtml(formatPortalDateTime(new Date()))}</div>
            </div>

            <div class="section-title">Submission Details</div>
            <table>
              <tbody>
                <tr><td>Submission Date</td><td>${escapeHtml(formatPortalDate(submission.submissionDate))}</td></tr>
                <tr><td>Fee Month</td><td>${escapeHtml(formatFeeMonth(submission.feeMonth))}</td></tr>
                <tr><td>Class</td><td>${escapeHtml(classLabel)}</td></tr>
                <tr><td>Payment Mode</td><td>${escapeHtml(submission.paymentMode.replace("_", " ").toUpperCase())}</td></tr>
                <tr><td>Collected By</td><td>${escapeHtml(collectorEmail)}</td></tr>
                <tr><td>Submitted By</td><td>${escapeHtml(submittedByEmail)}</td></tr>
              </tbody>
            </table>

            <div class="section-title">Amount Breakdown</div>
            <table>
              <thead>
                <tr><th>Description</th><th>Amount</th></tr>
              </thead>
              <tbody>
                <tr><td>Total Collected</td><td>${escapeHtml(formatPKR(submission.totalCollectedAtSubmission))}</td></tr>
                <tr><td>Submitted Before</td><td>${escapeHtml(formatPKR(submission.previouslySubmittedAmount))}</td></tr>
                <tr><td>Submitted Amount</td><td class="amount">${escapeHtml(formatPKR(submission.amountSubmitted))}</td></tr>
                <tr><td>Remaining After Submission</td><td class="remaining">${escapeHtml(formatPKR(submission.remainingAfterSubmission))}</td></tr>
              </tbody>
            </table>

            <div class="section-title">Notes</div>
            <table>
              <tbody><tr><td class="notes">${escapeHtml(submission.notes || "-")}</td></tr></tbody>
            </table>

            <div class="footer">
              <div class="signature">Submitted By</div>
              <div class="signature">Received By</div>
            </div>
            <p class="print-date">Printed on: ${escapeHtml(formatPortalDateTime(new Date()))}</p>
          </div>
          <script>
            window.onload = function () {
              window.print();
            };
          </script>
        </body>
      </html>
    `);
    receiptWindow.document.close();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Submit Payment</h1>
          <p className="text-sm text-muted-foreground">Submit collected student fees to administration</p>
        </div>
        <Dialog open={open} onOpenChange={handleOpenChange}>
          {permissions.canManageRoles && (
            <DialogTrigger asChild>
              <Button size="sm" disabled={selectedMonth === "all" || remainingToSubmit <= 0 || Boolean(collectorQuery && !selectedCollector)}>
                <Plus className="h-4 w-4 mr-1" /> Add Submission
              </Button>
            </DialogTrigger>
          )}
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingSubmission ? "Edit Submitted Payment" : "Submit Payment to Administration"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-md bg-muted p-3 text-sm">
                <div>
                  <p className="text-muted-foreground">Collected</p>
                  <p className="font-semibold">{formatPKR(totalCollected)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Submitted</p>
                  <p className="font-semibold">{formatPKR(alreadySubmitted)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Remaining</p>
                  <p className="font-semibold text-primary">{formatPKR(editableRemainingToSubmit)}</p>
                </div>
              </div>
              <div>
                <Label>Fee Month</Label>
                <Input value={formatFeeMonth(selectedMonth)} disabled />
              </div>
              <div>
                <Label>Amount Submitted (PKR)</Label>
                <Input
                  type="number"
                  min={0}
                  max={editableRemainingToSubmit}
                  value={form.amountSubmitted}
                  onChange={(event) => setForm({ ...form, amountSubmitted: event.target.value })}
                />
              </div>
              <div>
                <Label>Submission Date</Label>
                <DateInput
                  value={form.submissionDate}
                  onChange={(event) => setForm({ ...form, submissionDate: event.target.value })}
                />
              </div>
              <div>
                <Label>Mode</Label>
                <Input value="Cash" disabled />
              </div>
              <div>
                <Label>Notes</Label>
                <Textarea
                  value={form.notes}
                  onChange={(event) => setForm({ ...form, notes: event.target.value })}
                  placeholder="Optional notes"
                />
              </div>
              <Button className="w-full" onClick={handleSubmit}>
                <Send className="h-4 w-4 mr-1" /> {editingSubmission ? "Update Submission" : "Submit to Administration"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-wrap gap-4 items-end">
        <div className="space-y-1">
          <Label>Fee Month</Label>
          <Select value={selectedMonth} onValueChange={setSelectedMonth}>
            <SelectTrigger className="w-[220px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {monthOptions.map((month) => (
                <SelectItem key={month.value} value={month.value}>{month.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Collected By</Label>
          <Select
            value={emailFilter || "all"}
            onValueChange={(value) => setEmailFilter(value === "all" ? "" : value)}
          >
            <SelectTrigger className="w-[260px]">
              <SelectValue placeholder="Select collector" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Collectors</SelectItem>
              {collectorOptions.length === 0 ? (
                <div className="px-2 py-3 text-sm text-muted-foreground">No collectors found.</div>
              ) : (
                collectorOptions.map((collector) => (
                  <SelectItem key={collector.email} value={collector.email}>
                    {collector.email}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Collected</CardTitle>
          </CardHeader>
          <CardContent><div className="text-2xl font-bold">{formatPKR(totalCollected)}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Already Submitted</CardTitle>
          </CardHeader>
          <CardContent><div className="text-2xl font-bold">{formatPKR(alreadySubmitted)}</div></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Remaining To Submit</CardTitle>
          </CardHeader>
          <CardContent><div className="text-2xl font-bold text-primary">{formatPKR(remainingToSubmit)}</div></CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-lg">Submission History</CardTitle></CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground text-center py-8">Loading...</p>
          ) : filteredHistorySubmissions.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">No submissions recorded for this month.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Month</TableHead>
                  <TableHead>Class</TableHead>
                  <TableHead>Total Collected</TableHead>
                  <TableHead>Submitted Before</TableHead>
                  <TableHead>Submitted</TableHead>
                  <TableHead>Remaining After</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Collected By</TableHead>
                  <TableHead>Submitted By</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredHistorySubmissions.map((submission) => (
                  <TableRow key={submission.id}>
                    <TableCell>{formatPortalDate(submission.submissionDate)}</TableCell>
                    <TableCell>{formatFeeMonth(submission.feeMonth)}</TableCell>
                    <TableCell>
                      {getSubmissionClasses(submission).length > 0
                        ? getSubmissionClasses(submission).join(", ")
                        : "All Classes"}
                    </TableCell>
                    <TableCell>{formatPKR(submission.totalCollectedAtSubmission)}</TableCell>
                    <TableCell>{formatPKR(submission.previouslySubmittedAmount)}</TableCell>
                    <TableCell className="font-semibold">{formatPKR(submission.amountSubmitted)}</TableCell>
                    <TableCell>{formatPKR(submission.remainingAfterSubmission)}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="capitalize">
                        {submission.paymentMode.replace("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {getSubmissionCollectorEmail(submission)}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {submission.submittedByEmail || "-"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{submission.notes || "-"}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                        <Button variant="ghost" size="icon" onClick={() => printSubmissionReceipt(submission)} title="Print Submission Receipt">
                          <Printer className="h-4 w-4" />
                        </Button>
                        {canEditSubmission(submission) && (
                          <Button variant="ghost" size="icon" onClick={() => openEditDialog(submission)} title="Edit Submission">
                            <Pencil className="h-4 w-4" />
                          </Button>
                        )}
                        {permissions.canManageRoles && (
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="text-destructive hover:text-destructive"
                                title="Delete Submission"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete Submission</AlertDialogTitle>
                                <AlertDialogDescription>
                                  This will permanently delete the {formatPKR(submission.amountSubmitted)} submission for {formatFeeMonth(submission.feeMonth)}. The amount will return to the remaining balance.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={() => handleDeleteSubmission(submission)}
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
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
