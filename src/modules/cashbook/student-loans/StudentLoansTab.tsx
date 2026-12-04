import { DateInput } from "@/components/DateInput";
import { formatPortalDate, formatPortalDateTime } from "@/lib/formatDate";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { cashBookDateTime } from "../calculations";
import { issueStudentLoan, loadStudentLoans, repayStudentLoan } from "./repository";
import { cents, loanStatus, loanTotals, studentBalances, type StudentLoan } from "./model";
import { StudentLoanPicker } from "./StudentLoanPicker";
const money = (value: bigint) => {
    const absolute = value < 0n ? -value : value;
    const whole = new Intl.NumberFormat("en-PK").format(absolute / 100n);
    const fraction = absolute % 100n;
    return `Rs. ${value < 0n ? "-" : ""}${whole}${fraction ? "." + fraction.toString().padStart(2, "0") : ""}`;
};
const reference = (id: string) => id.slice(0, 8).toUpperCase();
export default function StudentLoansTab({ onBusyChange }: {
    onBusyChange?: (busy: boolean) => void;
}) {
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const queryKey = ["independent-student-loans", user?.id];
    const query = useQuery({
        queryKey, queryFn: loadStudentLoans, retry: false, refetchOnWindowFocus: false
    });
    const [selected, setSelected] = useState("all");
    const [page, setPage] = useState(0);
    const [historyPage, setHistoryPage] = useState(0);
    const [editor, setEditor] = useState<"issue" | StudentLoan | null>(null);
    const [studentId, setStudentId] = useState("");
    const [amount, setAmount] = useState("");
    const [date, setDate] = useState(cashBookDateTime().date);
    const [notes, setNotes] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const saveLock = useRef(false);
    const retry = useRef<{
        fingerprint: string;
        id: string;
    }>();
    const balances = useMemo(() => query.data ? studentBalances(query.data) : [], [query.data]);
    const visible = selected === "all" ? balances : balances.filter(student => student.id === selected);
    const totals = visible.reduce((sum, student) => ({ borrowed: sum.borrowed + student.borrowed, repaid: sum.repaid + student.repaid, outstanding: sum.outstanding + student.outstanding }), { borrowed: 0n, repaid: 0n, outstanding: 0n });
    const loans = (query.data?.loans ?? []).filter(loan => loan.student_reference === selected).sort((a, b) => b.issued_on.localeCompare(a.issued_on) || b.created_at.localeCompare(a.created_at));
    const repayments = query.data?.repayments ?? [];
    const selectedLoanIds = new Set(loans.map(loan => loan.id));
    const history = [
        ...loans.map(loan => ({
            id: loan.id, type: "Loan issued", date: loan.issued_on, created: loan.created_at, loan: loan.id, amount: cents(loan.amount), notes: loan.notes
        })),
        ...repayments.filter(payment => selectedLoanIds.has(payment.loan_id)).map(payment => ({
            id: payment.id, type: "Repayment", date: payment.paid_on, created: payment.created_at, loan: payment.loan_id, amount: cents(payment.amount), notes: payment.notes
        })),
    ].sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created) || b.id.localeCompare(a.id));
    const pages = Math.max(1, Math.ceil(visible.length / 20));
    const currentPage = Math.min(page, pages - 1);
    const historyPages = Math.max(1, Math.ceil(history.length / 20));
    const currentHistoryPage = Math.min(historyPage, historyPages - 1);
    function selectStudent(id: string) {
        setSelected(id);
        setPage(0);
        setHistoryPage(0);
    }
    function openEditor(next: "issue" | StudentLoan) {
        if (saveLock.current)
            return;
        setEditor(next);
        setStudentId(next === "issue" ? (query.data?.students.some(student => student.id === selected) ? selected : "") : next.student_reference);
        setAmount("");
        setDate(cashBookDateTime().date);
        setNotes("");
        setError("");
        retry.current = undefined;
    }
    async function submit(event: FormEvent) {
        event.preventDefault();
        if (saveLock.current || !editor)
            return;
        const value = Number(amount);
        if (!/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isFinite(value) || value <= 0 || value >= 1e12) {
            setError("Enter a positive amount with at most two decimal places.");
            return;
        }
        if (!date || date > cashBookDateTime().date) {
            setError("Select the actual payment date, today or earlier.");
            return;
        }
        if (editor === "issue" && !query.data?.students.some(student => student.id === studentId)) {
            setError("Select an existing student.");
            return;
        }
        if (editor !== "issue") {
            if (cents(value) > loanTotals(editor, repayments).outstanding) {
                setError("Repayment exceeds this loan's outstanding balance.");
                return;
            }
            if (date < editor.issued_on) {
                setError("Repayment date cannot be before the loan issue date.");
                return;
            }
        }
        const fingerprint = JSON.stringify({
            type: editor === "issue" ? "issue" : editor.id, studentId, amount: value, date, notes
        });
        if (retry.current && retry.current.fingerprint !== fingerprint) {
            setError("The last save was not confirmed. Retry the same details or close and check history before recording a different payment.");
            return;
        }
        retry.current ??= { fingerprint, id: crypto.randomUUID() };
        saveLock.current = true;
        setSaving(true);
        onBusyChange?.(true);
        setError("");
        let saved = false;
        try {
            if (editor === "issue")
                await issueStudentLoan({
                    studentId, amount: value, date, notes
                }, retry.current.id);
            else
                await repayStudentLoan({
                    loanId: editor.id, amount: value, date, notes
                }, retry.current.id);
            saved = true;
            setEditor(null);
            retry.current = undefined;
            selectStudent(studentId);
            toast.success(editor === "issue" ? "Student loan recorded" : "Loan repayment recorded");
        }
        catch (failure) {
            setError(failure instanceof Error ? failure.message : "Save failed. Retry the same details.");
        }
        finally {
            saveLock.current = false;
            setSaving(false);
            onBusyChange?.(false);
        }
        if (saved) {
            try {
                await queryClient.invalidateQueries({ queryKey });
            }
            catch {
                toast.error("Saved successfully. Refresh the loan register to see the latest balance.");
            }
        }
    }
    if (query.isPending)
        return <p className="py-8 text-center text-muted-foreground">Loading student loan register…</p>;
    if (query.error || !query.data)
        return <Card>
        <CardHeader>
        <CardTitle>Student Loans setup</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
        <p role="alert">{query.error?.message ?? "Could not load the student loan register."}</p>
        <Button variant="outline" onClick={() => void query.refetch()}>Reload Loans</Button>
        </CardContent>
        </Card>;
    const issuing = editor === "issue";
    const editBalance = editor && editor !== "issue" ? loanTotals(editor, repayments).outstanding : 0n;
    return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
    <h2 className="text-xl font-semibold">Student Loan Register</h2>
    <p className="text-sm text-muted-foreground">Independent loan and repayment records · PKR</p>
    </div>
      <div className="flex gap-2">
    <Button variant="outline" disabled={saving || query.isFetching} onClick={() => void query.refetch()}>Refresh Loans</Button>
    <Button disabled={saving || !query.data.students.length} onClick={() => openEditor("issue")}>Issue Student Loan</Button>
    </div>
    </div>
    <div className="grid gap-4 sm:grid-cols-3">
      <LoanSummary title="Total Borrowed" amount={totals.borrowed}/>
      <LoanSummary title="Total Repaid" amount={totals.repaid}/>
      <LoanSummary title="Outstanding Loans" amount={totals.outstanding}/>
    </div>
    <div className="max-w-lg space-y-2">
    <Label htmlFor="loan-student-filter">Student</Label>
    <StudentLoanPicker id="loan-student-filter" students={balances} value={selected} onChange={selectStudent} includeAll/>
    </div>
    <Card>
    <CardHeader>
    <CardTitle className="text-lg">Student Balances</CardTitle>
    </CardHeader>
    <CardContent>
      <Table>
    <TableHeader>
    <TableRow>
    <TableHead>Student</TableHead>
    <TableHead>Class</TableHead>
    <TableHead>Loans</TableHead>
    <TableHead className="text-right">Borrowed</TableHead>
    <TableHead className="text-right">Repaid</TableHead>
    <TableHead className="text-right">Outstanding</TableHead>
    <TableHead>Status</TableHead>
    <TableHead>Actions</TableHead>
    </TableRow>
    </TableHeader>
    <TableBody>
        {visible.slice(currentPage * 20, currentPage * 20 + 20).map(student => <TableRow key={student.id}>
          <TableCell>
        <span dir="auto" className="font-medium">{student.name}</span>
        <p className="text-xs text-muted-foreground">{student.student_code}{!student.available ? " · Archived student" : student.status !== "active" ? " · Inactive" : ""}</p>
        </TableCell>
          <TableCell dir="auto">{student.class_name}</TableCell>
        <TableCell>{student.loanCount}</TableCell>
          <TableCell className="whitespace-nowrap text-right">{money(student.borrowed)}</TableCell>
        <TableCell className="whitespace-nowrap text-right">{money(student.repaid)}</TableCell>
        <TableCell className="whitespace-nowrap text-right font-medium">{money(student.outstanding)}</TableCell>
          <TableCell>
        <Badge variant={student.outstanding > 0 ? "outline" : "secondary"}>{loanStatus(student.borrowed, student.repaid)}</Badge>
        </TableCell>
        <TableCell>
        <Button size="sm" variant="ghost" onClick={() => selectStudent(student.id)}>View History</Button>
        </TableCell>
        </TableRow>)}
        {!visible.length && <TableRow>
        <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">No students found.</TableCell>
        </TableRow>}
      </TableBody>
    </Table>
      <div className="mt-3 flex items-center justify-end gap-3 text-sm">
    <span>{visible.length} students · Page {currentPage + 1} of {pages}</span>
    <Button size="sm" variant="outline" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</Button>
    <Button size="sm" variant="outline" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next</Button>
    </div>
    </CardContent>
    </Card>
    {selected !== "all" && <>
      <Card>
        <CardHeader>
        <CardTitle className="text-lg">Loans for {balances.find(student => student.id === selected)?.name}</CardTitle>
        </CardHeader>
        <CardContent>
        <Table>
        <TableHeader>
        <TableRow>
        <TableHead>Loan / Date</TableHead>
        <TableHead>Notes</TableHead>
        <TableHead>Borrowed</TableHead>
        <TableHead>Repaid</TableHead>
        <TableHead>Outstanding</TableHead>
        <TableHead>Status</TableHead>
        <TableHead>Actions</TableHead>
        </TableRow>
        </TableHeader>
        <TableBody>{loans.map(loan => {
                const total = loanTotals(loan, repayments);
                return <TableRow key={loan.id}>
                <TableCell>
                <span className="font-mono text-xs">LN-{reference(loan.id)}</span>
                <p>{formatPortalDate(loan.issued_on)}</p>
                </TableCell>
                <TableCell className="max-w-72 whitespace-pre-wrap break-words" dir="auto">{loan.notes || "—"}</TableCell>
                <TableCell className="whitespace-nowrap">{money(total.borrowed)}</TableCell>
                <TableCell className="whitespace-nowrap">{money(total.repaid)}</TableCell>
                <TableCell className="whitespace-nowrap font-medium">{money(total.outstanding)}</TableCell>
                <TableCell>{loanStatus(total.borrowed, total.repaid)}</TableCell>
                <TableCell>
                <Button size="sm" variant="outline" disabled={saving || total.outstanding <= 0} onClick={() => openEditor(loan)} aria-label={`Record repayment for LN-${reference(loan.id)}`}>Record Repayment</Button>
                </TableCell>
                </TableRow>;
            })}{!loans.length && <TableRow>
            <TableCell colSpan={7} className="py-6 text-center text-muted-foreground">This student has no recorded loans.</TableCell>
            </TableRow>}</TableBody>
        </Table>
      </CardContent>
        </Card>
      <Card>
        <CardHeader>
        <CardTitle className="text-lg">Complete Loan & Repayment History</CardTitle>
        </CardHeader>
        <CardContent>
        <Table>
        <TableHeader>
        <TableRow>
        <TableHead>Date</TableHead>
        <TableHead>Activity</TableHead>
        <TableHead>Loan Reference</TableHead>
        <TableHead>Amount</TableHead>
        <TableHead>Notes</TableHead>
        </TableRow>
        </TableHeader>
        <TableBody>{history.slice(currentHistoryPage * 20, currentHistoryPage * 20 + 20).map(item => <TableRow key={`${item.type}-${item.id}`}>
            <TableCell className="whitespace-nowrap">{formatPortalDate(item.date)}<p className="text-xs text-muted-foreground">Recorded {formatPortalDateTime(item.created, undefined, true)}</p>
            </TableCell>
            <TableCell>{item.type}</TableCell>
            <TableCell className="font-mono text-xs">LN-{reference(item.loan)}</TableCell>
            <TableCell className="whitespace-nowrap">{money(item.amount)}</TableCell>
            <TableCell className="max-w-96 whitespace-pre-wrap break-words" dir="auto">{item.notes || "—"}</TableCell>
            </TableRow>)}{!history.length && <TableRow>
            <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">No loan history yet.</TableCell>
            </TableRow>}</TableBody>
        </Table>
        <div className="mt-3 flex items-center justify-end gap-3 text-sm">
        <span>Page {currentHistoryPage + 1} of {historyPages}</span>
        <Button size="sm" variant="outline" disabled={currentHistoryPage === 0} onClick={() => setHistoryPage(currentHistoryPage - 1)}>Previous History</Button>
        <Button size="sm" variant="outline" disabled={currentHistoryPage + 1 >= historyPages} onClick={() => setHistoryPage(currentHistoryPage + 1)}>Next History</Button>
        </div>
      </CardContent>
        </Card>
    </>}
    <Dialog open={Boolean(editor)} onOpenChange={open => {
        if (!open && !saveLock.current)
            setEditor(null);
    }}>
      <DialogContent>
    <DialogHeader>
    <DialogTitle>{issuing ? "Issue Student Loan" : "Record Loan Repayment"}</DialogTitle>
    <DialogDescription>{issuing ? "Record a loan in the separate student register." : `Loan ${editor ? reference(editor.id) : ""} · Outstanding ${money(editBalance)}`} If a save fails, retry the same details. Check history before starting again.</DialogDescription>
    </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
    <fieldset disabled={saving} className="space-y-4">
          {issuing && <div className="space-y-2">
        <Label htmlFor="issue-loan-student">Student</Label>
        <StudentLoanPicker id="issue-loan-student" students={query.data.students} value={studentId} onChange={setStudentId} disabled={saving}/>
        </div>}
          <div className="grid grid-cols-2 gap-3">
    <div className="space-y-2">
    <Label htmlFor="student-loan-amount">Amount (Rs.)</Label>
    <Input id="student-loan-amount" type="number" min="0.01" max={issuing ? "999999999999.99" : Number(editBalance) / 100} step="0.01" required value={amount} onChange={event => setAmount(event.target.value)}/>
    </div>
    <div className="space-y-2">
    <Label htmlFor="student-loan-date">{issuing ? "Date Issued" : "Date Repaid"}</Label>
    <DateInput id="student-loan-date" max={cashBookDateTime().date} min={editor && editor !== "issue" ? editor.issued_on : undefined} required value={date} onChange={event => setDate(event.target.value)}/>
    </div>
    </div>
          <div className="space-y-2">
    <Label htmlFor="student-loan-notes">Notes (optional)</Label>
    <Textarea id="student-loan-notes" maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)}/>
    </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
    <Button type="button" variant="outline" onClick={() => setEditor(null)}>Cancel</Button>
    <Button type="submit">{saving ? "Saving…" : issuing ? "Save Loan" : "Save Repayment"}</Button>
    </div>
        </fieldset>
    </form>
      </DialogContent>
    </Dialog>
  </div>;
}
function LoanSummary({ title, amount }: {
    title: string;
    amount: bigint;
}) {
    return <Card>
    <CardContent className="pt-5">
    <p className="text-sm text-muted-foreground">{title}</p>
    <p className="mt-1 text-2xl font-semibold">{money(amount)}</p>
    </CardContent>
    </Card>;
}
