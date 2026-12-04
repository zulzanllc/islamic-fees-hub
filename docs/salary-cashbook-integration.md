# Salary to Cash Book: deployment and rollback

## Scope

This is salary-only integration. Advances, loans, deductions, and their calculations
are not integrated or rewritten. The database posts the salary's saved `net_paid`,
not base salary. Loan and advance deductions are included in that net value already;
they do not create additional Cash In or Cash Out entries.

No SQL is automatically applied by the app. No live database or Edge Function was
changed during implementation. The new migration installs disabled. Existing app
versions keep working with the additive migration; new app code also works before
the migration (entries simply have no salary source property).

## Step 1: preserve the baseline

Before edits, copies of seven existing application/dependency files were saved under:
`salary-cashbook-before-20261030.local/` in the project root. This ignored local
folder includes both salary pages, the salary store, Cash Book page/types, and both package files.
Keep an additional safe copy outside the working checkout. It is a code baseline,
NOT a database backup. Do not restore those files over later unrelated edits.

Preserve database backups, actual Storage files, Edge Functions/configuration, and
test restoration first. Do not use an old whole-database restore as routine rollback:
it can erase legitimate payments recorded after the backup.

## Step 2: install on the test project, still disabled

Verify the Supabase project reference before running any SQL. The prerequisite
Cash Book migrations (including optional customer support), salary bonus, and
attendance deduction columns must already be installed.

Run only `supabase/migrations/20261030120000_salary_cashbook_future_only.sql`.
Do not replay all old migrations against an existing populated project. The new
migration adds a salary source column/index/FK, a configuration row, a private audit
table, and triggers/functions. It does not backfill payments or change old balances.

Verify:

```sql
SELECT * FROM public.salary_cashbook_integration;
SELECT count(*) FROM public.cashbook_transactions WHERE source_salary_id IS NOT NULL;
```

Expect `enabled = false`, `activated_at = NULL`, and zero linked entries.
Revert at this stage: leave disabled, or use the optional full-detach script below.

## Step 3: activate deliberately

Only after confirming the correct project and Cash Book currency PKR:

```sql
UPDATE public.salary_cashbook_integration SET enabled = true WHERE id = 1;
SELECT * FROM public.salary_cashbook_integration;
```

The trigger records the activation timestamp automatically. A salary is eligible
only when INSERTed after activation with Date Paid on/after the activation date
in Asia/Karachi. Salary month is not the cutoff: paying an older month's salary
today is a new payment. A newly entered backdated payment before the cutoff is
not posted. Edits to existing unlinked salaries never post, including salaries
recorded while disabled. Re-enabling starts a new activation point, with no backfill.

Every eligible positive salary creates one Salary Cash Out with teacher name,
payment date, Cash/Online mode, salary ID and deduction breakdown. No customer is
created or merged. The saved net amount is authoritative; calculations are unchanged.
Zero-net records create no entry; later editing such an unlinked record does not
post it. Negative/nonfinite/out-of-range eligible payments are rejected atomically.
Partial payments/top-ups from Pending Salaries remain supported: each actual payment
gets its own Cash Out. Both salary screens retain a request UUID on retry and block
double-clicks. Separate administrators using different request IDs can still record
separate payments; verify Salary History before independently disbursing again.
After a lost response, retry in the same open screen. If the browser was reloaded
or another screen is used, check Salary History before paying again: the request
ID is retained in the current screen, not across browser sessions.

## Step 4: verify before production

Run `npm test`, `npm run test:salary-db`, and `npm run build` locally. The database
suite runs the SQL in an isolated embedded PostgreSQL instance, never Supabase.
It complements, but does not replace, a test-project check with deployed policies.

1. Record a test salary: base 30,000, advance recovery 5,000, loan recovery 2,000;
   verify one Cash Out of 23,000, not three entries.
