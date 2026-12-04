# Dashboard collection breakdown

All collection cards use the existing payment-date filter and collector permissions.
No database rows, pending-balance calculations, salary/Cash Book behavior, or
Payments-page filters are changed.

- Total Collected: all received fee and pending amounts in the selected date range.
- Selected month/period Tuition Collected: tuition `amount_paid` assigned to fee
  months within the selected period; excludes attached `pending_fee_paid`.
- Previous-Month Tuition Collected: tuition `amount_paid` assigned before the first
  selected fee month.
- Pending Balance Collected: `pending_fee_paid`, regardless of the receipt's fee month.
- Registration Collected: registration `amount_paid`.
- Advance-Month Tuition Collected: tuition `amount_paid` assigned after the last
  selected fee month; shown only when nonzero.
- Unassigned-Month Tuition Collected: tuition `amount_paid` with missing/invalid fee
  month; shown only when nonzero. Pending-only receipts are not counted here again.

These components sum to Total Collected exactly, using cent rounding. The existing
unpaid amount/student counts are relabeled Unpaid Fees / Students With Unpaid Fees
to distinguish unpaid balances from money already collected.

The previous October fee-month receipt total (493,495 in the user's query) includes
pending balance components attached to those receipts. The new October tuition
card may therefore be smaller; those components now appear under Pending Balance
Collected. Do not hardcode the reported totals or assume every other-month receipt
is overdue; future-month payments are classified as advances.

For yearly/custom/all-month filters, fee-month classification uses the months
covered by the selected date range; receipt inclusion still uses actual payment dates.

Deploy the frontend normally. No SQL migration or Edge Function changes are required.
The pre-change Dashboard file is saved at
`dashboard-before-collection-breakdown-20261102.local` in the project root. To undo,
compare/restore that file to `src/pages/Dashboard.tsx`, preserving later unrelated
changes. The new helper/tests can be removed after restoring their caller.
