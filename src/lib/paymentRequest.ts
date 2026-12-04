import type { Payment } from "@/types";

export type NewPayment = Omit<Payment, "id" | "receiptNumber" | "receiptPrinted" | "createdAt" | "proofImageUrl"> & { proofImageUrl?: string };

export function paymentInsertRow(payment: NewPayment) {
  return {
    student_id: payment.studentId, fee_type: payment.feeType,
    amount_paid: payment.amountPaid, pending_fee_paid: payment.pendingFeePaid ?? 0,
    date: payment.date, fee_month: payment.feeMonth, notes: payment.notes,
    collected_by: payment.collectedBy, collected_by_email: payment.collectedByEmail ?? null,
    payment_mode: payment.paymentMode, proof_image_url: payment.proofImageUrl || "",
  };
}

export function matchesPaymentRequest(row: Record<string, unknown>, payment: NewPayment) {
  const expected = paymentInsertRow(payment);
  return Object.entries(expected).every(([key, value]) => {
    // Database identity triggers may populate these when the caller leaves them out.
    if ((key === "collected_by" || key === "collected_by_email") && value === null) return true;
    if (key === "amount_paid" || key === "pending_fee_paid") return Number(row[key] ?? 0) === value;
    return (row[key] ?? "") === (value ?? "");
  });
}
