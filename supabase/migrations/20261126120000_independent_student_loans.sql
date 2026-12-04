-- Independent student loan register. No financial posting triggers are installed.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.cashbook_student_loans (
  id uuid PRIMARY KEY,
  student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  student_reference uuid NOT NULL,
  student_name text NOT NULL,
  student_code text NOT NULL DEFAULT '',
  class_name text NOT NULL DEFAULT '',
  amount numeric(14,2) NOT NULL CHECK(amount>0 AND amount<1000000000000),
  issued_on date NOT NULL,
  notes text NOT NULL DEFAULT '' CHECK(length(notes)<=2000),
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.cashbook_student_loan_repayments (
  id uuid PRIMARY KEY,
  loan_id uuid NOT NULL REFERENCES public.cashbook_student_loans(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK(amount>0 AND amount<1000000000000),
  paid_on date NOT NULL,
  notes text NOT NULL DEFAULT '' CHECK(length(notes)<=2000),
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.cashbook_student_loan_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL, action text NOT NULL CHECK(action IN ('ISSUE','REPAY')),
  loan_id uuid NOT NULL REFERENCES public.cashbook_student_loans ON DELETE RESTRICT,
  repayment_id uuid REFERENCES public.cashbook_student_loan_repayments ON DELETE RESTRICT,
  entry jsonb NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX student_loans_reference_idx ON public.cashbook_student_loans(student_reference,issued_on);
CREATE INDEX student_repayments_loan_idx ON public.cashbook_student_loan_repayments(loan_id,paid_on);
ALTER TABLE public.cashbook_student_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashbook_student_loan_repayments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashbook_student_loan_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY student_loans_read ON public.cashbook_student_loans FOR SELECT TO authenticated USING(public.can_access_cashbook());
CREATE POLICY student_repayments_read ON public.cashbook_student_loan_repayments FOR SELECT TO authenticated USING(public.can_access_cashbook());
CREATE POLICY student_loan_audit_read ON public.cashbook_student_loan_audit FOR SELECT TO authenticated USING(public.can_access_cashbook());
REVOKE ALL ON public.cashbook_student_loans,public.cashbook_student_loan_repayments,public.cashbook_student_loan_audit FROM anon,authenticated;
GRANT SELECT ON public.cashbook_student_loans,public.cashbook_student_loan_repayments,public.cashbook_student_loan_audit TO authenticated;

-- Cashbook-only staff see just the identity fields required for this register.
CREATE FUNCTION public.student_loan_directory()
RETURNS TABLE(id uuid,name text,student_code text,class_name text,status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_cashbook() THEN RAISE EXCEPTION 'Cash Book access required' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT s.id,s.name,coalesce(s.student_code,''),s.class_grade,s.status
    FROM public.students s ORDER BY s.id;
END $$;

CREATE FUNCTION public.record_student_loan(request_id uuid,selected_student uuid,loan_amount numeric,loan_date date,loan_notes text DEFAULT '')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE existing public.cashbook_student_loans%ROWTYPE; saved public.cashbook_student_loans%ROWTYPE;
  student public.students%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_cashbook() THEN RAISE EXCEPTION 'Cash Book access required' USING ERRCODE='42501'; END IF;
  IF request_id IS NULL OR selected_student IS NULL OR loan_amount IS NULL OR NOT(loan_amount>0 AND loan_amount<1000000000000)
    OR loan_amount<>round(loan_amount,2) OR loan_date IS NULL OR loan_date>(now() AT TIME ZONE 'Asia/Karachi')::date
    OR length(coalesce(loan_notes,''))>2000 THEN RAISE EXCEPTION 'Enter a positive loan amount with at most two decimal places, an actual issue date and notes up to 2000 characters'; END IF;
  -- Serializes replays before checking the request ID. The loan ID is the retry key.
  PERFORM pg_advisory_xact_lock(hashtextextended('student-loan:'||request_id::text,0));
  SELECT * INTO existing FROM public.cashbook_student_loans WHERE id=request_id;
  IF FOUND THEN
    IF existing.student_reference=selected_student AND existing.amount=loan_amount AND existing.issued_on=loan_date
      AND existing.notes=coalesce(loan_notes,'') AND existing.recorded_by=auth.uid() THEN RETURN existing.id; END IF;
    RAISE EXCEPTION 'This request ID already belongs to a different loan. Reload and review the recorded loan';
  END IF;
  SELECT * INTO STRICT student FROM public.students WHERE id=selected_student FOR KEY SHARE;
  INSERT INTO public.cashbook_student_loans(id,student_id,student_reference,student_name,student_code,class_name,amount,issued_on,notes,recorded_by)
    VALUES(request_id,student.id,student.id,student.name,coalesce(student.student_code,''),student.class_grade,loan_amount,loan_date,coalesce(loan_notes,''),auth.uid()) RETURNING * INTO saved;
  INSERT INTO public.cashbook_student_loan_audit(actor_id,action,loan_id,entry)
    VALUES(auth.uid(),'ISSUE',saved.id,to_jsonb(saved));
  RETURN saved.id;
END $$;

CREATE FUNCTION public.record_student_loan_repayment(request_id uuid,selected_loan uuid,repayment_amount numeric,repayment_date date,repayment_notes text DEFAULT '')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE loan public.cashbook_student_loans%ROWTYPE; existing public.cashbook_student_loan_repayments%ROWTYPE;
  saved public.cashbook_student_loan_repayments%ROWTYPE; repaid numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_access_cashbook() THEN RAISE EXCEPTION 'Cash Book access required' USING ERRCODE='42501'; END IF;
  IF request_id IS NULL OR selected_loan IS NULL OR repayment_amount IS NULL OR NOT(repayment_amount>0 AND repayment_amount<1000000000000)
    OR repayment_amount<>round(repayment_amount,2) OR repayment_date IS NULL OR repayment_date>(now() AT TIME ZONE 'Asia/Karachi')::date
    OR length(coalesce(repayment_notes,''))>2000 THEN RAISE EXCEPTION 'Enter a positive repayment with at most two decimal places, an actual payment date and notes up to 2000 characters'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('student-repayment:'||request_id::text,0));
  SELECT * INTO existing FROM public.cashbook_student_loan_repayments WHERE id=request_id;
  IF FOUND THEN
    IF existing.loan_id=selected_loan AND existing.amount=repayment_amount AND existing.paid_on=repayment_date
      AND existing.notes=coalesce(repayment_notes,'') AND existing.recorded_by=auth.uid() THEN RETURN existing.id; END IF;
    RAISE EXCEPTION 'This request ID already belongs to a different repayment. Reload and review its history';
  END IF;
  SELECT * INTO STRICT loan FROM public.cashbook_student_loans WHERE id=selected_loan FOR UPDATE;
  IF repayment_date<loan.issued_on THEN RAISE EXCEPTION 'Repayment date cannot be before the loan issue date'; END IF;
  SELECT coalesce(sum(amount),0) INTO repaid FROM public.cashbook_student_loan_repayments WHERE loan_id=selected_loan;
  IF repayment_amount>loan.amount-repaid THEN RAISE EXCEPTION 'Repayment exceeds the outstanding balance of %',loan.amount-repaid; END IF;
  INSERT INTO public.cashbook_student_loan_repayments(id,loan_id,amount,paid_on,notes,recorded_by)
    VALUES(request_id,selected_loan,repayment_amount,repayment_date,coalesce(repayment_notes,''),auth.uid()) RETURNING * INTO saved;
  INSERT INTO public.cashbook_student_loan_audit(actor_id,action,loan_id,repayment_id,entry)
    VALUES(auth.uid(),'REPAY',selected_loan,saved.id,to_jsonb(saved));
  RETURN saved.id;
END $$;
REVOKE ALL ON FUNCTION public.student_loan_directory(),public.record_student_loan(uuid,uuid,numeric,date,text),public.record_student_loan_repayment(uuid,uuid,numeric,date,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.student_loan_directory(),public.record_student_loan(uuid,uuid,numeric,date,text),public.record_student_loan_repayment(uuid,uuid,numeric,date,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
