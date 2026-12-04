# Independent Cash Book Module

## Setup

1. Review `supabase/migrations/20261014120000_create_isolated_cashbook.sql`.
2. Run that migration once in the existing project's Supabase SQL Editor. It is
   transactional and intentionally fails rather than silently adopting an
   unrelated pre-existing table with the same name.
3. Publish the updated portal build and sign in with an administrator account.
4. Open Cash Book, create customers, and enter Cash In / Cash Out transactions.

The migration has not been applied to a remote database by this integration.
No Edge Function redeployment, extra database credentials, or service-role key
is required. The portal's existing authenticated client and login are reused.

## Isolation Boundary

- UI, persistence, types, and calculations live under `src/modules/cashbook`.
- Only the Cash Book route and sidebar link were added to the portal shell.
- Dedicated tables: `cashbook_customers`, `cashbook_transactions`,
  `cashbook_categories`, `cashbook_payment_modes`, and `cashbook_settings`.
- The only data foreign key links Cash Book transactions to Cash Book customers.
- No relationships, triggers, queries, synchronization, or balance adjustments
  connect this module to students, payments, submissions, teachers, or salaries.
- Cash Book uses its own query cache prefix. Portal data hooks are not imported.
- Database policies allow portal administrators and users explicitly assigned
  `can_manage_cashbook`. The Cashbook-only role enables that flag without any
  student, teacher, or admin access. Student viewer/collector permissions do not
  grant Cash Book access. Frontend visibility is not the security boundary.
- Sharing a database still shares infrastructure and privileged operator access;
  separate tables are logical isolation, not separate physical databases.

## Behaviors Preserved From the ZIP

- Cash In / Cash Out entry creation, details, editing, deletion, and CSV export.
- Customer CRUD, customer-specific entries, and customer balances.
- Positive amount expressions with operator precedence, parentheses, unary minus,
  division-by-zero rejection, and two-decimal rounding.
- Cash In, Cash Out, and Net Balance summaries use the selected transaction month,
  or all entries when All Months is selected (the default). The month dropdown
  sits beside Search, Type, and Customer in Entries and also appears in Reports.
  Both controls share the same selection and use month names like October 2026,
  matching the Payments tab. Available months come from Cash Book transaction
  dates, newest first. The month filter
  also scopes reports, customer balances/history, payment mode summaries, and CSV
  export. Search, type, and customer filters continue to narrow the entry table
  without changing the month-level summary cards. No opening balance is carried
  into the selected month's running balance.
- Table running balances use filtered entries, ordered chronologically and then
  displayed newest first. Pagination does not reset the running balance.
- Category activity reports sum Cash In plus Cash Out (not net balance).
- Payment mode summaries and the ability to add modes/categories.
- Customer renames update linked Cash Book entry names atomically. Customer
  deletion retains entry amounts and the historical name.

## Deliberate Safety Improvements

- Customers are optional for Cash In and Cash Out. New entries default to
  No customer, while existing linked entries retain their customer. Apply
  `20261015130000_cashbook_optional_customer.sql` to allow customer-free inserts
  through the existing Cash Book validation trigger. No Edge Function update is
  required for this change, and no existing records are rewritten.

- Replaced the ZIP's unauthenticated service-role API with authenticated queries
  governed by RLS and table grants. No service-role secret is bundled.
- No demo transactions or customers are inserted into the production ledger.
- No silent browser-only financial writes when the database is unavailable.
  Failures are shown and editing requires a successful database load.
- Categories, payment modes, and settings are persisted in dedicated tables,
  instead of being private to one browser's local storage.
- Date/time defaults use Asia/Karachi. Calculations use cent-rounded amounts.
- Currency is a display label, not conversion: changing it does not convert
  existing amounts. Keep PKR unless the whole ledger uses another currency.
- Database reads page through the API response cap before computing totals.
- UI uses portal components; the ZIP's global CSS is not imported.
- Cash Book is lazy-loaded so unrelated portal screens do not load its UI bundle.

## Existing Cash Book Data

The ZIP is left untouched. It contains source/configuration/build output, not a
complete export of database records or browser-local records. No existing Cash
Book database or browser data is deleted, overwritten, or automatically imported.
To migrate those records, obtain an export of customers and transactions plus
any browser-only categories/settings first. Validate counts, amounts, customer
links, and balances before importing into these dedicated tables. Do not upload
or commit the ZIP's `.env` credentials.

## Verification

For the Cashbook-only role, also apply `20261015120000_add_cashbook_only_access.sql`
and follow `docs/cashbook-only-role-setup.md` to deploy the two user-management
functions before assigning the profile.

The automated tests cover the amount parser, totals, filtered running balances,
module query isolation, pagination, UI workflows, and unauthorized route access.
Run `npm test` and `npm run build` after further changes. Live RLS policies must
also be checked in Supabase after the migration is applied, with both an admin
and a non-admin account. Confirm non-admin SELECT and writes are denied.
