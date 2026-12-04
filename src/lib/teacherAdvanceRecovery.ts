type Advance = { teacherId: string; month: string; amount: number; deductionMonth?: string | null; recoveredAmount?: number; dateGiven?: string };
type Salary = { teacherId: string; month: string; baseSalary?: number; netPaid?: number; loanDeduction?: number; attendanceDeduction?: number; otherDeduction?: number; bonusAmount?: number; advanceDeductionSnapshot?: number | null; securityDepositDeduction?: number };

export function getLegacyAdvanceForMonth(advances: Advance[], teacherId: string, month: string) {
  return advances.filter(a => !a.deductionMonth && a.teacherId === teacherId && a.month === month).reduce((sum, a) => sum + a.amount, 0);
}

export function getAdvanceRecoveryDue(advances: Advance[], teacherId: string, month: string, capacity: number, datePaid?: string) {
  const outstanding = advances.filter(a => a.teacherId === teacherId && a.deductionMonth && a.deductionMonth <= month
    && (!datePaid || !a.dateGiven || a.dateGiven <= datePaid))
    .reduce((sum, a) => sum + Math.max(0, Math.round((a.amount - (a.recoveredAmount ?? 0)) * 100)), 0);
  return Math.min(outstanding, Math.max(0, Math.round(capacity * 100))) / 100;
}

export function getSalaryAdvanceDeduction(salary: Salary, advances: Advance[]) {
  return salary.advanceDeductionSnapshot ?? getLegacyAdvanceForMonth(advances, salary.teacherId, salary.month);
}

export function getSalaryRecoveryCorrection(salary: { baseSalary: number; bonusAmount: number; loanDeduction: number; attendanceDeduction: number;
  otherDeduction: number; advanceRecoveryAmount?: number | null; advanceDeductionSnapshot?: number | null; securityDepositDeduction?: number; previousSettledAmount?: number }) {
  const previous = Math.round((salary.advanceRecoveryAmount ?? 0)*100);
  const beforeRecovery = Math.round((salary.baseSalary + salary.bonusAmount - salary.loanDeduction - salary.attendanceDeduction - salary.otherDeduction - (salary.previousSettledAmount ?? 0))*100) + previous;
  const recovery = Math.min(previous, Math.max(0,beforeRecovery));
  const security = Math.min(Math.round((salary.securityDepositDeduction ?? 0)*100), Math.max(0,beforeRecovery-recovery));
  return { netPaid: (beforeRecovery - recovery - security)/100, loanDeduction: (Math.round(salary.loanDeduction*100) - previous + recovery)/100,
    ...(salary.securityDepositDeduction !== undefined ? { securityDepositDeduction: security/100 } : {}),
    ...(salary.advanceDeductionSnapshot != null ? { advanceDeductionSnapshot: (Math.round(salary.advanceDeductionSnapshot*100) - previous + recovery)/100, advanceRecoveryAmount: recovery/100 } : {}) };
}

export function isSalaryMonthSettled(salaries: Salary[], teacherId: string, month: string) {
  const records = salaries.filter(s => s.teacherId === teacherId && s.month === month);
  const base = Math.max(0, ...records.map(s => s.baseSalary ?? 0));
  const settled = records.reduce((sum, s) => sum + (s.netPaid ?? 0) + (s.loanDeduction ?? 0)
    + (s.attendanceDeduction ?? 0) + (s.otherDeduction ?? 0) + (s.securityDepositDeduction ?? 0) - (s.bonusAmount ?? 0), 0);
  return records.length > 0 && settled >= base;
}

export function suggestAdvanceDeductionMonth(salaries: Salary[], teacherId: string, dateGiven: string) {
  let month = dateGiven.slice(0, 7);
  for (let i = 0; i < 120; i++) {
    if (!isSalaryMonthSettled(salaries, teacherId, month)) return month;
    const [year, number] = month.split("-").map(Number);
    month = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
  }
  throw new Error("No unpaid salary month found. Review Salary History.");
}
