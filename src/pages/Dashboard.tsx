import { formatPortalDate } from "@/lib/formatDate";
import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { BarChart, Bar, XAxis, YAxis } from "recharts";
import { useStudents, usePayments, useFeeStructures } from "@/store/useStore";
import { Users, DollarSign, AlertCircle, Plus, CreditCard, CalendarDays } from "lucide-react";
import { Link } from "react-router-dom";
import { formatPKR } from "@/lib/currency";
import { getStudentMonthlyDue } from "@/lib/proration";
import { getStudentMonthlyFee } from "@/lib/studentFees";
import { getPaymentTotalAmount, getStudentPendingFeeBalance } from "@/lib/studentPendingFees";
import { DashboardDateFilter } from "@/components/DashboardDateFilter";
import { useAuth } from "@/hooks/useAuth";
import { isStudentViewOnly } from "@/lib/studentViewAccess";
import { getDashboardCollections } from "@/lib/dashboardCollections";
import {
  createDefaultDashboardDateFilter,
  getDashboardDateRange,
  getMonthKeysInRange,
  getRangeChartMonths,
  isDateInDashboardRange,
  isPersonActiveInRange,
} from "@/lib/dashboardDateRange";

const chartConfig: ChartConfig = {
  revenue: { label: "Revenue", color: "hsl(160 45% 32%)" },
};

