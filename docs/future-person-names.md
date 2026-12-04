# Future student and teacher name uniqueness

Names are unique separately within Students and within Teachers. A teacher and a student can share a name. Inactive records also reserve their names.

The rule applies only to registrations/imports created after the migration, and subsequent name edits to those new records. Existing records are explicitly grandfathered: their names, existing duplicates, status, fees, salaries and linked financial history are not changed. Existing records remain editable, including name changes. An exempt existing record can therefore retain or acquire a shared name; new records cannot introduce another duplicate.

Matching ignores capitalization, repeated/leading/trailing whitespace (including non-breaking spaces) and canonically equivalent Unicode spelling. It does not use fuzzy matching, transliteration or remove Arabic/Urdu letters or diacritics.

## Install

1. Take a full backup. Test in a separate database first.
2. Run the complete migration `supabase/migrations/20261203120000_future_person_name_uniqueness.sql` in Supabase SQL Editor. No existing duplicate cleanup is required.
3. Deploy the updated frontend and refresh. No Edge Function changes are needed.

The migration adds one legacy/future marker column to each source table and a private derived name-count table. It installs triggers to maintain counts and atomically reserve new names. Existing names are read to initialize counts, not rewritten. The marker is forced for new inserts and cannot be disabled through the application/API.

All creation/import/update paths use the same client checks. The database handles concurrent requests, names outside the loaded list, and direct API writes. Duplicate errors keep entry forms open; CSV failures do not report success. A batch containing a duplicate is rejected without importing part of that batch. Existing CNIC-based teacher import skipping remains as before.

No payment, salary, loan, deposit or Cashbook calculation is changed. Unrelated edits to an existing record do not reserve a new name or require unique legacy names.

## Pause / resume database enforcement

`docs/rollback/future-person-names-disable.sql` removes only the two name triggers. Existing source records, financial data, marker columns, and the private register remain. Frontend validation remains active until the corresponding frontend name checks are reverted; do not revert unrelated changes in the same files.

After pausing, use `docs/rollback/future-person-names-enable.sql` to rebuild the derived counts from current records and restore triggers atomically. Do not just turn the old triggers back on after untracked writes: the counts must be rebuilt. No source names or financial values are changed during rebuilding.

For database restores, prefer a full schema/data restore into a separate project. If restoring source-table exports into an existing installation, pause these triggers during the reviewed restore and rebuild the derived counts before resuming. Do not manually edit the private register or markers through the app.
