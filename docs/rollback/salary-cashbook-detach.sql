-- OPTIONAL FULL DETACH, NOT A MIGRATION. Back up and reconcile before running.
-- Preserves all salary rows, Cash Book amounts, and the salary_cashbook_audit table.
-- Removes source links/protection: retained Cash Book entries become manual entries.
BEGIN;
SET LOCAL lock_timeout = '5s';
UPDATE public.salary_cashbook_integration SET enabled = false WHERE id = 1;
DROP TRIGGER salary_cashbook_post ON public.teacher_salaries;
DROP TRIGGER salary_cashbook_cancel ON public.teacher_salaries;
DROP TRIGGER zz_cashbook_salary_guard ON public.cashbook_transactions;
DROP TRIGGER salary_cashbook_currency ON public.cashbook_settings;
DROP TRIGGER salary_cashbook_activation ON public.salary_cashbook_integration;
DROP FUNCTION public.sync_salary_cashbook();
DROP FUNCTION public.guard_salary_cashbook_entry();
DROP FUNCTION public.guard_salary_cashbook_currency();
DROP FUNCTION public.salary_cashbook_activation();
ALTER TABLE public.cashbook_transactions DROP COLUMN source_salary_id;
DROP TABLE public.salary_cashbook_integration;
COMMIT;
