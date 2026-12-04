-- Disable only the independent register. All recorded data is retained.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.student_loan_directory(),public.record_student_loan(uuid,uuid,numeric,date,text),public.record_student_loan_repayment(uuid,uuid,numeric,date,text) FROM authenticated;
REVOKE SELECT ON public.cashbook_student_loans,public.cashbook_student_loan_repayments,public.cashbook_student_loan_audit FROM authenticated;
COMMIT;