2. Test Cash and Online (Online proof remains the salary page's requirement).
3. Retry the same request/double-click; verify one salary and one linked entry.
   Also verify Pending Salaries partial payments/top-ups each post the actual amount.
4. Edit a historical salary: verify no Cash Book entry appears.
5. Edit a linked salary amount/notes: the same Cash Book entry is updated, with audit.
6. Direct Cash Book edits/deletes of linked entries must be blocked in UI and database.
7. Delete a linked test salary: its Cash Book entry is removed in the same transaction;
   audit snapshots remain. This corrects/cancels a record; it does NOT mean money was
   refunded. Record any real refund separately. Deleting a teacher can cascade into
   salary deletion, so review linked payments before deleting teachers.
8. Fail a Cash Book insert/update deliberately in the test project: salary save must
   fail too. Existing manual Cash Book entries must remain editable and unchanged.
9. Disable and verify new salaries no longer post; already-linked edits/cancellations
   still sync, preventing drift. Review these before removing triggers in an emergency.
10. Verify salary-only users can post via their salary permissions but cannot edit
    manual Cash Book data or the integration settings/audit. Test actual deployed RLS.

The existing follow-up loan-plan updates on the salary screen remain its existing
workflow; this integration makes salary + Cash Book atomic, not those separate requests.
No historic loans/advances are added to Cash Book. Until later stages, Cash Book does
not automatically include every teacher-related money movement.

Review source matches (SQL Editor/admin connection):

```sql
SELECT s.id, s.date_paid, s.net_paid, c.id AS cashbook_id,
       c.amount, c.transaction_date, c.payment_mode
FROM public.teacher_salaries s
JOIN public.cashbook_transactions c ON c.source_salary_id = s.id;

SELECT salary_id, action, recorded_at, actor_id, previous_entry, next_entry
FROM public.salary_cashbook_audit ORDER BY id DESC;
```

## Diagnose missing salary entries

If a salary appears missing from Cash Book, first run the read-only queries in
`docs/diagnose-salary-cashbook.sql` against the portal's project. They show the
configuration, posting trigger state, and latest 30 salary-to-ledger matches.
A posted entry may be hidden by a month/date/mode/customer/search filter. An
unlinked payment may have been recorded while disabled or backdated before the
activation date. Current activation settings do not prove what was enabled at
an earlier payment time. Do not delete/re-record salaries or insert manual Cash
Out entries until the affected salary and any existing manual entry are reviewed.
The diagnostic queries do not change records or enable/backfill the integration.

If the settings show `enabled = false` and `activated_at = NULL`, posting has never
been activated in that database. Enabled triggers alone do not activate posting.
Use the activation command in Step 3; do not reinstall the migration. Payments
already saved remain unlinked under the future-only rule. Reconcile those against
any manual Cash Out entries before planning an individual historical correction.

## Immediate rollback: stop new posting, preserve all records

```sql
UPDATE public.salary_cashbook_integration SET enabled = false WHERE id = 1;
```

This is the recommended first response. It stops NEW posting only. Linked historical
entries remain protected and source edits/deletes still sync; nothing is deleted by
the disable command. Missing salaries recorded while disabled are not backfilled.
No app rebuild or Edge Function deployment is needed for this switch.

## Full detach, only after reconciliation

Pause salary/Cash Book writes briefly. Export the source mapping and audit, then
review `docs/rollback/salary-cashbook-detach.sql`. It removes only the new integration
objects/source column and retains salary rows, ledger entries, and the audit table.
Retained ledger entries become manual; subsequent salary edits will no longer sync.
It is NOT an undo of cash movements. No blanket DELETE, TRUNCATE, CASCADE, or old
database restore is used. If locking fails, the transaction aborts; retry later.
Reinstallation after a full detach needs review: the retained audit table and manual
entries must be reconciled first. Do not blindly re-run the installation migration.

## Code rollback

Disable database posting first. Compare each baseline file with its current version
and restore only this feature's changes. If no subsequent changes were made, restore
the seven baseline files directly. `npm ci` restores the package lock's dependencies.
Remove the newly added salary integration tests/documentation/migration from a future
release as appropriate; deleting the migration file does not undo SQL already applied.
The existing Cash Book page test also gained a salary-linked read-only test; remove
only that case if reverting test coverage, not its unrelated pre-existing tests.
Never run `git reset --hard`: the checkout already had unrelated changes.

Existing backups contain sensitive Auth data. Keep backups and audit exports private.
