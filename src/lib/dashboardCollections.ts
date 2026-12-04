import type { Payment } from "@/types";

// Input is already restricted by payment date and the viewer's collector access.
export function getDashboardCollections(payments: Payment[], feeMonths: string[]) {
  const months = new Set(feeMonths);
  const sortedMonths = [...feeMonths].sort();
  const first = sortedMonths[0];
  const last = sortedMonths[sortedMonths.length - 1];
  const cents = { selected: 0, previous: 0, advance: 0, unassigned: 0, pending: 0, registration: 0 };
  for (const payment of payments) {
    const amount = Math.round(payment.amountPaid * 100);
    cents.pending += Math.round((payment.pendingFeePaid ?? 0) * 100);
    if (payment.feeType === "registration") cents.registration += amount;
    else if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(payment.feeMonth)) cents.unassigned += amount;
    else if (months.has(payment.feeMonth)) cents.selected += amount;
    else if (first && payment.feeMonth < first) cents.previous += amount;
    else if (last && payment.feeMonth > last) cents.advance += amount;
    else cents.unassigned += amount;
  }
  return {
    selected: cents.selected / 100, previous: cents.previous / 100,
    advance: cents.advance / 100, unassigned: cents.unassigned / 100,
    pending: cents.pending / 100, registration: cents.registration / 100,
    total: Object.values(cents).reduce((sum, amount) => sum + amount, 0) / 100,
  };
}
