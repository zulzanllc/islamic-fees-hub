import { formatPortalDate, formatPortalDateTime } from "@/lib/formatDate";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, Download, Eye, Search, Wallet } from "lucide-react";
import { useStudents, usePayments } from "@/store/useStore";
import { getStudentPendingFeeBalance, getStudentPendingFeePaid } from "@/lib/studentPendingFees";
import { formatPKR } from "@/lib/currency";
import { downloadCSV } from "@/lib/exportCsv";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const showDate = (value?: string | null) => formatPortalDate(value, "Not recorded");
const showTimestamp = (value?: string | null) => formatPortalDateTime(value, "Not recorded");

export default function OutstandingPendingFees() {
  const { students, loading: studentsLoading } = useStudents();
  const { payments, loading: paymentsLoading } = usePayments();
  const [search, setSearch] = useState("");
  const [selectedClass, setSelectedClass] = useState("all");
  const [detailStudentId, setDetailStudentId] = useState<string | null>(null);
  const loading = studentsLoading || paymentsLoading;
  const classes = useMemo(() => [...new Set(students.map((student) => student.classGrade))].sort(), [students]);
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return students.map((student) => {
      const pendingPayments = payments.filter((payment) => payment.studentId === student.id && (payment.pendingFeePaid ?? 0) > 0)
        .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
      return {
        student,
        paid: getStudentPendingFeePaid(student.id, payments),
        outstanding: getStudentPendingFeeBalance(student, payments),
        pendingPayments,
        firstPaymentDate: pendingPayments[0]?.date,
        lastPaymentDate: pendingPayments[pendingPayments.length - 1]?.date,
      };
    }).filter(({ student, outstanding }) =>
      outstanding > 0 &&
      (selectedClass === "all" || student.classGrade === selectedClass) &&
      (!query || [student.name, student.studentCode, student.guardianName, student.contact, student.classGrade]
        .some((value) => value.toLowerCase().includes(query)))
    ).sort((a, b) => a.student.name.localeCompare(b.student.name));
  }, [students, payments, search, selectedClass]);
  const totalOutstanding = rows.reduce((sum, row) => sum + row.outstanding, 0);
  const detail = rows.find((row) => row.student.id === detailStudentId);

  const exportRows = () => downloadCSV(
    "outstanding-pending-fees.csv",
    ["Student ID", "Student Code", "Student", "Class", "Guardian", "Contact", "Student Status", "Joining Date", "Leaving Date", "Record Created At (UTC)", "Imported At (UTC)", "Monthly Fee", "Pending Fee", "Pending Fee Paid", "Outstanding Balance", "Balance Status", "Payment Count", "First Payment Date", "Last Payment Date"],
    rows.map(({ student, paid, outstanding, pendingPayments, firstPaymentDate, lastPaymentDate }) => [
      student.id, student.studentCode, student.name, student.classGrade, student.guardianName, student.contact,
      student.status, student.enrollmentDate, student.leavingDate ?? "", student.createdAt ?? "", student.importedAt ?? "",
      String(student.monthlyFee ?? 0), String(student.openingDueAmount ?? 0), String(paid), String(outstanding),
      paid > 0 ? "Partially Paid" : "Unpaid", String(pendingPayments.length), firstPaymentDate ?? "", lastPaymentDate ?? "",
    ])
  );

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Outstanding Pending Fees</h1>
        <Button variant="outline" size="sm" onClick={exportRows} disabled={loading || rows.length === 0}>
          <Download className="mr-2 h-4 w-4" /> Export CSV
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full space-y-1 sm:w-56">
          <Label className="text-sm font-medium text-muted-foreground" htmlFor="outstanding-class">Class</Label>
          <Select value={selectedClass} onValueChange={setSelectedClass}>
            <SelectTrigger id="outstanding-class"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Classes</SelectItem>
              {classes.map((className) => <SelectItem key={className} value={className}>{className}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="w-full space-y-1 sm:w-80">
          <Label className="text-sm font-medium text-muted-foreground" htmlFor="outstanding-search">Search</Label>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input id="outstanding-search" className="pl-9" placeholder="Student, code or guardian" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <AlertCircle className="h-4 w-4 shrink-0 text-destructive" /> Students With Outstanding Fees
            </CardTitle>
          </CardHeader>
          <CardContent><p className="text-2xl font-bold">{loading ? "..." : rows.length}</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <Wallet className="h-4 w-4 shrink-0" /> Total Outstanding Balance
            </CardTitle>
          </CardHeader>
          <CardContent><p className="text-2xl font-bold text-destructive">{loading ? "..." : formatPKR(totalOutstanding)}</p></CardContent>
        </Card>
      </div>

      <Card className="min-w-0">
        <CardHeader><CardTitle className="text-lg">Outstanding Fee Details</CardTitle></CardHeader>
        <CardContent className="min-w-0">
      {loading ? (
        <p className="py-8 text-center text-muted-foreground">Loading outstanding fees...</p>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-muted-foreground">No outstanding pending fees found.</p>
      ) : (
        <Table className="min-w-[2400px] border border-border [&_th]:whitespace-nowrap [&_th]:px-3 [&_th]:py-3 [&_td]:px-3 [&_td]:py-3">
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead className="min-w-44">Student</TableHead>
              <TableHead className="min-w-28">Class</TableHead>
              <TableHead className="min-w-40">Guardian</TableHead>
              <TableHead>Contact</TableHead>
              <TableHead>Student Status</TableHead>
              <TableHead>Joining Date</TableHead>
              <TableHead>Leaving Date</TableHead>
              <TableHead>Record Created</TableHead>
              <TableHead>Date Imported</TableHead>
              <TableHead className="text-right">Monthly Fee</TableHead>
              <TableHead className="text-right">Pending Fee</TableHead>
              <TableHead className="text-right">Pending Fee Paid</TableHead>
              <TableHead className="text-right">Outstanding Balance</TableHead>
              <TableHead>Balance Status</TableHead>
              <TableHead className="text-right">Payments</TableHead>
              <TableHead>First Payment</TableHead>
              <TableHead>Last Payment</TableHead>
              <TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ student, paid, outstanding, pendingPayments, firstPaymentDate, lastPaymentDate }) => (
              <TableRow key={student.id}>
                <TableCell className="whitespace-nowrap">{student.studentCode}</TableCell>
                <TableCell><Link dir="auto" className="font-medium text-primary hover:underline" to={`/students/${student.id}`}>{student.name}</Link></TableCell>
                <TableCell><span dir="auto">{student.classGrade}</span></TableCell>
                <TableCell><span dir="auto">{student.guardianName}</span></TableCell>
                <TableCell className="whitespace-nowrap">{student.contact || "-"}</TableCell>
                <TableCell><Badge variant="secondary" className="whitespace-nowrap capitalize">{student.status}</Badge></TableCell>
                <TableCell className="whitespace-nowrap">{showDate(student.enrollmentDate)}</TableCell>
                <TableCell className="whitespace-nowrap">{formatPortalDate(student.leavingDate, "Not left")}</TableCell>
                <TableCell className="whitespace-nowrap">{showTimestamp(student.createdAt)}</TableCell>
                <TableCell className="whitespace-nowrap">{showTimestamp(student.importedAt)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{formatPKR(student.monthlyFee ?? 0)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{formatPKR(student.openingDueAmount ?? 0)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{formatPKR(paid)}</TableCell>
                <TableCell className="text-right whitespace-nowrap font-semibold text-destructive">{formatPKR(outstanding)}</TableCell>
                <TableCell><Badge variant={paid > 0 ? "secondary" : "destructive"} className="whitespace-nowrap">{paid > 0 ? "Partially Paid" : "Unpaid"}</Badge></TableCell>
                <TableCell className="text-right">{pendingPayments.length}</TableCell>
                <TableCell className="whitespace-nowrap">{showDate(firstPaymentDate)}</TableCell>
                <TableCell className="whitespace-nowrap">{showDate(lastPaymentDate)}</TableCell>
                <TableCell>
                  <Button variant="ghost" size="icon" title="View pending fee payments" aria-label={`View pending fee payments for ${student.name}`} onClick={() => setDetailStudentId(student.id)}>
                    <Eye className="h-4 w-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
        </CardContent>
      </Card>
      <Dialog open={Boolean(detail)} onOpenChange={(open) => { if (!open) setDetailStudentId(null); }}>
        <DialogContent className="max-w-[95vw] sm:max-w-6xl max-h-[90vh] overflow-y-auto" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Pending Fee Payments: {detail?.student.name}</DialogTitle></DialogHeader>
          {detail && <>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-y py-3">
              <div><dt className="text-sm text-muted-foreground">Pending Fee</dt><dd className="font-semibold">{formatPKR(detail.student.openingDueAmount ?? 0)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Pending Fee Paid</dt><dd className="font-semibold">{formatPKR(detail.paid)}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Outstanding Balance</dt><dd className="font-semibold text-destructive">{formatPKR(detail.outstanding)}</dd></div>
            </dl>
            <p className="text-sm text-muted-foreground break-all">Student ID: {detail.student.id}</p>
            {detail.pendingPayments.length === 0 ? <p className="py-6 text-center text-muted-foreground">No pending fee payments recorded.</p> :
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Payment Date</TableHead><TableHead>Record Created</TableHead><TableHead>Receipt</TableHead>
                  <TableHead>Fee Month</TableHead><TableHead className="text-right">Monthly / Fee Paid</TableHead>
                  <TableHead className="text-right">Pending Fee Paid</TableHead><TableHead>Mode</TableHead>
                  <TableHead>Collected By</TableHead><TableHead>Notes</TableHead><TableHead>Proof</TableHead><TableHead>Payment ID</TableHead>
                </TableRow></TableHeader>
                <TableBody>{detail.pendingPayments.map((payment, index) => <TableRow key={payment.id ?? index}>
                  <TableCell className="whitespace-nowrap">{showDate(payment.date)}</TableCell>
                  <TableCell className="whitespace-nowrap">{showTimestamp(payment.createdAt)}</TableCell>
                  <TableCell>{payment.receiptNumber || "Not recorded"}</TableCell>
                  <TableCell>{payment.feeMonth || "No month"}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{formatPKR(payment.amountPaid)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap font-semibold">{formatPKR(payment.pendingFeePaid ?? 0)}</TableCell>
                  <TableCell>{payment.paymentMode?.replace(/_/g, " ") || "Not recorded"}</TableCell>
                  <TableCell>{payment.collectedByEmail || payment.collectedBy || "Not recorded"}</TableCell>
                  <TableCell className="min-w-40 whitespace-pre-wrap break-words">{payment.notes || "-"}</TableCell>
                  <TableCell>{payment.proofImageUrl ? <a href={payment.proofImageUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">View proof</a> : "-"}</TableCell>
                  <TableCell className="text-xs">{payment.id || "Not recorded"}</TableCell>
                </TableRow>)}</TableBody>
              </Table>
            }
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
