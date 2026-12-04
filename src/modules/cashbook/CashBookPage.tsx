import { formatPortalDate, formatPortalDateTime } from "@/lib/formatDate";
import { DateInput } from "@/components/DateInput";
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDownCircle, ArrowUpCircle, BarChart3, BookOpen, ChevronLeft, ChevronRight, CreditCard, Download, Eye, FileDown, Pencil, Plus, RefreshCw, RotateCcw, Save, Search, Settings, Trash2, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CashBookExportDialog } from "./CashBookExportDialog";
import { CashBookCustomerFilter } from "./CashBookCustomerFilter";
import { getCashBookTeacherSource } from "./teacherSource";
import StudentLoansTab from "./student-loans/StudentLoansTab";
import { formatFeeMonth } from "@/lib/formatMonth";
import { useCashBook } from "./useCashBook";
import { addCashBookOption, deleteCashBookRecord, saveCashBookCustomer, saveCashBookSettings, saveCashBookTransaction } from "./repository";
import { cashBookDateTime, evaluateAmount, formatCashBookAmount, getCashBookRunningBalances, getCashBookTotals } from "./calculations";
import type { CashBookCustomer, CashBookData, CashBookSettings, CashBookTransaction, CustomerInput, EntryType, TransactionInput } from "./types";

type Run = (operation: () => Promise<void>) => Promise<unknown>;
type BalanceRow = CashBookTransaction & { runningBalance: number };
const emptyCustomer: CustomerInput = { name: "", phone: "", email: "", address: "", notes: "" };

export default function CashBookPage() {
  const cashBook = useCashBook();
  if (!cashBook.allowed) return <p className="py-8 text-center text-muted-foreground">Cash Book access is required.</p>;
  if (cashBook.isPending) return <p className="py-8 text-center text-muted-foreground">Loading Cash Book...</p>;
  if (!cashBook.data) return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Cash Book</h1>
      <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
        {cashBook.error?.message || "Cash Book could not be loaded."}
      </div>
      <Button variant="outline" onClick={() => void cashBook.refetch()} disabled={cashBook.isFetching}><RefreshCw className="mr-2 h-4 w-4" /> Retry</Button>
    </div>
  );
  return <CashBookWorkspace data={cashBook.data} run={cashBook.run} saving={cashBook.saving} refreshing={cashBook.isFetching} refresh={() => void cashBook.refetch()} refreshError={cashBook.isError ? cashBook.error?.message || "Refresh failed" : null} />;
}

