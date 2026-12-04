import { useRef, useState } from "react";
import { paymentInsertRow, type NewPayment } from "@/lib/paymentRequest";
import type { Payment } from "@/types";

export function usePaymentSubmission(save: (payment: NewPayment, requestId: string) => Promise<Payment | null>) {
  const busy = useRef(false);
  const request = useRef<{ id: string; fingerprint: string }>();
  const [saving, setSaving] = useState(false);

  const submit = async (payment: NewPayment) => {
    if (busy.current) return null;
    busy.current = true;
    setSaving(true);
    try {
      const fingerprint = JSON.stringify(paymentInsertRow(payment));
      if (request.current && request.current.fingerprint !== fingerprint) {
        throw new Error("A previous payment is unconfirmed. Restore its original details and retry, or check receipts before starting another payment.");
      }
      request.current ??= { id: crypto.randomUUID(), fingerprint };
      const saved = await save(payment, request.current.id);
      if (!saved) throw new Error("Payment was not confirmed. Please retry with the same details.");
      request.current = undefined;
      return saved;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return { saving, busy, submit };
}
