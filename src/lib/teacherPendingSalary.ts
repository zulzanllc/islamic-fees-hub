import type { Teacher, TeacherLoan } from "@/types";
import { formatPKR } from "@/lib/currency";
import { getProratedMonthlyAmount, isJoiningMonth } from "@/lib/proration";
import { getEffectiveTeacherMonthlySalary } from "@/lib/teacherSalary";
import { getTeacherLoansWithCalculatedBalance, isLoanDeductionActiveForMonth } from "@/lib/teacherLoanBalance";
import { getAdvanceRecoveryDue, getLegacyAdvanceForMonth } from "./teacherAdvanceRecovery";
import { format } from "date-fns";
import { securityDue, securityMonthlyAmount, type SecuritySchedule } from "./teacherSecurityDeposit";

type TeacherSalaryPayment = {
  teacherId: string;
  month: string;
  datePaid?: string;
  baseSalary?: number;
  netPaid: number;
  loanDeduction?: number;
  otherDeduction?: number;
  bonusAmount?: number;
  shortMinutes?: number;
  attendanceDeduction?: number;
  advanceDeductionSnapshot?: number | null;
  securityDepositDeduction?: number;
};

type TeacherAdvancePayment = {
  teacherId: string;
  month: string;
  amount: number;
  deductionMonth?: string | null;
  recoveredAmount?: number;
  dateGiven?: string;
};

type TeacherShortHoursAdjustment = {
  teacherId: string;
  month: string;
  shortMinutes: number;
  deductionAmount: number;
};

type TeacherPendingSalaryInput = {
  teacher: Teacher;
  month: string;
  salaries: TeacherSalaryPayment[];
  loans: TeacherLoan[];
  advances: TeacherAdvancePayment[];
  shortHours?: TeacherShortHoursAdjustment[];
  annualIncrementPercentage: number;
  securitySchedule?: SecuritySchedule | null;
};

