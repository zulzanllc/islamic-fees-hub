# Teacher loan and advance Cash Book posting

New teacher loans post one **Teacher Loan / Cash Out** for the amount disbursed. New advances post one **Advance Salary / Cash Out**. Both use the actual payment date and Cash/Online mode, display the teacher name, and retain a unique source-record link.

Existing salary posting still uses only `net_paid`. Salary deductions, changing an advance's deduction month, recovery balance refreshes, loan remaining/status changes and repayment-plan updates do not create cash movements. For example: loan disbursed 10,000 + advance disbursed 5,000 + salary net paid 28,000 = total Cash Out 43,000. The 15,000 deducted from salary is not also posted as Cash In.

This stage does not implement a separate repayment-receipt workflow. If a teacher actually pays money back outside salary, record that real cash receipt once as a manual Cash In in the relevant category, and reconcile its source balance. A balance/status edit by itself is not evidence that money was received and never automatically creates Cash In. Bonuses remain outside this integration.

## Preserve the existing portal

No live SQL is automatically applied. The new migration installs two independent switches, both disabled. It does not change the salary integration switch, its activation timestamp, the advance-recovery switch, student tables or fee calculations. No Edge Function deployment is needed.

Existing advances/loans are not backfilled, including Iqbal's October 31 advance. Scheduling that existing advance for November remains a recovery operation, not a new disbursement.

Old loans have `payment_mode = NULL`, displayed as not recorded in their edit form/receipt. Their mode is not guessed. New loans capture Cash/Online and require proof for Online. The database also validates proof for eligible Online postings. The teacher dashboard now opens the existing Advance Salary page so issuing advances uses its request retry/double-click protection and deduction-month rules consistently.

## Install, test, then activate

1. Keep a restorable database backup and verify on your Supabase clone first. Existing Cash Book migrations (including optional customers), the October 30 salary Cash Book integration, source teacher loan/advance tables, and salary prerequisites must exist. Keep the November 3 advance-recovery migration installed if already in use.
2. Run **only** `supabase/migrations/20261104120000_teacher_disbursement_cashbook.sql` once. Do not rerun older installation migrations. If any statement fails, the transaction aborts. Do not continue with a partially copied script.
3. Deploy the updated frontend after the migration, then refresh open pages. Old clients can still use existing fields while the new switches are disabled. Once loan posting is enabled, an old loan client that omits Cash/Online mode receives a validation error instead of producing a misleading Cash Out. The updated loan form needs the new payment fields installed; a missing-column error requires this migration, not a retry without payment details.
4. Confirm Cash Book currency is PKR, then explicitly activate either or both switches. This step is required; installing the migration alone does not post payments:

```sql
UPDATE public.teacher_disbursement_cashbook_integration
SET enabled = true
WHERE source_kind IN ('loan', 'advance')
RETURNING source_kind, enabled, activated_at,
  activated_at AT TIME ZONE 'Asia/Karachi' AS activated_at_pakistan;
```

To activate only one, replace the `WHERE` clause with `WHERE source_kind = 'loan'` or `WHERE source_kind = 'advance'`. Each switch records its own activation timestamp. Repeating `enabled = true` while already enabled retains that timestamp.

5. Verify one genuine/new test loan and one advance in the clone. Check their Cash Out amounts, actual payment dates, payment mode, teacher, category and reference. Verify a salary containing loan/advance deductions still posts only net cash paid. Test a failed save, a retry, source correction/cancellation and an existing historical advance recovery before enabling production.

Only source records INSERTed after activation, with actual payment date on/after that activation date in Asia/Karachi, post automatically. Entering a backdated disbursement before the cutoff is excluded. Editing an old unlinked record never enrolls it, even when changing its amount/date or a legacy advance's deduction month. No retroactive posting occurs when enabling/re-enabling.