function CashBookWorkspace({ data, run, saving, refreshing, refresh, refreshError }: { data: CashBookData; run: Run; saving: boolean; refreshing: boolean; refresh: () => void; refreshError: string | null }) {
  const [tab, setTab] = useState("entries");
  const [studentLoanSaving, setStudentLoanSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [paymentModeFilter, setPaymentModeFilter] = useState("cash");
  const [customerFilter, setCustomerFilter] = useState("all");
  const [month, setMonth] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [downloadingCustomer, setDownloadingCustomer] = useState(false);
  const customerDownloadLock = useRef(false);
  const [page, setPage] = useState(0);
  const [entriesPerPage, setEntriesPerPage] = useState(25);
  const [entryEditor, setEntryEditor] = useState<CashBookTransaction | "new" | null>(null);
  const [customerEditor, setCustomerEditor] = useState<CashBookCustomer | "new" | null>(null);
  const [viewEntry, setViewEntry] = useState<string | null>(null);
  const [viewCustomer, setViewCustomer] = useState<string | null>(null);
  const [deletion, setDeletion] = useState<{ table: "cashbook_customers" | "cashbook_transactions"; id: string; label: string } | null>(null);
  const money = (amount: number) => formatCashBookAmount(amount, data.settings.currency);
  const months = useMemo(() => [...new Set([
    ...data.transactions.map((entry) => entry.transaction_date.slice(0, 7)),
    ...(month ? [month] : []),
  ])].sort().reverse(), [data.transactions, month]);
  const changeMonth = (value: string) => { setMonth(value); setPage(0); };
  const categoryOptions = useMemo(() => [...new Map([
    "Salary", "Advance Salary", "Teacher Loan", ...data.categories.map(item => item.name), ...data.transactions.map(entry => entry.category),
  ].map(name => name.trim()).filter(Boolean).map(name => [name.toLowerCase(), name])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([key, label]) => ({ value: `category:${key}`, label })), [data.categories, data.transactions]);
  const monthTransactions = useMemo(() => data.transactions.filter((entry) => !month || entry.transaction_date.slice(0, 7) === month), [data.transactions, month]);
  const summaryTransactions = useMemo(() => monthTransactions.filter(entry =>
    (paymentModeFilter === "all" || entry.payment_mode.trim().toLowerCase() === paymentModeFilter) &&
    (categoryFilter === "all" || `category:${entry.category.trim().toLowerCase()}` === categoryFilter)
  ), [monthTransactions, paymentModeFilter, categoryFilter]);
  const totals = useMemo(() => getCashBookTotals(summaryTransactions), [summaryTransactions]);
  const invalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return getCashBookRunningBalances(summaryTransactions.filter((entry) =>
      !invalidDateRange && (!fromDate || entry.transaction_date >= fromDate) && (!toDate || entry.transaction_date <= toDate) &&
      (type === "all" || entry.type === type) && (customerFilter === "all" || entry.customer_id === customerFilter) &&
      (!query || [entry.customer_name, entry.category, entry.payment_mode, entry.remarks, String(entry.amount)].some((value) => value.toLowerCase().includes(query)))
    ));
  }, [summaryTransactions, search, type, customerFilter, fromDate, toDate, invalidDateRange]);
  const pages = Math.max(1, Math.ceil(rows.length / entriesPerPage));
  const currentPage = Math.min(page, pages - 1);
  const selectedEntry = data.transactions.find((entry) => entry.id === viewEntry);
  const selectedEntrySource = selectedEntry ? getCashBookTeacherSource(selectedEntry) : null;
  const selectedCustomer = data.customers.find((customer) => customer.id === viewCustomer);
  const customerEntries = monthTransactions.filter((entry) => entry.customer_id === viewCustomer);

  async function downloadCustomerPdf(customerId: string) {
    if (customerDownloadLock.current) return;
    const customer = data.customers.find(item => item.id === customerId);
    if (!customer) return;
    const entries = getCashBookRunningBalances(monthTransactions.filter(entry => entry.customer_id === customerId));
    if (!entries.length) { toast.error("No entries for this customer in the selected month."); return; }
    customerDownloadLock.current = true;
    setDownloadingCustomer(true);
    try {
      const { downloadCashBookPdf } = await import("./exportPdf");
      await downloadCashBookPdf(`cashbook-customer-${customer.id}-${month || "all-dates"}.pdf`, {
        entries, customer, settings: data.settings, period: month ? formatFeeMonth(month) : "All Dates",
      });
    } catch { toast.error("Customer PDF download failed. Please try again."); }
    finally { customerDownloadLock.current = false; setDownloadingCustomer(false); }
  }

  async function perform(operation: () => Promise<void>, message: string, after?: () => void) {
    try { await run(operation); toast.success(message); after?.(); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Cash Book operation failed."); }
  }

  const reportNames = [...new Set([...data.categories.map((item) => item.name), ...monthTransactions.map((entry) => entry.category)])].sort();
  const modeNames = [...new Set([...data.paymentModes.map((item) => item.name), ...monthTransactions.map((entry) => entry.payment_mode)])].sort();

  return (
    <div className="min-w-0 space-y-6">
      {refreshError && <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Cash Book data could not be refreshed. Use Refresh Cash Book to retry. {refreshError}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-foreground">Cash Book</h1><p className="text-sm text-muted-foreground">{data.settings.business_name} - {data.settings.currency}</p></div>
        {tab !== "loans" && <div className="flex flex-wrap items-center gap-2">
          <IconAction label="Refresh Cash Book" disabled={saving || refreshing} onClick={refresh}><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /></IconAction>
          <Button size="sm" variant="outline" onClick={() => setExportOpen(true)} disabled={!data.transactions.length}><Download className="mr-2 h-4 w-4" /> Export</Button>
          <Button size="sm" onClick={() => setEntryEditor("new")} disabled={saving}><Plus className="mr-2 h-4 w-4" /> New Entry</Button>
        </div>}
      </div>

      {tab !== "loans" && <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Summary label="Cash In" amount={money(totals.cashIn)} icon={<ArrowDownCircle className="h-4 w-4 text-primary" />} tone="text-primary" />
        <Summary label="Cash Out" amount={money(totals.cashOut)} icon={<ArrowUpCircle className="h-4 w-4 text-destructive" />} tone="text-destructive" />
        <Summary label="Net Balance" amount={money(totals.balance)} icon={<Wallet className="h-4 w-4" />} tone={totals.balance < 0 ? "text-destructive" : "text-foreground"} />
      </div>}

      <Tabs value={tab} onValueChange={value => { if (!studentLoanSaving) setTab(value); }} className="min-w-0">
        <TabsList className="h-auto max-w-full flex-wrap justify-start gap-1">
          {[{ value: "entries", label: "Entries", icon: BookOpen }, { value: "reports", label: "Reports", icon: BarChart3 }, { value: "customers", label: "Customers", icon: Users }, { value: "loans", label: "Loans", icon: Wallet }, { value: "modes", label: "Payment Modes", icon: CreditCard }, { value: "settings", label: "Settings", icon: Settings }].map((item) => (
            <TabsTrigger key={item.value} value={item.value} disabled={studentLoanSaving && item.value !== "loans"}><item.icon className="mr-2 h-4 w-4" />{item.label}</TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="loans" className="mt-6"><StudentLoansTab onBusyChange={setStudentLoanSaving} /></TabsContent>
        <TabsContent value="entries" className="mt-6 space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <Field id="cashbook-search" label="Search" className="w-full sm:w-72"><div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" /><Input id="cashbook-search" value={search} className="pl-9" placeholder="Customer, category or remarks" onChange={(event) => { setSearch(event.target.value); setPage(0); }} /></div></Field>
            <Field id="cashbook-type" label="Type" className="w-full sm:w-44"><Choice id="cashbook-type" value={type} onChange={(value) => { setType(value); setPage(0); }} items={[{ value: "all", label: "All Entries" }, { value: "cash_in", label: "Cash In" }, { value: "cash_out", label: "Cash Out" }]} /></Field>
            <Field id="cashbook-payment-mode-filter" label="Payment Mode" className="w-full sm:w-44"><Choice id="cashbook-payment-mode-filter" value={paymentModeFilter} onChange={(value) => { setPaymentModeFilter(value); setPage(0); }} items={[{ value: "all", label: "Both" }, { value: "cash", label: "Cash" }, { value: "online", label: "Online" }, { value: "bank transfer", label: "Bank Transfer" }]} /></Field>
            <Field id="cashbook-category-filter" label="Category" className="w-full sm:w-52"><Choice id="cashbook-category-filter" value={categoryFilter} onChange={value => { setCategoryFilter(value); setPage(0); }} items={[{ value: "all", label: "All Categories" }, ...categoryOptions]} /></Field>
            <Field id="cashbook-customer-filter" label="Customer" className="w-full sm:w-56"><CashBookCustomerFilter id="cashbook-customer-filter" value={customerFilter} onChange={value => { setCustomerFilter(value); setPage(0); }} customers={data.customers} /></Field>
            <MonthFilter id="cashbook-month" value={month} onChange={changeMonth} months={months} />
            <Field id="cashbook-from-date" label="From Date" className="w-full sm:w-44"><DateInput id="cashbook-from-date" value={fromDate} aria-invalid={invalidDateRange} aria-describedby={invalidDateRange ? "cashbook-date-error" : undefined} onValueChange={(date) => { setFromDate(date); setPage(0); }} /></Field>
            <Field id="cashbook-to-date" label="To Date" className="w-full sm:w-44"><DateInput id="cashbook-to-date" value={toDate} aria-invalid={invalidDateRange} aria-describedby={invalidDateRange ? "cashbook-date-error" : undefined} onValueChange={(date) => { setToDate(date); setPage(0); }} /></Field>
            <IconAction label="Clear date filter" disabled={!fromDate && !toDate} onClick={() => { setFromDate(""); setToDate(""); setPage(0); }}><RotateCcw className="h-4 w-4" /></IconAction>
          </div>
          {invalidDateRange && <p id="cashbook-date-error" role="alert" className="text-sm text-destructive">From date must be on or before To date.</p>}
          <Card className="min-w-0">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2"><CardTitle className="text-lg">Cash Book Entries</CardTitle><span className="text-sm text-muted-foreground">{rows.length} entries</span></CardHeader>
            <CardContent>
              <EntryTable rows={rows.slice(currentPage * entriesPerPage, (currentPage + 1) * entriesPerPage)} money={money} onView={setViewEntry} onCustomer={setViewCustomer} onCustomerPdf={id => void downloadCustomerPdf(id)} downloadingPdf={downloadingCustomer} onEdit={setEntryEditor} onDelete={(entry) => setDeletion({ table: "cashbook_transactions", id: entry.id, label: `${entry.type === "cash_in" ? "Cash In" : "Cash Out"} of ${money(entry.amount)}` })} disabled={saving} />
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Label htmlFor="cashbook-entries-per-page" className="text-sm text-muted-foreground">Entries per page</Label>
                  <div className="w-24"><Choice id="cashbook-entries-per-page" value={String(entriesPerPage)} onChange={value => { const size = Number(value); if ([25, 50, 100].includes(size)) { setEntriesPerPage(size); setPage(0); } }} items={[25, 50, 100].map(size => ({ value: String(size), label: String(size) }))} /></div>
                  <p className="text-sm text-muted-foreground">Page {currentPage + 1} of {pages}</p>
                </div>
                <div className="flex gap-2"><IconAction label="Previous entries page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft className="h-4 w-4" /></IconAction><IconAction label="Next entries page" disabled={currentPage === pages - 1} onClick={() => setPage(currentPage + 1)}><ChevronRight className="h-4 w-4" /></IconAction></div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reports" className="mt-6 space-y-4">
          <div className="flex flex-wrap items-end gap-4"><MonthFilter id="cashbook-report-month" value={month} onChange={changeMonth} months={months} /></div>
          <Card><CardHeader><CardTitle className="text-lg">Category Report</CardTitle></CardHeader><CardContent>
            <Table><TableHeader><TableRow><TableHead>Category</TableHead><TableHead className="text-right">Entries</TableHead><TableHead className="text-right">Cash In</TableHead><TableHead className="text-right">Cash Out</TableHead><TableHead className="text-right">Total Activity</TableHead><TableHead className="text-right">Net Balance</TableHead></TableRow></TableHeader>
              <TableBody>{reportNames.map((name) => { const report = getCashBookTotals(monthTransactions.filter((entry) => entry.category === name)); return <TableRow key={name}><TableCell>{name}</TableCell><TableCell className="text-right">{report.count}</TableCell><TableCell className="whitespace-nowrap text-right text-primary">{money(report.cashIn)}</TableCell><TableCell className="whitespace-nowrap text-right text-destructive">{money(report.cashOut)}</TableCell><TableCell className="whitespace-nowrap text-right">{money(report.cashIn + report.cashOut)}</TableCell><TableCell className="whitespace-nowrap text-right font-medium">{money(report.balance)}</TableCell></TableRow>; })}</TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="customers" className="mt-6">
          <Card><CardHeader className="flex-row flex-wrap items-center justify-between gap-3"><CardTitle className="text-lg">Customer Directory</CardTitle><Button size="sm" onClick={() => setCustomerEditor("new")} disabled={saving}><Plus className="mr-2 h-4 w-4" /> Add Customer</Button></CardHeader><CardContent>
            <Table><TableHeader><TableRow><TableHead>Customer</TableHead><TableHead>Phone</TableHead><TableHead>Email</TableHead><TableHead className="text-right">Entries</TableHead><TableHead className="text-right">Balance</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>
              {!data.customers.length && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">No customers saved yet.</TableCell></TableRow>}
              {data.customers.map((customer) => { const summary = getCashBookTotals(monthTransactions.filter((entry) => entry.customer_id === customer.id)); return <TableRow key={customer.id}>
                <TableCell className="min-w-40"><button onClick={() => setViewCustomer(customer.id)} className="text-left font-medium text-primary hover:underline" dir="auto">{customer.name}</button><p className="text-xs text-muted-foreground">{customer.address}</p></TableCell><TableCell className="whitespace-nowrap">{customer.phone || "-"}</TableCell><TableCell>{customer.email || "-"}</TableCell><TableCell className="text-right">{summary.count}</TableCell><TableCell className="whitespace-nowrap text-right font-medium">{money(summary.balance)}</TableCell>
                <TableCell className="whitespace-nowrap text-right"><IconAction label={`Download customer PDF for ${customer.name}`} disabled={downloadingCustomer || !summary.count} onClick={() => void downloadCustomerPdf(customer.id)}><FileDown className="h-4 w-4" /></IconAction><IconAction label={`Edit customer ${customer.name}`} disabled={saving} onClick={() => setCustomerEditor(customer)}><Pencil className="h-4 w-4" /></IconAction><IconAction label={`Delete customer ${customer.name}`} disabled={saving} onClick={() => setDeletion({ table: "cashbook_customers", id: customer.id, label: customer.name })}><Trash2 className="h-4 w-4 text-destructive" /></IconAction></TableCell>
              </TableRow>; })}
            </TableBody></Table>
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="modes" className="mt-6 space-y-4">
          <OptionForm label="Payment Mode" saving={saving} onAdd={(name, reset) => perform(() => addCashBookOption("cashbook_payment_modes", name), "Payment mode added", reset)} />
          <Card><CardHeader><CardTitle className="text-lg">Payment Modes</CardTitle></CardHeader><CardContent>
            <Table><TableHeader><TableRow><TableHead>Mode</TableHead><TableHead className="text-right">Entries</TableHead><TableHead className="text-right">Cash In</TableHead><TableHead className="text-right">Cash Out</TableHead><TableHead className="text-right">Balance</TableHead></TableRow></TableHeader><TableBody>
              {modeNames.map((name) => { const summary = getCashBookTotals(monthTransactions.filter((entry) => entry.payment_mode === name)); return <TableRow key={name}><TableCell>{name}</TableCell><TableCell className="text-right">{summary.count}</TableCell><TableCell className="whitespace-nowrap text-right text-primary">{money(summary.cashIn)}</TableCell><TableCell className="whitespace-nowrap text-right text-destructive">{money(summary.cashOut)}</TableCell><TableCell className="whitespace-nowrap text-right font-medium">{money(summary.balance)}</TableCell></TableRow>; })}
            </TableBody></Table>
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="settings" className="mt-6 space-y-6">
          <SettingsForm key={data.settings.updated_at} settings={data.settings} saving={saving} onSave={(settings) => perform(() => saveCashBookSettings(settings), "Cash Book settings saved")} />
          <Card><CardHeader><CardTitle className="text-lg">Categories</CardTitle></CardHeader><CardContent className="space-y-4">
            <OptionForm label="Category" saving={saving} onAdd={(name, reset) => perform(() => addCashBookOption("cashbook_categories", name), "Category added", reset)} />
            <div className="flex flex-wrap gap-2">{data.categories.map((category) => <Badge key={category.id} variant="secondary">{category.name}</Badge>)}</div>
          </CardContent></Card>
        </TabsContent>
      </Tabs>

      {exportOpen && <CashBookExportDialog transactions={data.transactions} initialMonth={month} settings={data.settings} customers={data.customers} onClose={() => setExportOpen(false)} />}

      <Dialog open={Boolean(entryEditor)} onOpenChange={(open) => { if (!open && !saving) setEntryEditor(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" aria-describedby={undefined}
          onInteractOutside={event => event.preventDefault()} onEscapeKeyDown={event => event.preventDefault()}>
          <DialogHeader><DialogTitle>{entryEditor === "new" ? "New Cash Book Entry" : "Edit Cash Book Entry"}</DialogTitle></DialogHeader>
          {entryEditor && <EntryForm key={entryEditor === "new" ? "new" : entryEditor.id} entry={entryEditor === "new" ? undefined : entryEditor} data={data} saving={saving} onCustomer={() => setCustomerEditor("new")} onSave={(input, reset) => perform(() => saveCashBookTransaction(input, entryEditor === "new" ? undefined : entryEditor.id), "Cash Book entry saved", () => { if (entryEditor === "new") reset(); })} />}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(customerEditor)} onOpenChange={(open) => { if (!open && !saving) setCustomerEditor(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>{customerEditor === "new" ? "Add Customer" : "Edit Customer"}</DialogTitle></DialogHeader>
          {customerEditor && <CustomerForm key={customerEditor === "new" ? "new" : customerEditor.id} customer={customerEditor === "new" ? undefined : customerEditor} saving={saving} onSave={(input) => perform(() => saveCashBookCustomer(input, customerEditor === "new" ? undefined : customerEditor.id), "Customer saved", () => setCustomerEditor(null))} />}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(selectedEntry)} onOpenChange={(open) => { if (!open) setViewEntry(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Cash Book Entry</DialogTitle></DialogHeader>
          {selectedEntry && <>
            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <Detail label="Type">{selectedEntry.type === "cash_in" ? "Cash In" : "Cash Out"}</Detail><Detail label="Amount">{money(selectedEntry.amount)}</Detail><Detail label="Date">{formatPortalDate(selectedEntry.transaction_date)}</Detail><Detail label="Time">{selectedEntry.transaction_time.slice(0, 5)}</Detail><Detail label="Customer">{selectedEntry.customer_id ? <button className="text-primary hover:underline" onClick={() => { setViewEntry(null); setViewCustomer(selectedEntry.customer_id); }}>{selectedEntry.customer_name}</button> : selectedEntry.customer_name}</Detail><Detail label="Category">{selectedEntry.category}</Detail><Detail label="Payment Mode">{selectedEntry.payment_mode}</Detail><Detail label="Created">{formatPortalDateTime(selectedEntry.created_at, undefined, true)}</Detail><Detail label="Remarks">{selectedEntry.remarks || "-"}</Detail>
              {selectedEntrySource && <Detail label={`${selectedEntrySource.label} Reference`}>{selectedEntrySource.id}</Detail>}
            </dl>{!selectedEntrySource && <Button onClick={() => { setEntryEditor(selectedEntry); setViewEntry(null); }} disabled={saving}><Pencil className="mr-2 h-4 w-4" /> Edit Entry</Button>}
          </>}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(selectedCustomer)} onOpenChange={(open) => { if (!open) setViewCustomer(null); }}>
        <DialogContent className="max-h-[90vh] max-w-[95vw] overflow-y-auto sm:max-w-5xl" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>{selectedCustomer?.name}</DialogTitle></DialogHeader>
          {selectedCustomer && <>
            <div><Button size="sm" variant="outline" disabled={downloadingCustomer || !customerEntries.length} onClick={() => void downloadCustomerPdf(selectedCustomer.id)}><FileDown className="mr-2 h-4 w-4" />{downloadingCustomer ? "Preparing PDF..." : "Download Customer PDF"}</Button></div>
            <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2"><Detail label="Phone">{selectedCustomer.phone || "-"}</Detail><Detail label="Email">{selectedCustomer.email || "-"}</Detail><Detail label="Address">{selectedCustomer.address || "-"}</Detail><Detail label="Notes">{selectedCustomer.notes || "-"}</Detail></dl>
            <div className="flex flex-wrap items-center justify-between gap-3 border-y py-3"><span className="text-sm font-medium">Balance: {money(getCashBookTotals(customerEntries).balance)}</span><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => { setCustomerEditor(selectedCustomer); setViewCustomer(null); }} disabled={saving}><Pencil className="mr-2 h-4 w-4" /> Edit Customer</Button><Button size="sm" variant="outline" onClick={() => { setCustomerFilter(selectedCustomer.id); setSearch(""); setType("all"); setPage(0); setTab("entries"); setViewCustomer(null); }}>View Entries</Button></div></div>
            <EntryTable rows={getCashBookRunningBalances(customerEntries)} money={money} onView={(id) => { setViewCustomer(null); setViewEntry(id); }} disabled={saving} />
          </>}
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deletion)} onOpenChange={(open) => { if (!open && !saving) setDeletion(null); }}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete Cash Book Record?</AlertDialogTitle><AlertDialogDescription>{deletion?.label}. {deletion?.table === "cashbook_customers" ? "Existing Cash Book entries will retain the customer name and amount." : "This entry will be permanently removed from Cash Book balances."}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel><AlertDialogAction disabled={saving} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={(event) => { event.preventDefault(); if (deletion) void perform(() => deleteCashBookRecord(deletion.table, deletion.id), "Cash Book record deleted", () => setDeletion(null)); }}>{saving ? "Deleting..." : "Delete"}</AlertDialogAction>
        </AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Summary({ label, amount, icon, tone }: { label: string; amount: string; icon: ReactNode; tone: string }) {
  return <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">{icon}{label}</CardTitle></CardHeader><CardContent><p className={`break-words text-2xl font-bold ${tone}`}>{amount}</p></CardContent></Card>;
}

function Field({ id, label, children, className = "" }: { id: string; label: string; children: ReactNode; className?: string }) {
  return <div className={`min-w-0 space-y-2 ${className}`}><Label htmlFor={id} className="text-sm font-medium text-muted-foreground">{label}</Label>{children}</div>;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words font-medium">{children}</dd></div>;
}

function MonthFilter({ id, value, onChange, months }: { id: string; value: string; onChange: (value: string) => void; months: string[] }) {
  return <Field id={id} label="Month" className="w-full sm:w-40"><Choice id={id} value={value || "all"} onChange={(next) => onChange(next === "all" ? "" : next)} items={[{ value: "all", label: "All Months" }, ...months.map((month) => ({ value: month, label: formatFeeMonth(month) }))]} /></Field>;
}

function Choice({ id, value, onChange, items }: { id: string; value: string; onChange: (value: string) => void; items: { value: string; label: string }[] }) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger id={id}><SelectValue placeholder="Select..." /></SelectTrigger><SelectContent>{items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select>;
}

function IconAction({ label, children, onClick, disabled }: { label: string; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return <Tooltip><TooltipTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label={label} disabled={disabled} onClick={onClick}>{children}</Button></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
}

function EntryTable({ rows, money, onView, onCustomer, onCustomerPdf, downloadingPdf, onEdit, onDelete, disabled }: { rows: BalanceRow[]; money: (amount: number) => string; onView: (id: string) => void; onCustomer?: (id: string) => void; onCustomerPdf?: (id: string) => void; downloadingPdf?: boolean; onEdit?: (entry: CashBookTransaction) => void; onDelete?: (entry: CashBookTransaction) => void; disabled: boolean }) {
  return <Table className="min-w-[1050px] [&_th]:whitespace-nowrap"><TableHeader><TableRow><TableHead>Date / Time</TableHead><TableHead>Customer</TableHead><TableHead>Remarks</TableHead><TableHead>Category</TableHead><TableHead>Mode</TableHead><TableHead>Type</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Running Balance</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>
    {!rows.length && <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">No Cash Book entries found.</TableCell></TableRow>}
    {rows.map((entry) => <TableRow key={entry.id}>
      <TableCell className="whitespace-nowrap">{formatPortalDate(entry.transaction_date)}<p className="text-xs text-muted-foreground">{entry.transaction_time.slice(0, 5)}</p></TableCell>
      <TableCell className="min-w-44 max-w-72">{entry.customer_id && onCustomer ? <button className="text-left font-medium text-primary hover:underline" dir="auto" onClick={() => onCustomer(entry.customer_id!)}>{entry.customer_name}</button> : <span dir="auto" className="font-medium">{entry.customer_name}</span>}{getCashBookTeacherSource(entry) && <Badge variant="outline" className="ml-2">{getCashBookTeacherSource(entry)!.label}-linked</Badge>}</TableCell>
      <TableCell className="min-w-56 max-w-96 whitespace-pre-wrap break-words text-sm text-muted-foreground" dir="auto">{entry.remarks || "—"}</TableCell>
      <TableCell>{entry.category}</TableCell><TableCell>{entry.payment_mode}</TableCell><TableCell><Badge className="whitespace-nowrap" variant={entry.type === "cash_in" ? "secondary" : "destructive"}>{entry.type === "cash_in" ? "Cash In" : "Cash Out"}</Badge></TableCell><TableCell className={`whitespace-nowrap text-right font-semibold ${entry.type === "cash_in" ? "text-primary" : "text-destructive"}`}>{money(entry.amount)}</TableCell><TableCell className="whitespace-nowrap text-right font-medium">{money(entry.runningBalance)}</TableCell>
      <TableCell className="whitespace-nowrap text-right"><IconAction label={`View entry for ${entry.customer_name}`} onClick={() => onView(entry.id)}><Eye className="h-4 w-4" /></IconAction>{entry.customer_id && onCustomerPdf && <IconAction label={`Download customer PDF for ${entry.customer_name}`} disabled={downloadingPdf} onClick={() => onCustomerPdf(entry.customer_id!)}><FileDown className="h-4 w-4" /></IconAction>}{onEdit && !getCashBookTeacherSource(entry) && <IconAction label={`Edit entry for ${entry.customer_name}`} disabled={disabled} onClick={() => onEdit(entry)}><Pencil className="h-4 w-4" /></IconAction>}{onDelete && !getCashBookTeacherSource(entry) && <IconAction label={`Delete entry for ${entry.customer_name}`} disabled={disabled} onClick={() => onDelete(entry)}><Trash2 className="h-4 w-4 text-destructive" /></IconAction>}</TableCell>
    </TableRow>)}
  </TableBody></Table>;
}

function EntryForm({ entry, data, saving, onSave, onCustomer }: { entry?: CashBookTransaction; data: CashBookData; saving: boolean; onCustomer: () => void; onSave: (input: TransactionInput, reset: () => void) => Promise<void> }) {
  const fresh = () => {
    const now = cashBookDateTime();
    return {
      type: entry?.type ?? "cash_out" as EntryType,
      transaction_date: now.date, transaction_time: now.time, amount: "",
      customer_id: "",
      category: data.categories.find((item) => item.name === "Sales")?.name ?? data.categories[0]?.name ?? "",
      payment_mode: data.paymentModes.find((item) => item.name === "Cash")?.name ?? data.paymentModes[0]?.name ?? "",
      remarks: "",
    };
  };
  const [form, setForm] = useState(() => entry ? { type: entry.type, transaction_date: entry.transaction_date, transaction_time: entry.transaction_time.slice(0, 5), amount: String(entry.amount), customer_id: entry.customer_id ?? "", category: entry.category, payment_mode: entry.payment_mode, remarks: entry.remarks } : fresh());
  const [error, setError] = useState("");
  const submitLock = useRef(false);
  const amountInput = useRef<HTMLInputElement>(null);
  const amount = evaluateAmount(form.amount);
  const update = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current || saving) return;
    const customer = data.customers.find((item) => item.id === form.customer_id);
    if ((form.customer_id && !customer) || amount === null || amount <= 0 || amount >= 1e13 || !form.category || !form.payment_mode) { setError("Select a valid category and payment mode and enter a valid positive amount."); return; }
    setError("");
    const customerName = customer?.name ?? (entry?.customer_id === null ? entry.customer_name : "No customer");
    submitLock.current = true;
    try {
      await onSave({ ...form, amount, customer_id: customer?.id ?? null, customer_name: customerName }, () => {
        setForm({ ...fresh(), type: form.type, transaction_date: form.transaction_date, category: form.category, payment_mode: form.payment_mode });
        setTimeout(() => amountInput.current?.focus(), 0);
      });
    } finally { submitLock.current = false; }
  }
  const categoryNames = [...new Set([...data.categories.map((item) => item.name), ...(entry ? [entry.category] : [])])];
  const modeNames = [...new Set([...data.paymentModes.map((item) => item.name), ...(entry ? [entry.payment_mode] : [])])];
  return <form onSubmit={(event) => void submit(event)} className="space-y-4">
    <fieldset disabled={saving} className="min-w-0 space-y-4">
      <ToggleGroup type="single" variant="outline" value={form.type} onValueChange={(value) => { if (value) update("type", value); }} aria-label="Entry type" className="justify-start"><ToggleGroupItem value="cash_in" aria-label="Cash In"><ArrowDownCircle className="mr-2 h-4 w-4 text-primary" />Cash In</ToggleGroupItem><ToggleGroupItem value="cash_out" aria-label="Cash Out"><ArrowUpCircle className="mr-2 h-4 w-4 text-destructive" />Cash Out</ToggleGroupItem></ToggleGroup>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field id="cb-entry-date" label="Date"><DateInput id="cb-entry-date" required value={form.transaction_date} onChange={(event) => update("transaction_date", event.target.value)} /></Field><Field id="cb-entry-time" label="Time"><Input id="cb-entry-time" type="time" required value={form.transaction_time} onChange={(event) => update("transaction_time", event.target.value)} /></Field></div>
      <Field id="cb-entry-amount" label="Amount"><Input ref={amountInput} id="cb-entry-amount" required autoComplete="off" value={form.amount} onChange={(event) => update("amount", event.target.value)} placeholder="0.00" /><output className="block text-sm text-muted-foreground">{amount === null ? (form.amount ? "Invalid amount" : formatCashBookAmount(0, data.settings.currency)) : formatCashBookAmount(amount, data.settings.currency)}</output></Field>
      <Field id="cb-entry-customer" label="Customer (optional)"><Choice id="cb-entry-customer" value={form.customer_id || "none"} onChange={(value) => update("customer_id", value === "none" ? "" : value)} items={[{ value: "none", label: "No customer" }, ...data.customers.map((item) => ({ value: item.id, label: item.name }))]} /></Field>
      {!data.customers.length && <Button type="button" variant="outline" onClick={onCustomer}><Plus className="mr-2 h-4 w-4" /> Add Customer</Button>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field id="cb-entry-category" label="Category"><Choice id="cb-entry-category" value={form.category} onChange={(value) => update("category", value)} items={categoryNames.map((name) => ({ value: name, label: name }))} /></Field><Field id="cb-entry-mode" label="Payment Mode"><Choice id="cb-entry-mode" value={form.payment_mode} onChange={(value) => update("payment_mode", value)} items={modeNames.map((name) => ({ value: name, label: name }))} /></Field></div>
      <Field id="cb-entry-remarks" label="Remarks"><Textarea id="cb-entry-remarks" value={form.remarks} onChange={(event) => update("remarks", event.target.value)} rows={3} /></Field>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2"><Button type="submit"><Save className="mr-2 h-4 w-4" />{saving ? "Saving..." : entry ? "Update Entry" : "Save Entry"}</Button></div>
    </fieldset>
  </form>;
}

function CustomerForm({ customer, saving, onSave }: { customer?: CashBookCustomer; saving: boolean; onSave: (input: CustomerInput) => Promise<void> }) {
  const [form, setForm] = useState<CustomerInput>(() => customer ? { name: customer.name, phone: customer.phone, email: customer.email, address: customer.address, notes: customer.notes } : { ...emptyCustomer });
  return <form onSubmit={(event) => { event.preventDefault(); void onSave(form); }} className="space-y-4"><fieldset disabled={saving} className="min-w-0 space-y-4">
    {([{ key: "name", label: "Customer Name", type: "text" }, { key: "phone", label: "Phone", type: "tel" }, { key: "email", label: "Email", type: "email" }, { key: "address", label: "Address", type: "text" }] as const).map((field) => <Field key={field.key} id={`cb-customer-${field.key}`} label={field.label}><Input id={`cb-customer-${field.key}`} type={field.type} value={form[field.key]} required={field.key === "name"} maxLength={field.key === "name" ? 200 : undefined} onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))} /></Field>)}
    <Field id="cb-customer-notes" label="Notes"><Textarea id="cb-customer-notes" value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} rows={3} /></Field><Button type="submit"><Save className="mr-2 h-4 w-4" />{saving ? "Saving..." : "Save Customer"}</Button>
  </fieldset></form>;
}

function OptionForm({ label, saving, onAdd }: { label: string; saving: boolean; onAdd: (name: string, reset: () => void) => Promise<void> }) {
  const [name, setName] = useState("");
  const id = `cb-new-${label.toLowerCase().replace(/ /g, "-")}`;
  return <form onSubmit={(event) => { event.preventDefault(); void onAdd(name, () => setName("")); }} className="flex flex-wrap items-end gap-3"><Field id={id} label={label} className="w-full sm:w-72"><Input id={id} value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required disabled={saving} /></Field><Button type="submit" disabled={saving || !name.trim()}><Plus className="mr-2 h-4 w-4" /> Add {label}</Button></form>;
}

function SettingsForm({ settings, saving, onSave }: { settings: CashBookSettings; saving: boolean; onSave: (input: Pick<CashBookSettings, "business_name" | "currency">) => Promise<void> }) {
  const [businessName, setBusinessName] = useState(settings.business_name);
  const [currency, setCurrency] = useState(settings.currency);
  return <Card><CardHeader><CardTitle className="text-lg">Cash Book Settings</CardTitle></CardHeader><CardContent><form onSubmit={(event) => { event.preventDefault(); void onSave({ business_name: businessName, currency }); }} className="space-y-4"><fieldset disabled={saving} className="min-w-0 space-y-4"><div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field id="cb-business-name" label="Business Name"><Input id="cb-business-name" required maxLength={200} value={businessName} onChange={(event) => setBusinessName(event.target.value)} /></Field><Field id="cb-currency" label="Currency Code"><Input id="cb-currency" required maxLength={3} pattern="[A-Z]{3}" value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} /></Field></div><Button type="submit"><Save className="mr-2 h-4 w-4" /> Save Settings</Button></fieldset></form></CardContent></Card>;
}
