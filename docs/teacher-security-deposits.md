# Teacher security deposits

Automatic monthly salary deductions with no overall collection target. This feature is initially disabled. No historical salary, advance, loan or Cashbook records are backfilled.

## Install and enable

1. Take a full database backup and verify restoration in a separate project. Include functions, triggers, RLS policies and all existing financial tables.
2. Test the updated frontend and `supabase/migrations/20261202120000_teacher_security_deposits.sql` together in that project first. Required existing migrations include salary Cashbook integration and teacher advance recovery. The migration checks the deployed advance guard before updating its settlement expression and rolls back if it differs.
3. Run the entire new migration (BEGIN through COMMIT) in Supabase SQL Editor. All six new tables have RLS enabled. No Edge Function deployment is required.
4. Deploy the updated frontend. Existing salary entry continues while security is disabled. An older frontend cannot post an enabled security deduction silently: the database rejects missing/stale deduction details.
5. Open Teachers → Security Deposits. Choose the default monthly deduction (Rs. 1,000 initially), start month, enable automatic deductions, and Save Security Settings. Only users with salary-management permission can configure or refund.
6. Optional: View details for a teacher and save a teacher-specific rate. Zero exempts that teacher. Teacher rates remain overrides until explicitly changed; updating the default does not replace overrides.
7. Review the salary preview before recording the next real salary. Do not create a live test salary merely to verify the UI.

## Calculation rules

- Example: base Rs. 43,000 − advances Rs. 5,000 − security Rs. 1,000 = actual payout Rs. 37,000.
- Salary receipts, salary history, teacher details, pending salary calculations/CSV and dashboard pending totals recognize the separate security deduction.
- Cashbook receives only the actual net salary payout using its existing salary link. Security withheld is not an additional Cash In or Cash Out.
- Existing loan, attendance, other and advance deductions take priority. Security is limited to remaining salary capacity. A zero-cash security-only settlement is supported through Pending Salaries.
- A teacher/month's rate is frozen on its first eligible salary payment, including a zero collection if other deductions consume capacity. No existing salary month is enrolled if it already has legacy/pre-enablement salary records.
- Partial payments collect only the uncollected monthly amount, not the full rate each time. Teacher-level locks prevent competing requests from collecting twice. Payment retries retain the existing salary request UUID.
- Rate changes apply to new, not-yet-started eligible salary months. Paid receipts do not change. Previously started months keep their saved rate.
- A monthly shortfall is shown in Deposit Details and pending salary calculations. It is not added to next month's rate automatically. There is no lifetime target or maximum total deposit.
- Disabling automatic deductions pauses new deductions, including top-ups of started months. Recorded collections, frozen monthly rates, refunds and balances remain. Re-enabling resumes eligible deductions.
- A saved salary can be corrected or deleted through the existing salary workflow. Its collection updates or reverses in the same database transaction as advance/Cashbook effects. Immutable audit snapshots retain the before/after values. A correction cannot increase the saved security deduction; use the remaining salary payment workflow for an additional collection.
- Corrections/deletions that would reduce collected deposits below refunds already paid are rejected. Resolve the real-world refund discrepancy before correcting those salaries.
- Deposit-linked teacher records cannot be deleted; mark a teacher inactive to retain financial history.

## Refunds and reporting

View details shows collected, refunded and held amounts, monthly shortfalls, transaction history and CSV export. Refunds require an amount, actual date (not before the most recent collection), payment mode and reason/reference. They cannot exceed the balance held. Stable request references prevent duplicate retries. No direct ledger writes are granted to application users.

Refunds are register-only in this release. They do **not** create Cashbook transactions. Record a real refund separately in Cashbook if needed; the UI states this explicitly. Direct deposit payments outside salary and historical opening balances are not imported automatically.

This is an additive change to `teacher_salaries` (deduction and rate snapshot columns), plus six dedicated security tables and secured functions/triggers. Two existing advance functions are updated only to include security in salary settlement; advance eligibility/allocation remains unchanged. Existing source tables for students, fees, loans, advances and Cashbook are not restructured.

## Revert / pause safely

Run `docs/rollback/teacher-security-deposits-disable.sql`. It pauses future salary deductions and disables refund recording, retaining history and salary/Cashbook records. Do not drop security columns or restore an older frontend after collecting deposits: that frontend would not include saved security deductions in pending salary calculations.

Use `docs/rollback/teacher-security-deposits-enable.sql` to restore the module without reinstalling its migration. It restores refund permission and re-enables collection using saved settings. Review the default, overrides and start month before resuming.

A complete structural rollback is appropriate only before any security collection/refund, or through a reviewed restore/reconciliation plan. Disabling is the recommended operational rollback once financial history exists.

Existing selective Google Sheets backups do not include these security tables. Continue full database backups; a CSV history export is not a full database backup.
