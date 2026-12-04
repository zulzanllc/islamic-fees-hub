# Independent student loan register

The Cash Book → Loans tab records student loans and repayments in PKR. It uses its own three tables, student directory RPC, mutation RPCs and React Query key. It does not call the Cash Book transaction repository, post Cash In/Out entries, or update fee balances, teacher loans, salaries, advances, customers, categories, payment modes or Cash Book settings. Its summary cards are loan totals rather than Cash Book totals. Existing teacher-loan posting continues separately.

## Install

1. Back up the database and test against the clone first.
2. Run the complete `supabase/migrations/20261126120000_independent_student_loans.sql` once in Supabase SQL Editor, in the project used by the app. It expects existing `students` and `can_access_cashbook()` objects. It creates three register tables, enables RLS, grants read access to authorized staff and installs three authenticated RPCs. No existing financial table is altered and no posting trigger is installed.
3. Deploy the frontend, or refresh localhost. No Edge Function deployment is required.
4. Open Cash Book → Loans. If installation is missing, this tab shows a setup message; Entries and the other Cash Book tabs continue to work.

## Use

- The tab loads all students, including inactive students. The searchable selector accepts student names (including Arabic/Urdu), codes and classes. The Student Balances table includes students without loans, with pagination.
- Select a student or click View History. Summary cards then show that student's total borrowed, repaid and outstanding amounts. All Students shows the combined register totals.
- Click Issue Student Loan, select an existing student, and enter the amount, actual issue date and optional notes. Each saved loan receives its own reference and date.
- Click Record Repayment beside the specific loan being repaid. Enter the amount, actual repayment date and notes. A repayment cannot be dated before the loan or exceed its outstanding balance. To repay multiple loans, record the amount allocated to each loan separately.
- Status is calculated automatically as Not repaid, Partially repaid or Fully repaid. No loans means the student has no loan records. Fully repaid loans remain in history.
- The selected student's Complete Loan & Repayment History shows all events, amounts, references, notes, actual dates and recorded timestamps in Pakistan time. The complete history is paginated rather than truncated.
- Refresh Loans updates only the loan register. The Cash Book's month, mode, category and customer filters do not filter this independent register.

## Save integrity and access

Cash Book access is required for reading and recording student loans. Cashbook-only users are allowed to see the minimal student identity directory needed by this feature: ID, name, code, class and status. This does not grant access to student contact information, fees or the student management module.

Ordinary authenticated clients cannot insert, update or delete these tables directly. The issue/repayment RPCs validate permissions, amount precision, dates and notes and add an audit record in the same transaction. Request UUIDs prevent duplicate records when the same save is retried. Repayments lock the loan row before calculating its remaining balance to prevent competing overpayments.

After a save error, retry the same details in the same open form to reuse its request ID. If you close the form, reload the app or change the payment, review history before recording it again. Server validation remains authoritative if another staff member records a repayment while your screen is open. A failed refresh after a successful save should be handled by Refresh Loans, rather than repeating the payment.

This initial register preserves posted records as append-only history. Editing/deleting a posted loan or repayment is not included. If a correction workflow is needed, it should use reviewed, audited reversal entries rather than deleting the payment history.

Student renaming does not rewrite historical loan snapshots. Student deletion sets the source FK to null and retains the immutable reference, name, class and code snapshot, repayments and audit history. An archived student remains selectable for history and repayment, but cannot receive a new loan through a deleted student record.

## Backup and revert

Include `cashbook_student_loans`, `cashbook_student_loan_repayments` and `cashbook_student_loan_audit` plus the three RPC definitions and policies in the database backup. The existing selective Google Sheets backup does not automatically include these new tables.

To disable only this register's database access while retaining its history, run `docs/rollback/student-loan-register-disable.sql`, then remove the Loans tab's frontend integration in a reviewed code rollback. Restore access with `docs/rollback/student-loan-register-enable.sql`; do not rerun the installation migration. The rollback scripts retain existing loans, repayments, audits and all other modules' grants. A full schema removal should be separately reviewed after exporting this history.

## Verification

Database tests in `tests/database/studentLoans.test.ts` run the actual migration in isolated PGlite. They exercise exact repayments, duplicate requests, overpayment, dates, precision, RLS, minimal directory access, competing repayments and retained history. A test financial table rejects every write while loan/repayment operations succeed and the original financial records remain identical. UI tests cover student search, issuing/retrying, partial/full repayment, overpayment validation and unchanged Cash Book totals after using the Loans tab.
