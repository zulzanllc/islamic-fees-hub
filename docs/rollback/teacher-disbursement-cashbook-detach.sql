-- Full detach after reconciliation. Preserves source payments, Cash Book amounts,
-- loan payment modes/proofs and audit snapshots. Salary integration/recovery stay installed.
-- Retained loan/advance Cash Book entries become manual; source edits no longer sync.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.teacher_loans,public.teacher_advances,public.cashbook_transactions IN ACCESS EXCLUSIVE MODE;
UPDATE public.teacher_disbursement_cashbook_integration SET enabled=false;
DROP TRIGGER loan_cashbook_post ON public.teacher_loans;
DROP TRIGGER loan_cashbook_cancel ON public.teacher_loans;
DROP TRIGGER advance_cashbook_post ON public.teacher_advances;
DROP TRIGGER advance_cashbook_cancel ON public.teacher_advances;
DROP TRIGGER zy_cashbook_teacher_disbursement_guard ON public.cashbook_transactions;
DROP TRIGGER teacher_disbursement_cashbook_currency ON public.cashbook_settings;
DROP TRIGGER teacher_disbursement_cashbook_activation ON public.teacher_disbursement_cashbook_integration;
DROP FUNCTION public.sync_teacher_disbursement_cashbook();
DROP FUNCTION public.guard_teacher_disbursement_cashbook_entry();
DROP FUNCTION public.guard_teacher_disbursement_cashbook_currency();
DROP FUNCTION public.teacher_disbursement_cashbook_activation();
ALTER TABLE public.cashbook_transactions DROP COLUMN source_loan_id,DROP COLUMN source_advance_id;
DROP TABLE public.teacher_disbursement_cashbook_integration;
COMMIT;
