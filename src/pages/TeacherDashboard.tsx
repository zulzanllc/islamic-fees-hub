import { formatPortalDate } from "@/lib/formatDate";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarChart, Bar, XAxis, YAxis } from "recharts";
import { useTeachers, useTeacherSalaries, useTeacherLoans, useTeacherSalarySettings, useTeacherShortHours } from "@/store/useTeacherStore";
import { useTeacherAdvances } from "@/store/useTeacherAdvances";
import { Briefcase, Banknote, Clock, AlertCircle, CreditCard, Landmark, Wallet } from "lucide-react";
import { formatPKR } from "@/lib/currency";
import { getTeacherPendingSalaryDetails } from "@/lib/teacherPendingSalary";
import { useTeacherSecurity } from "@/hooks/useTeacherSecurity";
import { getTeacherLoansWithCalculatedBalance } from "@/lib/teacherLoanBalance";
import { DashboardDateFilter } from "@/components/DashboardDateFilter";
import {
  createDefaultDashboardDateFilter,
  getDashboardDateRange,
  getMonthKeysInRange,
  getRangeChartMonths,
  isDateInDashboardRange,
  isDateOnOrBefore,
  isPersonActiveInRange,
} from "@/lib/dashboardDateRange";

const salaryChartConfig: ChartConfig = {
  salary: { label: "Salaries", color: "hsl(220 60% 50%)" },
};

type SalaryDateBasis = "salaryMonth" | "paymentDate";

