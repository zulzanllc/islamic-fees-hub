import { formatPortalDate } from "@/lib/formatDate";
import { DateInput } from "@/components/DateInput";
import { useMemo, useState } from "react";
import { Download, FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { downloadCSV } from "@/lib/exportCsv";
import { formatFeeMonth } from "@/lib/formatMonth";
import { cashBookDateTime, getCashBookRunningBalances } from "./calculations";
import type { CashBookCustomer, CashBookSettings, CashBookTransaction } from "./types";

type Period = "all" | "month" | "date" | "range";

export function CashBookExportDialog({ transactions, initialMonth, settings, onClose, customers = [], initialCustomerId = "all" }: {
  transactions: CashBookTransaction[]; initialMonth: string;
  settings: Pick<CashBookSettings, "business_name" | "currency">; onClose: () => void;
  customers?: CashBookCustomer[]; initialCustomerId?: string;
}) {
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [paymentMode, setPaymentMode] = useState("all");
  const paymentModes = useMemo(() => {
    const modes = new Map<string, string>([["cash", "Cash"], ["online", "Online"], ["bank transfer", "Bank Transfer"]]);
    for (const entry of transactions) {
      const label = entry.payment_mode.trim();
      const key = label.toLowerCase();
      if (label && !modes.has(key)) modes.set(key, label);
    }
    return [...modes].map(([key, label]) => ({ value: `mode:${key}`, label }));
  }, [transactions]);
  const selectedMode = paymentModes.find(mode => mode.value === paymentMode);
  const customer = customers.find(item => item.id === customerId);
  const [exporting, setExporting] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const months = useMemo(() => [...new Set([
    ...transactions.map(entry => entry.transaction_date.slice(0, 7)), ...(initialMonth ? [initialMonth] : []),
  ])].sort().reverse(), [transactions, initialMonth]);
  const dates = transactions.map(entry => entry.transaction_date).sort();
  const latestDate = dates[dates.length - 1] || cashBookDateTime().date;
  const [period, setPeriod] = useState<Period>(initialMonth ? "month" : "all");
  const [month, setMonth] = useState(initialMonth || months[0] || "");
  const [date, setDate] = useState(latestDate);
  const [from, setFrom] = useState(dates[0] || latestDate);
  const [to, setTo] = useState(latestDate);
  const error = period === "range" && from && to && from > to ? "From date must be on or before To date." : "";
  const valid = !error && (paymentMode === "all" || Boolean(selectedMode)) && (customerId === "all" || Boolean(customer)) && (period === "all" || (period === "month" && Boolean(month)) || (period === "date" && Boolean(date)) || (period === "range" && Boolean(from && to)));
  const entries = useMemo(() => valid ? getCashBookRunningBalances(transactions.filter(entry => {
    if (customerId !== "all" && entry.customer_id !== customerId) return false;
    if (paymentMode !== "all" && `mode:${entry.payment_mode.trim().toLowerCase()}` !== paymentMode) return false;
    if (period === "month") return entry.transaction_date.slice(0, 7) === month;
    if (period === "date") return entry.transaction_date === date;
    if (period === "range") return entry.transaction_date >= from && entry.transaction_date <= to;
    return true;
  })) : [], [transactions, period, month, date, from, to, valid, customerId, paymentMode]);

  const suffix = period === "month" ? month : period === "date" ? date : period === "range" ? `${from}-to-${to}` : "all-dates";
  const modeSuffix = selectedMode ? `-${selectedMode.label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "payment-mode"}` : "";
  const filename = `cashbook-${customer ? `customer-${customer.id}-` : ""}${suffix}${modeSuffix}`;
  const periodLabel = period === "month" ? formatFeeMonth(month) : period === "date" ? formatPortalDate(date) : period === "range" ? `${formatPortalDate(from)} to ${formatPortalDate(to)}` : "All Dates";
  const downloadPdf = async () => {
    if (!valid || !entries.length || exporting) return;
    setExporting(true);
    setDownloadError("");
    try {
      const { downloadCashBookPdf } = await import("./exportPdf");
      await downloadCashBookPdf(`${filename}.pdf`, { entries, settings, ...(customer ? { customer } : {}),
        period: `${periodLabel}${selectedMode ? ` | Payment Mode: ${selectedMode.label}` : ""}` });
      onClose();
    } catch {
      setDownloadError("PDF download failed. Please try again.");
    } finally {
      setExporting(false);
    }
  };
  const download = () => {
    if (!valid || !entries.length) return;
    downloadCSV(`${filename}.csv`, ["Date", "Time", "Type", "Amount", "Contact", "Category", "Mode", "Remarks"],
      entries.map(entry => [entry.transaction_date, entry.transaction_time.slice(0, 5), entry.type === "cash_in" ? "Cash In" : "Cash Out", String(entry.amount), entry.customer_name, entry.category, entry.payment_mode, entry.remarks]));
    onClose();
  };

  return <Dialog open onOpenChange={open => { if (!open && !exporting) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>Export Cash Book</DialogTitle><DialogDescription>Choose the transaction period, payment mode and customer for this export.</DialogDescription></DialogHeader>
      <fieldset disabled={exporting} className="min-w-0">
      <div className="mb-4 space-y-2"><Label htmlFor="cb-export-payment-mode">Payment Mode</Label>
        <Select value={paymentMode} onValueChange={setPaymentMode}><SelectTrigger id="cb-export-payment-mode"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All Payment Modes</SelectItem>{paymentModes.map(mode => <SelectItem key={mode.value} value={mode.value}>{mode.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {customers.length > 0 && <div className="mb-4 space-y-2"><Label htmlFor="cb-export-customer">Customer</Label>
        <Select value={customerId} onValueChange={setCustomerId}><SelectTrigger id="cb-export-customer"><SelectValue placeholder="Select customer" /></SelectTrigger>
          <SelectContent><SelectItem value="all">All Customers</SelectItem>{customers.map(item => <SelectItem key={item.id} value={item.id}>{item.name}{item.phone ? ` (${item.phone})` : ""}</SelectItem>)}</SelectContent>
        </Select>
        {customer && <p className="text-sm text-muted-foreground">Customer details and only this customer's transactions will be included in the PDF.</p>}
      </div>}
      <Tabs value={period} onValueChange={value => setPeriod(value as Period)}>
        <TabsList className="grid h-auto w-full grid-cols-2 gap-1 sm:grid-cols-4" aria-label="Export period">
          <TabsTrigger value="all">All Dates</TabsTrigger><TabsTrigger value="month">Month</TabsTrigger>
          <TabsTrigger value="date">Date</TabsTrigger><TabsTrigger value="range">Date Range</TabsTrigger>
        </TabsList>
      <TabsContent value={period} className="mt-4 space-y-4">
      {period === "month" && <div className="space-y-2"><Label htmlFor="cb-export-month">Export Month</Label>
        <Select value={month} onValueChange={setMonth}><SelectTrigger id="cb-export-month"><SelectValue placeholder="Select month" /></SelectTrigger>
          <SelectContent>{months.map(value => <SelectItem key={value} value={value}>{formatFeeMonth(value)}</SelectItem>)}</SelectContent>
        </Select>
      </div>}
      {period === "date" && <div className="space-y-2"><Label htmlFor="cb-export-date">Export Date</Label><DateInput id="cb-export-date" value={date} onValueChange={date => setDate(date)} /></div>}
      {period === "range" && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-2"><Label htmlFor="cb-export-from">From Date</Label><DateInput id="cb-export-from" value={from} aria-invalid={Boolean(error)} aria-describedby={error ? "cb-export-error" : undefined} onValueChange={date => setFrom(date)} /></div>
        <div className="min-w-0 space-y-2"><Label htmlFor="cb-export-to">To Date</Label><DateInput id="cb-export-to" value={to} aria-invalid={Boolean(error)} aria-describedby={error ? "cb-export-error" : undefined} onValueChange={date => setTo(date)} /></div>
      </div>}
      {error && <p id="cb-export-error" role="alert" className="text-sm text-destructive">{error}</p>}
      <p role="status" className="text-sm text-muted-foreground">{valid ? entries.length ? `${entries.length} entries` : "No entries for the selected period." : "Select a valid period."}</p>
      </TabsContent>
      </Tabs>
      </fieldset>
      {downloadError && <p role="alert" className="text-sm text-destructive">{downloadError}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={exporting}>Cancel</Button>
        <Button variant="outline" onClick={download} disabled={exporting || !valid || !entries.length}><Download className="mr-2 h-4 w-4" />Download CSV</Button>
        <Button onClick={downloadPdf} disabled={exporting || !valid || !entries.length}>
          {exporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}{exporting ? "Preparing PDF..." : "Download PDF"}
        </Button>
      </div>
    </DialogContent>
  </Dialog>;
}