The source save and linked Cash Book write commit or fail together. Failed saves remain open; retry in the same form to reuse its request ID. After reloading the browser or moving to a different screen, check source history before independently recording payment again. Different request IDs can represent separate payments; verify the real disbursement before repeating it.

## Corrections, cancellation and access

Cash Book marks these rows Loan-linked/Advance-linked and hides direct edit/delete actions. The database rejects direct changes, deletion, fabricated links and reassignment. Manual entries keep their existing workflow and permissions. Source posting uses the original loan/advance permission; it does not grant teacher-only users access to manual Cash Book records or integration configuration/audits.

Change a disbursement through Teacher Loans or Advance Salary. Amount/date/mode/teacher/notes corrections update the same linked Cash Book row and append private audit snapshots. A source cancellation deletes its linked row transactionally and preserves audit. Disabling a switch stops new posting; existing linked corrections and cancellations still synchronize.

The advance-recovery guards remain in force. A recovered advance cannot be deleted or have financial details changed until linked salary recovery is corrected. If an operation fails that guard, its Cash Book changes also roll back. Loan corrections/cancellations must still be reconciled with repayments and salary history; they do not imply real cash was refunded. Teacher deletion may cascade into source cancellation; prefer archiving teachers whose financial history must remain intact.

Refresh Cash Book and check month/date/type/mode/customer/search filters when verifying a payment. Linked disbursements do not create customer-directory records, so choosing a specific customer can hide them.

Read-only review:

```sql
SELECT * FROM public.teacher_disbursement_cashbook_integration;

SELECT id, source_loan_id, source_advance_id, customer_name,
       type, category, transaction_date, payment_mode, amount
FROM public.cashbook_transactions
WHERE source_loan_id IS NOT NULL OR source_advance_id IS NOT NULL
ORDER BY created_at DESC;

SELECT source_kind, source_id, transaction_id, action, recorded_at,
       previous_entry, next_entry
FROM public.teacher_disbursement_cashbook_audit
ORDER BY id DESC;
```

## Revert

Stop new loan/advance posting without deleting records:

```sql
UPDATE public.teacher_disbursement_cashbook_integration
SET enabled = false
WHERE source_kind IN ('loan', 'advance')
RETURNING source_kind, enabled, activated_at;
```

This does not disable salary Cash Book posting or advance recovery. Existing links still synchronize. Payments entered while disabled are not backfilled when re-enabled; re-enabling starts a new activation point.

For full detachment after reconciliation, use `docs/rollback/teacher-disbursement-cashbook-detach.sql`. It retains all loan/advance source records, all Cash Book amounts, loan payment modes/proofs and the new audit table. It removes only new source links, posting/protection triggers and integration configuration. Retained linked Cash Book rows become manual and subsequent source changes no longer synchronize. Salary posting and advance recovery remain installed. Pause writes briefly while detaching; a five-second lock timeout aborts rather than waiting indefinitely.

Do not run the original salary detach script while this module remains installed: detach this module first if removing the salary integration too. Do not blindly rerun the new installation after detaching; preserved audit/mode columns and now-manual ledger entries require a reviewed reinstallation to avoid duplicates.

Before code edits, six existing files were copied into the ignored project folder `teacher-disbursement-cashbook-before-20261104.local`: salary/loan store, loan page, teacher dashboard, shared types, Cash Book page and Cash Book types. These copies include all earlier work and are a code baseline, not a database backup. Disable new posting before any code rollback. Restore only the reviewed changes; preserve subsequent edits and never reset the whole working tree. Do not restore an old database over newer live payments.

## Verification

`npm.cmd run test:salary-db` uses isolated PGlite fixtures, not your Supabase project. It runs the real salary, advance-recovery and disbursement migrations together. Frontend tests cover loan save errors/retries and linked-row protection. Run `npm.cmd test -- --maxWorkers=2 --testTimeout=15000` and `npm.cmd run build`, and verify deployed policies and actual payment workflows on the Supabase clone before production activation.
