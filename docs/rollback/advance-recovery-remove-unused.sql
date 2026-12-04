-- Only for an UNUSED installation. Once tracked advances exist, disable new
-- scheduling and reconcile first; do not erase debt/recovery history.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.teacher_advances,public.teacher_salaries IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM public.teacher_advances WHERE deduction_month IS NOT NULL)
    OR EXISTS(SELECT 1 FROM public.teacher_advance_recoveries)
    OR EXISTS(SELECT 1 FROM public.teacher_advance_recovery_audit) THEN
    RAISE EXCEPTION 'Recovery tracking has been used. Disable new scheduling and reconcile instead of removing it.';
  END IF;
END $$;
DROP TRIGGER guard_teacher_advance_recovery ON public.teacher_advances;
DROP TRIGGER a_salary_advance_snapshot ON public.teacher_salaries;
DROP TRIGGER a_salary_advance_delete ON public.teacher_salaries;
DROP TRIGGER teacher_salary_advance_recovery ON public.teacher_salaries;
DROP TRIGGER refresh_teacher_advance_recovered ON public.teacher_advance_recoveries;
DROP FUNCTION public.guard_teacher_advance_recovery();
DROP FUNCTION public.guard_salary_advance_snapshot();
DROP FUNCTION public.lock_salary_advance_deletion();
DROP FUNCTION public.apply_salary_advance_recovery();
DROP FUNCTION public.refresh_teacher_advance_recovered();
DROP FUNCTION public.teacher_salary_month_settled(uuid,text);
DROP TABLE public.teacher_advance_recoveries;
DROP TABLE public.teacher_advance_recovery_audit;
ALTER TABLE public.teacher_advances DROP COLUMN deduction_month,DROP COLUMN recovered_amount;
ALTER TABLE public.teacher_salaries DROP COLUMN advance_deduction_snapshot,DROP COLUMN advance_recovery_amount;
ALTER TABLE public.teacher_salary_settings DROP COLUMN advance_recovery_enabled;
COMMIT;
