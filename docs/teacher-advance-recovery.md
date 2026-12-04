# Teacher advance carry-forward

## Behavior

An advance keeps its actual Date Given and payment month. Its separate Deduction Month defaults to the first unpaid salary month, starting with the payment month. The administrator confirms that month before saving. A month is settled when recorded cash payments plus deductions, less bonuses, cover its recorded base salary; a partially paid month remains eligible.

Example: Iqbal's October salary of Rs. 30,000 is already paid. An advance of Rs. 5,000 given on October 31 retains that payment date and payment month, with November suggested for deduction. His November salary records Rs. 5,000 advance recovery and Rs. 25,000 net payment. December does not deduct the same advance again.

If an advance exceeds available salary, only the available amount is recovered. The remainder stays on the same advance and remains eligible in later salary months. There is no copied advance or second disbursement. Older eligible advances are recovered first. Existing loans, attendance deductions, and other salary deductions reduce the amount available for tracked advances.

Both Salaries and Pending Salaries save the recovery together with the payment. Partial top-ups do not repeat deductions already recorded. A settlement consisting entirely of advance recovery can record zero cash paid. The database rechecks the outstanding balance and rejects stale calculations, including attempts from an older client to omit a due recovery.

The Advance Salary list shows payment month, deduction month, recovered amount, remaining amount, and recovery status. Salary slips use the saved advance breakdown for new salaries, so a later advance cannot change that breakdown.

## Historical records

Existing advances have no deduction month and display as legacy records. Existing salaries retain their historical breakdown behavior. Neither is automatically rewritten or enrolled. This also applies to Iqbal's advance if it was entered before this feature was enabled.

Before scheduling an old advance, individually verify the original payment, all salary deductions, and any repayments. Ordinary application users cannot enroll legacy advances. An administrator can schedule a reviewed, wholly unrecovered legacy advance through SQL, but must first exclude any previous recovery; this migration does not infer that from history. Partially recovered legacy balances need an individually reconciled migration rather than an automatic reassignment.

## Installation and activation

No production SQL is executed by this code change. The migration is additive and starts disabled. No Edge Function deployment is needed.

1. Take a restorable database backup and test in a separate Supabase project first. Existing teacher salary, advance, salary settings, permissions, attendance deduction, and bonus schema must already be installed. Cash Book integration is optional; keep its existing migration/configuration if already in use.
2. Apply `supabase/migrations/20261103120000_teacher_advance_recovery.sql` once. It adds the tracking fields, recovery links, private audit history, and transactional guards. It does not backfill financial records. The transaction rolls back if installation fails.
3. Deploy this frontend and refresh all salary/advance screens. Before the migration, the frontend continues to use the old schema. After migration, it can save salary deduction snapshots even while new advance scheduling remains disabled.
4. Enable new scheduling in the test project, then repeat your real workflows before enabling production:

```sql
UPDATE public.teacher_salary_settings
SET advance_recovery_enabled = true
WHERE id = 1;

SELECT id, advance_recovery_enabled
FROM public.teacher_salary_settings
WHERE id = 1;
```

Confirm the settings row exists and the result is `true`. Do not enable production before the updated frontend is deployed: old advance screens intentionally receive a validation error rather than create untracked advances.

5. Verify: paid October -> advance on October 31 -> suggested November -> November recovery once -> December no repeat. Also verify partial salary payments, an advance larger than salary, multiple advances, a correction/cancellation, Cash/Online proof requirements, and existing loan deductions.

New tracked advances require a positive amount with at most two decimal places. Their deduction month cannot precede their payment month or target a settled salary month. A failed or unconfirmed save retains its request ID for a safe retry; refresh and review before initiating a different payment.

## Cash Book and corrections

This change does not integrate advance disbursements into Cash Book. The existing salary integration continues to post only the actual salary `net_paid`. Advance recovery is a deduction, not a separate cash-in or cash-out. Student fees and collections are not changed.

Recovery links, advance balances, and linked salary Cash Book updates commit or roll back in the same database transaction. Deleting a salary releases its recoveries and follows the existing Cash Book cancellation behavior. Editing a salary retains its original recovery unless lower available salary requires reducing that recovery; the released balance remains available later. It does not add newly issued advances to an old salary automatically.

A recovered advance's financial details cannot be changed or deleted until its linked salary recovery is corrected. Notes/proof can still be edited. Prefer archiving a teacher over deleting financial history. A cancellation reverses recorded recovery; it does not prove a real-world refund took place.

The existing Cash Book guard rejects changing a linked positive salary payment to zero. If that correction is needed, reconcile the actual money movement and cancel/re-record the salary as appropriate. This feature preserves that guard.

Review tracked balances (read-only):

```sql
SELECT id, teacher_id, date_given, month AS payment_month,
       deduction_month, amount, recovered_amount,
       amount - recovered_amount AS remaining_amount
FROM public.teacher_advances
WHERE deduction_month IS NOT NULL
ORDER BY teacher_id, deduction_month, date_given, id;

SELECT r.salary_id, s.teacher_id, s.month AS salary_month, s.date_paid,
       r.advance_id, r.amount AS recovered
FROM public.teacher_advance_recoveries r
JOIN public.teacher_salaries s ON s.id = r.salary_id
ORDER BY s.teacher_id, s.month, s.date_paid, r.advance_id;
```

Recovery links are readable only with existing teacher-view permission. Direct application writes to the recovery ledger are forbidden. The separate audit table is available to database administrators; salary cancellation preserves that audit history.

## Reverting

To stop creating newly tracked advances:

```sql
UPDATE public.teacher_salary_settings
SET advance_recovery_enabled = false
WHERE id = 1;
```

This restores the legacy advance issuance workflow. It does **not** erase tracking or stop repayment of advances already scheduled. Keep the updated salary code and database guards until those balances are reconciled. Turning the flag off alone is not a full rollback. An old frontend may be blocked from paying salaries with due tracked advances, intentionally preventing missed deductions.

For an unused installation only, `docs/rollback/advance-recovery-remove-unused.sql` removes the additions transactionally. It refuses to run if a tracked advance, recovery, or recovery audit exists. It leaves all original teacher/salary tables and records in place. Salary snapshot columns are removed, so even an unused installation loses those new breakdown snapshots. Review before running, deploy the matching frontend, and refresh open screens.

Before this work, the ten changed existing files were copied to the local ignored folder `advance-recovery-before-20261103.local` under the project root. Restore only the reviewed feature changes from those copies if removing the code; preserve any subsequent edits. Do not reset the whole working tree. Added files are the migration, recovery helper/tests, database tests, and this guide/rollback script. Once tracking has been used, reconcile recorded balances and recovery history before any full removal; do not blindly drop the tables or restore a backup over newer production data.

## Local verification

```powershell
npm.cmd test -- --maxWorkers=2 --testTimeout=15000
npm.cmd run test:salary-db
npm.cmd run build
```

Database tests run against isolated PGlite fixtures, including the existing salary Cash Book triggers. They do not connect to your Supabase project. They cover allocation, partial recovery, stale clients, historical preservation, corrections, cancellation, permissions, disabled scheduling, legacy enrollment restrictions, and the guarded removal script. Verify on your Supabase clone before production activation as well.
