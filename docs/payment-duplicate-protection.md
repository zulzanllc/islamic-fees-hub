# Student payment duplicate-submit protection

Applies to Payments, Pending Fees, and Student Details. No migration, Edge Function
deployment, or cleanup SQL is needed. Existing payment rows are not modified.

## Behavior

- A synchronous guard blocks rapid repeat submissions before React rerenders.
- Payment fields and save buttons are disabled during saving; dialogs cannot be dismissed.
- Each operation has a random UUID used as the existing payments primary key.
- Retries in the same mounted screen retain that UUID. PostgreSQL's existing primary
  key rejects a second insert; the app confirms the saved row's details and returns
  the original receipt instead of inserting or updating another payment.
- Errors are surfaced, not treated as success; the dialog remains open.
- An unconfirmed operation cannot silently change its details and retry as a new payment.
- After confirmed success, the next legitimate operation receives a new UUID. There
  is no blanket student/month/amount uniqueness rule or historical deduplication.

This protects repeat clicks and same-screen retries. It does not identify separate
operations in different tabs, collectors' accounts, or browser sessions as the same
real-world payment. After reloading/leaving a screen following a lost response,
check receipts before paying again. Old deployed clients remain unprotected until
the updated frontend is deployed and those clients reload.

## Verification and deployment

Run `npm test -- --maxWorkers=2 --testTimeout=15000` and `npm run build`.
On a test project, check rapid double-clicks, slow saves, failed requests and retries,
original receipt preservation, and separate legitimate pending-fee collections.
Then deploy the frontend normally. No existing duplicate is deleted by deployment.

## Rollback

Copies of the four existing modified files were saved before edits under the ignored
`payment-protection-before-20261102.local/` folder in the project root:
`src/store/useStore.ts`, `src/pages/Payments.tsx`, `src/pages/PendingFees.tsx`, and
`src/pages/StudentDetail.tsx`. Compare and restore only these changes if later work
has occurred. The two new helper files can be removed after restoring their callers.
Restore the previous frontend release to roll back deployment; no database rollback
is needed. All recorded payments remain. Never reset the entire dirty checkout.