export function getTeacherPendingSalaryDetails({
  teacher,
  month,
  salaries,
  loans,
  advances,
  shortHours = [],
  annualIncrementPercentage,
  securitySchedule,
}: TeacherPendingSalaryInput) {
  const salaryRecords = salaries.filter((salary) => salary.teacherId === teacher.id && salary.month === month);
  const recordedBaseSalary = salaryRecords.reduce(
    (highest, salary) => Math.max(highest, salary.baseSalary ?? 0),
    0
  );
  const effectiveMonthlySalary = getEffectiveTeacherMonthlySalary(
    teacher.monthlySalary,
    teacher.joiningDate,
    month,
    annualIncrementPercentage
  );
  const baseSalary = recordedBaseSalary > 0
    ? recordedBaseSalary
    : getProratedMonthlyAmount(effectiveMonthlySalary, teacher.joiningDate, month);
  const activeLoans = getTeacherLoansWithCalculatedBalance(loans, salaries, advances, teacher.id)
    .filter((loan) => loan.status === "active");

  const loanBreakdown = activeLoans.map((loan) => {
    if (!isLoanDeductionActiveForMonth(loan, month)) {
      return {
        id: loan.id,
        amount: loan.amount,
        modeLabel: `Starts in ${loan.deductionStartMonth || loan.dateIssued.slice(0, 7)}`,
        deduction: 0,
      };
    }
    if (loan.repaymentType === "percentage" && loan.repaymentPercentage) {
      return {
        id: loan.id,
        amount: loan.amount,
        modeLabel: `${loan.repaymentPercentage}% of salary`,
        deduction: Math.min((baseSalary * loan.repaymentPercentage) / 100, loan.remaining),
      };
    }
    if (loan.repaymentType === "custom_amount" && loan.repaymentAmount) {
      return {
        id: loan.id,
        amount: loan.amount,
        modeLabel: `Fixed ${formatPKR(loan.repaymentAmount)}/month`,
        deduction: Math.min(loan.repaymentAmount, Math.min(loan.remaining, baseSalary)),
      };
    }
    if (loan.repaymentType === "specific_month") {
      return {
        id: loan.id,
        amount: loan.amount,
        modeLabel: `Full return in ${loan.repaymentMonth}`,
        deduction: loan.repaymentMonth === month ? Math.min(loan.remaining, baseSalary) : 0,
      };
    }
    return {
      id: loan.id,
      amount: loan.amount,
      modeLabel: "Advance salary (manual)",
      deduction: 0,
    };
  });

  const loanDeduction = activeLoans.reduce((sum, loan) => {
    if (!isLoanDeductionActiveForMonth(loan, month)) return sum;
    if (loan.repaymentType === "percentage" && loan.repaymentPercentage) {
      return sum + Math.min((baseSalary * loan.repaymentPercentage) / 100, loan.remaining);
    }
    if (loan.repaymentType === "custom_amount" && loan.repaymentAmount) {
      return sum + Math.min(loan.repaymentAmount, Math.min(loan.remaining, baseSalary));
    }
    if (loan.repaymentType === "specific_month" && loan.repaymentMonth === month) {
      return sum + Math.min(loan.remaining, baseSalary);
    }
    return sum;
  }, 0);

  const manualLoanAdvance = activeLoans
    .filter((loan) => loan.repaymentType === "manual")
    .reduce((sum, loan) => sum + loan.remaining, 0);
  const recordedAdvance = getLegacyAdvanceForMonth(advances, teacher.id, month);
  const advanceTaken = manualLoanAdvance + recordedAdvance;
  const paidAmount = salaryRecords.reduce((sum, salary) => sum + salary.netPaid, 0);
  const recordedLoanDeduction = salaryRecords.reduce((sum, salary) => sum + (salary.loanDeduction ?? 0), 0);
  const recordedAdvanceSnapshot = salaryRecords.reduce((sum, salary) => sum + (salary.advanceDeductionSnapshot ?? 0), 0);
  const recordedOtherDeduction = salaryRecords.reduce((sum, salary) => sum + (salary.otherDeduction ?? 0), 0);
  const recordedBonusAmount = salaryRecords.reduce((sum, salary) => sum + (salary.bonusAmount ?? 0), 0);
  const recordedSecurity = salaryRecords.reduce((sum, salary) => sum + (salary.securityDepositDeduction ?? 0), 0);
  const recordedAttendanceDeduction = salaryRecords.reduce((sum, salary) => sum + ((salary as TeacherSalaryPayment & { attendanceDeduction?: number }).attendanceDeduction ?? 0), 0);
  const hasSalaryRecord = salaryRecords.length > 0;
  const shortHoursAdjustment = shortHours.find((item) => item.teacherId === teacher.id && item.month === month);
  const shortMinutes = hasSalaryRecord
    ? salaryRecords.reduce((sum, salary) => sum + ((salary as TeacherSalaryPayment & { shortMinutes?: number }).shortMinutes ?? 0), 0)
    : shortHoursAdjustment?.shortMinutes ?? 0;
  const attendanceDeduction = hasSalaryRecord
    ? recordedAttendanceDeduction
    : shortHoursAdjustment?.deductionAmount ?? 0;

  const effectiveLoanDeduction = hasSalaryRecord ? recordedLoanDeduction : loanDeduction;
  const otherDeduction = hasSalaryRecord ? recordedOtherDeduction : 0;
  const effectiveAdvanceTaken = hasSalaryRecord ? 0 : advanceTaken;
  const expectedBeforeRecovery = Math.max(
    0,
    baseSalary + recordedBonusAmount - effectiveLoanDeduction - effectiveAdvanceTaken - attendanceDeduction - otherDeduction - recordedSecurity
  );
  const settledBaseAmount = hasSalaryRecord
    ? Math.max(0, paidAmount + effectiveLoanDeduction + attendanceDeduction + otherDeduction + recordedSecurity - recordedBonusAmount)
    : paidAmount;
  const pendingBeforeRecovery = hasSalaryRecord
    ? Math.max(0, baseSalary - settledBaseAmount)
    : Math.max(0, expectedBeforeRecovery - paidAmount);
  const trackedAdvanceDeduction = getAdvanceRecoveryDue(advances, teacher.id, month, pendingBeforeRecovery,
    format(new Date(), "yyyy-MM-dd"));
  const securityRate = securityMonthlyAmount(securitySchedule, teacher.id, month, hasSalaryRecord);
  const paymentSecurityDeduction = securityDue(securityRate, recordedSecurity, securitySchedule?.enabled ? pendingBeforeRecovery - trackedAdvanceDeduction : 0);
  const securityShortfall = Math.max(0, securityRate - recordedSecurity - paymentSecurityDeduction);
  const expectedSalary = Math.max(0, expectedBeforeRecovery - trackedAdvanceDeduction - paymentSecurityDeduction);
  const pendingAmount = Math.max(0, pendingBeforeRecovery - trackedAdvanceDeduction - paymentSecurityDeduction);
  const status: "paid" | "partial" | "unpaid" =
    pendingAmount <= 0 && trackedAdvanceDeduction <= 0 && paymentSecurityDeduction <= 0 ? "paid" : settledBaseAmount > 0 ? "partial" : "unpaid";
  const totalLoanRemaining = activeLoans.reduce((sum, loan) => sum + loan.remaining, 0);

  let estCompletion = "-";
  if (activeLoans.length > 0) {
    if (totalLoanRemaining <= 0) {
      estCompletion = "Completed";
    } else {
      const totalMonthlyDeduction = activeLoans.reduce((sum, loan) => {
        if (!isLoanDeductionActiveForMonth(loan, month)) return sum;
        if (loan.repaymentType === "percentage" && loan.repaymentPercentage) {
          return sum + effectiveMonthlySalary * (loan.repaymentPercentage / 100);
        }
        if (loan.repaymentType === "custom_amount" && loan.repaymentAmount) {
          return sum + loan.repaymentAmount;
        }
        return sum;
      }, 0);
      const specificMonths = activeLoans
        .filter((loan) => isLoanDeductionActiveForMonth(loan, month) && loan.repaymentType === "specific_month" && loan.repaymentMonth)
        .map((loan) => loan.repaymentMonth!);

      if (totalMonthlyDeduction > 0) {
        const monthsLeft = Math.ceil(totalLoanRemaining / totalMonthlyDeduction);
        const completionDate = new Date();
        completionDate.setMonth(completionDate.getMonth() + monthsLeft);
        estCompletion = completionDate.toLocaleString("en-US", { month: "short", year: "numeric" });
      } else if (specificMonths.length > 0) {
        estCompletion = specificMonths.sort().pop()!;
      } else {
        estCompletion = "Manual";
      }
    }
  }

  return {
    teacher,
    securityRate,
    paymentSecurityDeduction,
    securityDeduction: recordedSecurity + paymentSecurityDeduction,
    securityShortfall,
    baseSalary,
    loanDeduction: Math.max(0,effectiveLoanDeduction - recordedAdvanceSnapshot),
    advanceTaken: effectiveAdvanceTaken + trackedAdvanceDeduction + recordedAdvanceSnapshot,
    trackedAdvanceDeduction,
    paymentLoanDeduction: hasSalaryRecord ? 0 : loanDeduction,
    paymentAdvanceDeduction: effectiveAdvanceTaken + trackedAdvanceDeduction,
    paymentAttendanceDeduction: hasSalaryRecord ? 0 : attendanceDeduction,
    shortMinutes,
    attendanceDeduction,
    otherDeduction,
    expectedSalary,
    paidAmount,
    pendingAmount,
    status,
    estCompletion,
    prorated: isJoiningMonth(teacher.joiningDate, month),
    loanBreakdown,
    totalLoanRemaining,
  };
}
