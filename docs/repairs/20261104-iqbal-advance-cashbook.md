# Reviewed missing advance posting

Receipt ADV-237F7DA5 identifies Iqbal's Cash advance of Rs. 5,000 given November 4, 2026. The supplied live query identifies source advance `237f7da5-5c4e-4281-8115-305852c013f2`, recorded at 12:15:48 UTC (17:15:48 Pakistan time), with November deduction month, no Cash Book link and no disbursement audit. The current advance activation is 09:24:02 UTC that day; both posting triggers are enabled and their definitions/function match the local tested version.

These observations confirm the missing link, but they do not establish whether the trigger/settings were different at the moment of insertion. Current settings are not a history of their earlier state. This is a specific accounting repair, not a claimed fix for an unproven general trigger defect.

## Apply

1. Keep a database backup or export the source row first:

```sql
SELECT * FROM public.teacher_advances
WHERE id = '237f7da5-5c4e-4281-8115-305852c013f2';
```

2. Run the entire `20261104-iqbal-advance-cashbook.sql` script in the same Supabase project's SQL Editor. It validates the reviewed ID, teacher, amount, original payment date/mode, activation and absence of prior audit. It briefly locks the source and ledger tables, with a five-second lock timeout, to protect the duplicate check. If a same-date unlinked Cash Out for Cash 5,000 exists, it stops for reconciliation instead of creating another entry. The candidate could be a legitimate different payment; review it before proceeding rather than deleting it.
3. The script uses a one-use trigger/helper to post through the existing Cash Book guard and record a disbursement audit snapshot. It removes the helper objects within the same transaction. Original posting/recovery triggers remain enabled. There is no blanket backfill and no change to source amount, payment date, deduction month or recovered balance. A repeated run with an already-correct link creates no extra entry or audit.
4. Verify the final returned row: non-null `cashbook_id`, `cash_out`, `Advance Salary`, `Cash`, amount 5,000 and November 4 payment date. Refresh Cash Book; select November 2026, Cash and Advance Salary with All Customers and no conflicting date/search filters.

If any statement errors, no repair is committed. Stop and report the message. If your SQL session remains in an aborted transaction, issue `ROLLBACK;` before another query. No application or Edge Function deployment is required for this one-record correction.

## Undo

`20261104-iqbal-advance-cashbook-undo.sql` removes only the unchanged entry marked as this reviewed repair and writes a DELETE audit snapshot. It retains the actual advance and all recovery details, restores the missing-link state, and does not disable future posting. It refuses if the repaired entry's amount/date/mode or repair marker changed. This is an undo of the accounting correction, not a real-world refund. Do not run it as part of normal installation.

The isolated database tests recreate the supplied missing-link state, verify one posting across two repair runs, unchanged source details, removal of helper objects, preserved INSERT/DELETE audit, repeated undo safety, and refusal when a manual payment may already cover the disbursement. Existing salary and advance recovery tests run alongside them. No tests connect to the live database.
