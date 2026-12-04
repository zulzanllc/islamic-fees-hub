-- Re-enable the existing register after disable. Do not rerun its installation.
BEGIN;
GRANT EXECUTE ON FUNCTION public.student_loan_directory(),public.record_student_loan(uuid,uuid,numeric,date,text),public.record_student_loan_repayment(uuid,uuid,numeric,date,text) TO authenticated;
GRANT SELECT ON public.cashbook_student_loans,public.cashbook_student_loan_repayments,public.cashbook_student_loan_audit TO authenticated;
COMMIT;