export default function Dashboard() {
  const { students } = useStudents();
  const { payments } = usePayments();
  const { fees } = useFeeStructures();
  const { user, permissions } = useAuth();
  const [dateFilter, setDateFilter] = useState(createDefaultDashboardDateFilter);
  const canViewAllPaymentRecords = permissions.canManageRoles || isStudentViewOnly(permissions);

  const range = useMemo(
    () =>
      getDashboardDateRange(dateFilter, [
        ...students.map((student) => student.enrollmentDate),
        ...payments.map((payment) => payment.date),
      ]),
    [dateFilter, students, payments]
  );
  const rangeMonths = useMemo(() => getMonthKeysInRange(range), [range]);

  const studentsInRange = useMemo(
    () => students.filter((student) => isPersonActiveInRange(student.enrollmentDate, student.status, range, student.leavingDate)),
    [students, range]
  );

  const visiblePayments = useMemo(
    () =>
      canViewAllPaymentRecords
        ? payments
        : payments.filter((payment) => payment.collectedBy === user?.id),
    [payments, canViewAllPaymentRecords, user?.id]
  );

  const paymentsInRange = useMemo(
    () => visiblePayments.filter((payment) => isDateInDashboardRange(payment.date, range)),
    [visiblePayments, range]
  );

  const tuitionPaymentsForRangeMonths = useMemo(
    () => payments.filter((payment) => payment.feeType === "tuition" && rangeMonths.includes(payment.feeMonth)),
    [payments, rangeMonths]
  );

  const pendingSummary = useMemo(() => {
    const paidByStudentAndMonth = new Map<string, number>();
    tuitionPaymentsForRangeMonths.forEach((payment) => {
      const key = `${payment.studentId}:${payment.feeMonth}`;
      paidByStudentAndMonth.set(key, (paidByStudentAndMonth.get(key) ?? 0) + payment.amountPaid);
    });

    let totalExpected = 0;
    let totalPending = 0;
    let pendingCount = 0;

    studentsInRange.forEach((student) => {
      const monthlyFee = getStudentMonthlyFee(student, fees);
      let expected = 0;
      let monthlyPending = 0;

      rangeMonths.forEach((month) => {
        const monthExpected = getStudentMonthlyDue(
          monthlyFee,
          student.enrollmentDate,
          month,
          student.leavingDate
        );
        const monthPaid = paidByStudentAndMonth.get(`${student.id}:${month}`) ?? 0;
        expected += monthExpected;
        monthlyPending += Math.max(0, monthExpected - monthPaid);
      });

      const standalonePending = dateFilter.mode === "all"
        ? getStudentPendingFeeBalance(student, payments)
        : 0;
      const pending = monthlyPending + standalonePending;

      totalExpected += expected + standalonePending;
      totalPending += pending;
      if (pending > 0) pendingCount += 1;
    });

    return { totalExpected, totalPending, pendingCount };
  }, [studentsInRange, rangeMonths, tuitionPaymentsForRangeMonths, fees, payments, dateFilter.mode]);

  const collections = useMemo(() => getDashboardCollections(paymentsInRange, rangeMonths), [paymentsInRange, rangeMonths]);

  const recentPayments = useMemo(
    () => [...paymentsInRange].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5),
    [paymentsInRange]
  );

  const chartData = useMemo(() => {
    return getRangeChartMonths(range).map((month) => {
      const revenue = visiblePayments
        .filter((p) => p.date.startsWith(month.value))
        .reduce((s, p) => s + getPaymentTotalAmount(p), 0);
      return { month: month.label, revenue };
    });
  }, [visiblePayments, range]);

  const getStudentName = (id: string) => students.find((s) => s.id === id)?.name ?? "Unknown";

  const studentCards = [
    { title: "Students in Range", value: studentsInRange.length, icon: Users, color: "text-primary" },
    { title: "Students With Unpaid Fees", value: `${pendingSummary.pendingCount} student${pendingSummary.pendingCount !== 1 ? "s" : ""}`, icon: AlertCircle, color: "text-destructive" },
    { title: "Unpaid Fees", value: formatPKR(pendingSummary.totalPending), icon: CalendarDays, color: "text-destructive" },
    { title: "Expected Fees", value: formatPKR(pendingSummary.totalExpected), icon: DollarSign, color: "text-primary" },
  ];
  const collectionCards = [
    { title: "Total Collected", value: collections.total, icon: CreditCard },
    { title: dateFilter.mode === "month" ? `${range.label} Tuition Collected` : "Selected-Period Tuition Collected", value: collections.selected, icon: DollarSign },
    { title: "Previous-Month Tuition Collected", value: collections.previous, icon: CalendarDays },
    { title: "Pending Balance Collected", value: collections.pending, icon: CreditCard },
    { title: "Registration Collected", value: collections.registration, icon: DollarSign },
    ...(collections.advance !== 0 ? [{ title: "Advance-Month Tuition Collected", value: collections.advance, icon: CalendarDays }] : []),
    ...(collections.unassigned !== 0 ? [{ title: "Unassigned-Month Tuition Collected", value: collections.unassigned, icon: CalendarDays }] : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Student Dashboard</h1>
          <p className="text-sm text-muted-foreground">Overview of student fees & collections for {range.label}</p>
        </div>
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <DashboardDateFilter value={dateFilter} onChange={setDateFilter} allowAllMonths />
          <div className="flex gap-2">
            {permissions.canEditStudents && <Button asChild size="sm">
              <Link to="/students"><Plus className="h-4 w-4 mr-1" /> Add Student</Link>
            </Button>}
            {permissions.canCollectFees && <Button asChild size="sm" variant="outline">
              <Link to="/payments"><CreditCard className="h-4 w-4 mr-1" /> Record Payment</Link>
            </Button>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {studentCards.map((card) => (
          <Card key={card.title}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{card.title}</CardTitle>
              <card.icon className={`h-4 w-4 ${card.color}`} />
            </CardHeader>
            <CardContent><div className="text-2xl font-bold">{card.value}</div></CardContent>
          </Card>
        ))}
      </div>

      <section className="space-y-3" aria-label="Collections received">
        <h2 className="text-lg font-semibold">Collections Received ({range.label})</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {collectionCards.map(card => <Card key={card.title}>
            <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
              <CardTitle className="min-w-0 break-words text-sm font-medium leading-snug tracking-normal text-muted-foreground">{card.title}</CardTitle>
              <card.icon className="h-4 w-4 shrink-0 text-primary" />
            </CardHeader>
            <CardContent><div className="break-words text-2xl font-bold">{formatPKR(card.value)}</div></CardContent>
          </Card>)}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle className="text-lg">Revenue ({range.label})</CardTitle></CardHeader>
          <CardContent>
            <ChartContainer config={chartConfig} className="h-[250px] w-full">
              <BarChart data={chartData}>
                <XAxis dataKey="month" />
                <YAxis />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="revenue" fill="var(--color-revenue)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-lg">Recent Payments ({range.label})</CardTitle></CardHeader>
          <CardContent>
            {recentPayments.length === 0 ? (
              <p className="text-sm text-muted-foreground py-8 text-center">No payments recorded yet.</p>
            ) : (
              <div className="space-y-3">
                {recentPayments.map((p, index) => (
                  <div key={p.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                    <div>
                      <p className="text-sm font-medium">
                        <span className="text-xs text-muted-foreground font-mono mr-2">{index + 1}.</span>
                        {getStudentName(p.studentId)}
                      </p>
                      <p className="text-xs text-muted-foreground capitalize">{p.feeType} · {formatPortalDate(p.date)}</p>
                    </div>
                    <span className="text-sm font-semibold text-primary">{formatPKR(getPaymentTotalAmount(p))}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
