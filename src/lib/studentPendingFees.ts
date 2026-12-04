import type { FeeStructure, Payment, Student } from "@/types";
import { getMonthKeysThrough, getStudentMonthlyDue } from "@/lib/proration";
import { getStudentMonthlyFee } from "@/lib/studentFees";

export function getPaymentTotalAmount(payment: Payment) {
  return payment.amountPaid + (payment.pendingFeePaid ?? 0);
}

export function getStudentPendingFeePaid(studentId: string, payments: Payment[]) {
  return payments
    .filter((payment) => payment.studentId === studentId)
    .reduce((sum, payment) => sum + (payment.pendingFeePaid ?? 0), 0);
}

export function getStudentPendingFeeBalance(student: Student | undefined, payments: Payment[]) {
  if (!student) return 0;
  return Math.max(0, (student.openingDueAmount ?? 0) - getStudentPendingFeePaid(student.id, payments));
}

export function getStudentTotalPendingFees(
  student: Student | undefined,
  payments: Payment[],
  fees: FeeStructure[] = [],
  throughMonth?: string
) {
  if (!student) return 0;

  const now = new Date();
  const calculationMonth = throughMonth ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const monthlyFee = getStudentMonthlyFee(student, fees);
  const monthlyPending = getMonthKeysThrough(
    student.enrollmentDate,
    calculationMonth,
    student.leavingDate
  ).reduce((total, month) => {
    const due = getStudentMonthlyDue(
      monthlyFee,
      student.enrollmentDate,
      month,
      student.leavingDate
    );
    const paid = payments
      .filter(
        (payment) =>
          payment.studentId === student.id &&
          payment.feeType === "tuition" &&
          payment.feeMonth === month
      )
      .reduce((sum, payment) => sum + payment.amountPaid, 0);

    return total + Math.max(0, due - paid);
  }, 0);

  return monthlyPending + getStudentPendingFeeBalance(student, payments);
}