export default function TeacherDashboard() {
  const { schedule: securitySchedule } = useTeacherSecurity();
  const { teachers } = useTeachers();
  const { salaries } = useTeacherSalaries();
  const { loans } = useTeacherLoans();
  const { settings } = useTeacherSalarySettings();
  const { shortHours } = useTeacherShortHours();
  const { advances } = useTeacherAdvances();

  const [dateFilter, setDateFilter] = useState(createDefaultDashboardDateFilter);
  const [salaryDateBasis, setSalaryDateBasis] = useState<SalaryDateBasis>("salaryMonth");

  const range = useMemo(() => getDashboardDateRange(dateFilter), [dateFilter]);
  const rangeMonths = useMemo(() => getMonthKeysInRange(range), [range]);

  const teachersInRange = useMemo(
    () => teachers.filter((teacher) => isPersonActiveInRange(teacher.joiningDate, teacher.status, range)),
    [teachers, range]
  );
  const salariesInRange = useMemo(
    () =>
      salaries.filter((salary) =>
        salaryDateBasis === "salaryMonth"
          ? rangeMonths.includes(salary.month)
          : isDateInDashboardRange(salary.datePaid, range)
      ),
    [salaries, range, rangeMonths, salaryDateBasis]
  );

  const pendingSalaryData = useMemo(() => {
    return teachersInRange
      .map((teacher) => {
        const monthDetails = rangeMonths.map((month) =>
          getTeacherPendingSalaryDetails({
            teacher,
            month,
            salaries,
            loans,
            advances,
            shortHours,
            annualIncrementPercentage: settings.annualIncrementPercentage,
            securitySchedule,
          })
        );
        const expectedSalary = monthDetails.reduce((sum, details) => sum + details.expectedSalary, 0);
        const paidSalary = monthDetails.reduce((sum, details) => sum + details.paidAmount, 0);
        const pendingSalary = monthDetails.reduce((sum, details) => sum + details.pendingAmount, 0);

        return { teacher, expectedSalary, paidSalary, pendingSalary };
      })
      .filter((item) => item.pendingSalary > 0);
  }, [salaries, loans, advances, shortHours, rangeMonths, teachersInRange, settings.annualIncrementPercentage, securitySchedule]);

  const totalPendingSalary = pendingSalaryData.reduce((sum, item) => sum + item.pendingSalary, 0);

  const totalSalaryIssued = salariesInRange.reduce((s, sal) => s + sal.netPaid, 0);
  const totalSalaryPaidCash = salariesInRange
    .filter((s) => s.paymentMode === "cash")
    .reduce((sum, salary) => sum + salary.netPaid, 0);
  const totalSalaryPaidOnline = salariesInRange
    .filter((s) => s.paymentMode === "online")
    .reduce((sum, salary) => sum + salary.netPaid, 0);

  const calculatedLoans = useMemo(
    () => getTeacherLoansWithCalculatedBalance(loans, salaries, advances),
    [loans, salaries, advances]
  );

  const activeLoansTotal = calculatedLoans
    .filter((l) => l.status === "active" && isDateOnOrBefore(l.dateIssued, range.end))
    .reduce((s, l) => s + l.remaining, 0);

  const salaryChartData = useMemo(() => {
    return getRangeChartMonths(range).map((month) => {
      const salary = salaries
        .filter((s) =>
          salaryDateBasis === "salaryMonth"
            ? s.month === month.value
            : s.datePaid.startsWith(month.value)
        )
        .reduce((sum, s) => sum + s.netPaid, 0);
      return { month: month.label, salary };
    });
  }, [salaries, range, salaryDateBasis]);

  const recentSalaries = useMemo(
    () => [...salariesInRange].sort((a, b) => new Date(b.datePaid).getTime() - new Date(a.datePaid).getTime()).slice(0, 5),
    [salariesInRange]
  );

  const getTeacherName = (id: string) => teachers.find((t) => t.id === id)?.name ?? "Unknown";

  const teacherCards = [
    { title: "Teachers in Range", value: teachersInRange.length, icon: Briefcase, color: "text-primary" },
    { title: "Pending Salaries", value: `${pendingSalaryData.length} teacher${pendingSalaryData.length !== 1 ? "s" : ""}`, icon: Clock, color: "text-destructive" },
    { title: "Pending Amount", value: formatPKR(totalPendingSalary), icon: AlertCircle, color: "text-destructive" },
    { title: salaryDateBasis === "salaryMonth" ? "Paid by Salary Month" : "Paid by Payment Date", value: formatPKR(totalSalaryIssued), icon: Banknote, color: "text-primary" },
    { title: "Paid in Cash", value: formatPKR(totalSalaryPaidCash), icon: Wallet, color: "text-primary" },
    { title: "Paid Online", value: formatPKR(totalSalaryPaidOnline), icon: Landmark, color: "text-primary" },
    { title: "Outstanding Loans", value: formatPKR(activeLoansTotal), icon: CreditCard, color: "text-destructive" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Teacher Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Overview of teacher salaries & loans for {range.label}
            {salaryDateBasis === "salaryMonth" ? " by salary month" : " by payment date"}
          </p>
        </div>
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Salary Records By</Label>
            <Select value={salaryDateBasis} onValueChange={(value) => setSalaryDateBasis(value as SalaryDateBasis)}>
              <SelectTrigger className="w-[170px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="salaryMonth">Salary Month</SelectItem>
                <SelectItem value="paymentDate">Payment Date</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DashboardDateFilter value={dateFilter} onChange={setDateFilter} />
          <Button asChild size="sm" variant="outline"><Link to="/teacher-advances"><Banknote className="h-4 w-4 mr-1" />Issue Advance Salary</Link></Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {teacherCards.map((card) => (
          <Card key={card.title}>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{card.title}</CardTitle>
              <card.icon className={`h-4 w-4 ${card.color}`} />
            </CardHeader>
            <CardContent><div className="text-2xl font-bold">{card.value}</div></CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              Salary Disbursement ({range.label}, {salaryDateBasis === "salaryMonth" ? "Salary Month" : "Payment Date"})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ChartContainer config={salaryChartConfig} className="h-[250px] w-full">
              <BarChart data={salaryChartData}>
                <XAxis dataKey="month" />
                <YAxis />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar dataKey="salary" fill="var(--color-salary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-lg">Pending Salary Teachers ({range.label})</CardTitle></CardHeader>
          <CardContent>
            {pendingSalaryData.length === 0 ? (
              <p className="text-sm text-muted-foreground py-8 text-center">All teachers paid for this period!</p>
            ) : (
              <div className="space-y-3">
                {pendingSalaryData.map(({ teacher, pendingSalary }) => (
                  <div key={teacher.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                    <div>
                      <p className="text-sm font-medium">{teacher.name}</p>
                      <p className="text-xs text-muted-foreground">Since {formatPortalDate(teacher.joiningDate)}</p>
                    </div>
                    <span className="text-sm font-semibold text-destructive">
                      {formatPKR(pendingSalary)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            Recent Salary Payments ({range.label}, {salaryDateBasis === "salaryMonth" ? "Salary Month" : "Payment Date"})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {recentSalaries.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No salary payments recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {recentSalaries.map((s) => (
                <div key={s.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                  <div>
                    <p className="text-sm font-medium">{getTeacherName(s.teacherId)}</p>
                    <p className="text-xs text-muted-foreground">{s.month} · Paid {formatPortalDate(s.datePaid)}</p>
                  </div>
                  <span className="text-sm font-semibold text-primary">{formatPKR(s.netPaid)}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
