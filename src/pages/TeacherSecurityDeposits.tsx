import { DateInput } from "@/components/DateInput";
import { formatPortalDate } from "@/lib/formatDate";
import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useTeachers } from "@/store/useTeacherStore";
import { useAuth } from "@/hooks/useAuth";
import { useTeacherSecurity } from "@/hooks/useTeacherSecurity";
import { downloadCSV } from "@/lib/exportCsv";
import { formatPKR } from "@/lib/currency";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export default function TeacherSecurityDeposits() {
  const { teachers } = useTeachers();
  const { permissions } = useAuth();
  const { schedule, error, loading, refresh } = useTeacherSecurity();
  const [collections, setCollections] = useState<any[]>([]);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [registerError, setRegisterError] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [amount, setAmount] = useState("1000");
  const [start, setStart] = useState(format(new Date(), "yyyy-MM"));
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [override, setOverride] = useState("1000");
  const [saving, setSaving] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundDate, setRefundDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [refundMode, setRefundMode] = useState("cash");
  const [notes, setNotes] = useState("");
  const lock = useRef(false);
  const request = useRef<{ id: string; fingerprint: string }>();
  const loadRegister = async () => {
    try {
      const readAll = async (table: string) => {
        const rows: any[] = [];
        for (let offset = 0; ; ) {
          const { data, error, count } = await (supabase as any).from(table).select("*", { count: "exact" }).order(table === "teacher_security_collections" ? "salary_id" : "id").range(offset, offset + 499);
          if (error) throw error;
          rows.push(...data); offset += data.length;
          if (!data.length || offset >= count) return rows;
        }
      };
      const [c, r] = await Promise.all([readAll("teacher_security_collections"), readAll("teacher_security_refunds")]);
      setCollections(c); setRefunds(r); setRegisterError("");
    } catch (e: any) { setRegisterError(e.message || "Unable to load deposit history"); }
  };
  useEffect(() => { void loadRegister(); }, []);
  useEffect(() => {
    if (schedule) { setEnabled(schedule.enabled); setAmount(String(schedule.monthly_amount)); setStart(schedule.start_month); }
  }, [schedule]);
  useEffect(() => {
    setOverride(String(schedule?.overrides.find(o => o.teacher_id === selected)?.monthly_amount ?? schedule?.monthly_amount ?? 1000));
  }, [selected, schedule]);
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setSaving(true);
    try { await fn(); await refresh(); await loadRegister(); }
    catch (e: any) { toast.error(e.message || "Operation failed"); }
    finally { lock.current = false; setSaving(false); }
  };
  const configure = (teacher: string | null) => run(async () => {
    const raw = teacher ? override : amount;
    if (!raw.trim()) throw new Error("Enter a security deduction amount");
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || value >= 1e12 || Math.abs(value * 100 - Math.round(value * 100)) > 0.0001) throw new Error("Enter a valid amount with at most two decimal places");
    const { error } = await (supabase as any).rpc("configure_teacher_security", { p_enabled: enabled, p_amount: value, p_start_month: start, p_teacher: teacher });
    if (error) throw error;
    toast.success("Security settings saved. Already started salary months keep their saved rate.");
  });
  const total = (rows: any[]) => rows.reduce((sum,row) => sum + Math.round(Number(row.amount)*100),0)/100;
  const received = (id: string) => total(collections.filter(c => c.teacher_id === id));
  const returned = (id: string) => total(refunds.filter(r => r.teacher_id === id));
  const held = (id: string) => Math.round((received(id)-returned(id))*100)/100;
  const history = [...collections.filter(c => c.teacher_id === selected).map(c => ({ id:c.salary_id, date:c.date_paid, recorded:c.recorded_at, type:"Salary deduction", month:c.month, amount:Number(c.amount), notes:`Salary ${c.salary_id}` })),
    ...refunds.filter(r => r.teacher_id === selected).map(r => ({ id:r.id, date:r.paid_on, recorded:r.created_at, type:"Refund", month:"", amount:-Number(r.amount), notes:`${r.payment_mode}: ${r.notes}` }))].sort((a,b) => b.date.localeCompare(a.date) || b.recorded.localeCompare(a.recorded));
  if (loading) return <p>Loading security deposits…</p>;
  if (!schedule) return <Card><CardHeader><CardTitle>Security Deposits setup</CardTitle></CardHeader><CardContent><p>{error}</p><p>Apply the teacher security deposits migration, then reload.</p><Button onClick={refresh}>Reload</Button></CardContent></Card>;
  return <div className="space-y-6">
    <div><h1 className="text-2xl font-bold">Teacher Security Deposits</h1><p className="text-sm text-muted-foreground">Monthly salary deductions, balances and refund history. No collection target.</p></div>
    {(error || registerError) && <p role="alert" className="text-destructive">{error || registerError}</p>}
    <div className="grid gap-4 sm:grid-cols-3">{[["Collected",total(collections)],["Refunded",total(refunds)],["Deposit Held",Math.round((total(collections)-total(refunds))*100)/100]].map(([title,total])=><Card key={title}><CardContent className="pt-5"><p className="text-sm text-muted-foreground">{title}</p><p className="text-xl font-semibold">{formatPKR(Number(total))}</p></CardContent></Card>)}</div>
    {permissions.canEditSalaries && <Card><CardHeader><CardTitle>Automatic Salary Deduction</CardTitle></CardHeader><CardContent className="space-y-4">
      <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} disabled={saving} onChange={e=>setEnabled(e.target.checked)} />Enable automatic deductions</label>
      <div className="grid gap-4 sm:grid-cols-2 max-w-xl"><div><Label htmlFor="security-default">Default monthly deduction (Rs.)</Label><Input id="security-default" type="number" min="0" step="0.01" value={amount} disabled={saving} onChange={e=>setAmount(e.target.value)} /></div><div><Label htmlFor="security-start">Start month for new enrolments</Label><Input id="security-start" type="month" min={format(new Date(),"yyyy-MM")} value={start} disabled={saving} onChange={e=>setStart(e.target.value)} /></div></div>
      <p className="text-sm text-muted-foreground">No maximum total. A month's rate is fixed at its first payment. Partial payments collect only the remaining monthly amount. Other deductions take priority; any shortfall stays visible for that month. Disabling pauses future deductions; saved monthly rates and collection history remain unchanged.</p>
      <Button disabled={saving} onClick={()=>configure(null)}>Save Security Settings</Button>
    </CardContent></Card>}
    <Card><CardHeader><CardTitle>Teacher Balances</CardTitle><Input aria-label="Search security deposit teachers" placeholder="Search teacher name" value={search} onChange={e=>setSearch(e.target.value)} /></CardHeader><CardContent><Table><TableHeader><TableRow><TableHead>Teacher</TableHead><TableHead>Monthly Rate</TableHead><TableHead>Collected</TableHead><TableHead>Refunded</TableHead><TableHead>Held</TableHead><TableHead /></TableRow></TableHeader><TableBody>{teachers.filter(t=>t.name.toLowerCase().includes(search.toLowerCase())).map(t=><TableRow key={t.id}><TableCell>{t.name}</TableCell><TableCell>{formatPKR(Number(schedule.overrides.find(o=>o.teacher_id===t.id)?.monthly_amount ?? schedule.monthly_amount))}</TableCell><TableCell>{formatPKR(received(t.id))}</TableCell><TableCell>{formatPKR(returned(t.id))}</TableCell><TableCell>{formatPKR(held(t.id))}</TableCell><TableCell><Button variant="outline" size="sm" onClick={()=>setSelected(t.id)}>View details</Button></TableCell></TableRow>)}</TableBody></Table></CardContent></Card>
    {selected && <Card><CardHeader><CardTitle>{teachers.find(t=>t.id===selected)?.name} — Deposit Details</CardTitle></CardHeader><CardContent className="space-y-4">
      {permissions.canEditSalaries && <div className="flex flex-wrap items-end gap-3"><div><Label htmlFor="security-override">Teacher monthly deduction (0 to exempt)</Label><Input id="security-override" type="number" min="0" step="0.01" value={override} onChange={e=>setOverride(e.target.value)} disabled={saving} /></div><Button disabled={saving} onClick={()=>configure(selected)}>Save Teacher Rate</Button><Button variant="outline" disabled={saving || !!registerError || received(selected)<=returned(selected)} onClick={()=>{setRefundAmount("");setNotes("");request.current=undefined;setRefundOpen(true);}}>Record Refund</Button></div>}
      <Button variant="outline" disabled={!!registerError || !history.length} onClick={()=>downloadCSV(`teacher-security-${selected}.csv`,["Teacher","Date","Type","Salary Month","Amount","Reference / Notes"],history.map(h=>[teachers.find(t=>t.id===selected)?.name ?? selected,h.date,h.type,h.month,String(h.amount),h.notes]))}>Export Teacher History</Button>
      <div className="space-y-1 text-sm">{schedule.months.filter(m=>m.teacher_id===selected).map(m=>{const collected=collections.filter(c=>c.teacher_id===selected && c.month===m.month).reduce((s,c)=>s+Number(c.amount),0);return <p key={m.month}>{m.month}: monthly rate {formatPKR(Number(m.monthly_amount))}, collected {formatPKR(collected)}, shortfall {formatPKR(Math.max(0,Number(m.monthly_amount)-collected))}</p>;})}</div>
      <p className="text-sm text-muted-foreground">Refunds are recorded in this register only. Record the actual refund separately in Cashbook if required.</p>
      <Table><TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Type</TableHead><TableHead>Salary Month</TableHead><TableHead>Amount</TableHead><TableHead>Reference / Notes</TableHead></TableRow></TableHeader><TableBody>{history.map(h=><TableRow key={h.id}><TableCell>{formatPortalDate(h.date)}</TableCell><TableCell>{h.type}</TableCell><TableCell>{h.month || "—"}</TableCell><TableCell>{formatPKR(h.amount)}</TableCell><TableCell className="max-w-sm break-words whitespace-pre-wrap">{h.notes}</TableCell></TableRow>)}</TableBody></Table>
    </CardContent></Card>}
    <Dialog open={refundOpen} onOpenChange={open=>{if(!saving)setRefundOpen(open);}}><DialogContent aria-describedby={undefined}><DialogHeader><DialogTitle>Record Security Refund</DialogTitle></DialogHeader><form className="space-y-4" onSubmit={e=>{e.preventDefault();void run(async()=>{
      const payload={p_teacher:selected,p_amount:Number(refundAmount),p_date:refundDate,p_mode:refundMode,p_notes:notes.trim()};
      const fingerprint=JSON.stringify(payload);
      if(request.current?.fingerprint!==fingerprint)request.current={id:crypto.randomUUID(),fingerprint};
      const {error}=await (supabase as any).rpc("refund_teacher_security",{p_id:request.current.id,...payload});
      if(error)throw error;
      toast.success("Refund recorded. No Cashbook transaction was created.");setRefundOpen(false);request.current=undefined;
    });}}><p>Available: {formatPKR(held(selected))}</p><div><Label htmlFor="security-refund">Amount</Label><Input id="security-refund" type="number" min="0.01" max={held(selected)} step="0.01" required disabled={saving} value={refundAmount} onChange={e=>setRefundAmount(e.target.value)} /></div><div><Label htmlFor="security-refund-date">Refund Date</Label><DateInput id="security-refund-date" max={format(new Date(),"yyyy-MM-dd")} required disabled={saving} value={refundDate} onChange={e=>setRefundDate(e.target.value)} /></div><div><Label htmlFor="security-refund-mode">Payment Mode</Label><select id="security-refund-mode" className="flex h-10 w-full rounded-md border bg-background px-3" disabled={saving} value={refundMode} onChange={e=>setRefundMode(e.target.value)}><option value="cash">Cash</option><option value="online">Online</option><option value="bank_transfer">Bank Transfer</option></select></div><div><Label htmlFor="security-refund-notes">Reason / Reference</Label><Input id="security-refund-notes" required maxLength={2000} disabled={saving} value={notes} onChange={e=>setNotes(e.target.value)} /></div><Button disabled={saving || !!registerError} type="submit">{saving?"Recording…":"Record Refund"}</Button></form></DialogContent></Dialog>
  </div>;
}
