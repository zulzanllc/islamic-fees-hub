-- Run before deploying the updated frontend. Existing activation cutoffs are retained.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.teacher_loans DROP CONSTRAINT teacher_loans_payment_mode_check;
ALTER TABLE public.teacher_loans ADD CONSTRAINT teacher_loans_payment_mode_check
  CHECK (payment_mode IN ('cash','online','bank_transfer'));
INSERT INTO public.cashbook_payment_modes(name) VALUES ('Bank Transfer') ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.sync_salary_cashbook()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  config public.salary_cashbook_integration%ROWTYPE;
  previous public.cashbook_transactions%ROWTYPE;
  posted public.cashbook_transactions%ROWTYPE;
  source_id uuid;
  context_before text;
  mode text;
  description text;
BEGIN
  IF TG_OP = 'DELETE' THEN source_id := OLD.id; ELSE source_id := NEW.id; END IF;
  SELECT * INTO previous FROM public.cashbook_transactions WHERE source_salary_id = source_id FOR UPDATE;

  IF TG_OP = 'INSERT' THEN
    -- This lock serializes activation/disablement with in-flight salary writes.
    SELECT * INTO config FROM public.salary_cashbook_integration WHERE id = 1 FOR SHARE;
    IF NOT config.enabled OR config.activated_at IS NULL
       OR statement_timestamp() < config.activated_at
       OR NEW.date_paid < (config.activated_at AT TIME ZONE 'Asia/Karachi')::date THEN
      RETURN NEW;
    END IF;
  ELSIF previous.id IS NULL THEN
    -- Editing/deleting an unlinked historical or disabled-period salary never posts it.
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  context_before := current_setting('app.salary_cashbook_source', true);
  PERFORM set_config('app.salary_cashbook_source', source_id::text, true);
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.cashbook_transactions WHERE id = previous.id;
    INSERT INTO public.salary_cashbook_audit(salary_id, transaction_id, action, actor_id, previous_entry)
    VALUES (source_id, previous.id, 'DELETE', auth.uid(), to_jsonb(previous));
    PERFORM set_config('app.salary_cashbook_source', coalesce(context_before, ''), true);
    RETURN OLD;
  END IF;

  IF NEW.net_paid IS NULL OR NEW.net_paid < 0 OR NEW.net_paid >= 10000000000000
     OR NEW.net_paid::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'Salary cash-out requires a valid non-negative net payment';
  END IF;
  IF NEW.net_paid = 0 THEN
    IF previous.id IS NOT NULL THEN
      RAISE EXCEPTION 'A linked salary payment cannot be reduced to zero; cancel it through Teacher Salaries';
    END IF;
    PERFORM set_config('app.salary_cashbook_source', coalesce(context_before, ''), true);
    RETURN NEW; -- No actual cash movement, so no Cash Book entry.
  END IF;
  IF (SELECT currency FROM public.cashbook_settings WHERE id = 1) IS DISTINCT FROM 'PKR' THEN
    RAISE EXCEPTION 'Salary integration requires Cash Book currency PKR';
  END IF;
  mode := CASE lower(btrim(NEW.payment_mode)) WHEN 'cash' THEN 'Cash' WHEN 'online' THEN 'Online' WHEN 'bank_transfer' THEN 'Bank Transfer' END;
  IF mode IS NULL THEN RAISE EXCEPTION 'Salary payment mode must be Cash, Online or Bank Transfer'; END IF;
  description := format('Salary %s | Reference: %s | Base: %s | Bonus: %s | Loan/advance deductions: %s | Attendance deduction: %s | Other deduction: %s%s',
    NEW.month, NEW.id, NEW.base_salary, coalesce(NEW.bonus_amount, 0), NEW.loan_deduction,
    coalesce(NEW.attendance_deduction, 0), NEW.other_deduction,
    CASE WHEN coalesce(NEW.notes, '') = '' THEN '' ELSE E'\n' || NEW.notes END);
  INSERT INTO public.cashbook_categories(name) VALUES ('Salary') ON CONFLICT DO NOTHING;
  INSERT INTO public.cashbook_payment_modes(name) VALUES (mode) ON CONFLICT DO NOTHING;
  IF previous.id IS NULL THEN
    INSERT INTO public.cashbook_transactions(type, transaction_date, transaction_time, amount,
      customer_id, customer_name, category, payment_mode, remarks, source_salary_id)
    VALUES ('cash_out', NEW.date_paid, (clock_timestamp() AT TIME ZONE 'Asia/Karachi')::time,
      NEW.net_paid, NULL, 'Salary payment', 'Salary', mode, description, NEW.id)
    RETURNING * INTO posted;
  ELSE
    UPDATE public.cashbook_transactions SET transaction_date = NEW.date_paid, amount = NEW.net_paid,
      payment_mode = mode, remarks = description
    WHERE id = previous.id RETURNING * INTO posted;
  END IF;
  INSERT INTO public.salary_cashbook_audit(salary_id, transaction_id, action, actor_id, previous_entry, next_entry)
  VALUES (NEW.id, posted.id, TG_OP, auth.uid(), CASE WHEN previous.id IS NULL THEN NULL ELSE to_jsonb(previous) END, to_jsonb(posted));
  PERFORM set_config('app.salary_cashbook_source', coalesce(context_before, ''), true);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_teacher_disbursement_cashbook() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE kind text:=TG_ARGV[0]; source jsonb; source_id uuid; paid_date date; mode text; label text;
  config public.teacher_disbursement_cashbook_integration%ROWTYPE;
  previous public.cashbook_transactions%ROWTYPE; posted public.cashbook_transactions%ROWTYPE;
  context_before text; value numeric; description text;
BEGIN
  IF TG_OP='DELETE' THEN source:=to_jsonb(OLD); ELSE source:=to_jsonb(NEW); END IF;
  source_id:=(source->>'id')::uuid;
  IF kind='loan' THEN
    SELECT * INTO previous FROM public.cashbook_transactions WHERE source_loan_id=source_id FOR UPDATE;
    paid_date:=(source->>'date_issued')::date; label:='Teacher Loan';
  ELSE
    SELECT * INTO previous FROM public.cashbook_transactions WHERE source_advance_id=source_id FOR UPDATE;
    paid_date:=(source->>'date_given')::date; label:='Advance Salary';
  END IF;
  IF TG_OP='INSERT' THEN
    SELECT * INTO config FROM public.teacher_disbursement_cashbook_integration WHERE source_kind=kind FOR SHARE;
    IF config.enabled IS DISTINCT FROM true OR config.activated_at IS NULL OR statement_timestamp()<config.activated_at
      OR paid_date<(config.activated_at AT TIME ZONE 'Asia/Karachi')::date THEN RETURN NEW; END IF;
  ELSIF previous.id IS NULL THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW; -- Old/disabled-period records never acquire a Cash Book entry on edit.
  ELSIF TG_OP='UPDATE' AND
    (source->>'amount',source->>'teacher_id',source->>'payment_mode',source->>'notes',paid_date)
    IS NOT DISTINCT FROM
    (to_jsonb(OLD)->>'amount',to_jsonb(OLD)->>'teacher_id',to_jsonb(OLD)->>'payment_mode',to_jsonb(OLD)->>'notes',
      CASE WHEN kind='loan' THEN (to_jsonb(OLD)->>'date_issued')::date ELSE (to_jsonb(OLD)->>'date_given')::date END) THEN
    RETURN NEW; -- Remaining/status/recovery/plan changes are not cash movements.
  END IF;
  context_before:=current_setting('app.teacher_disbursement_cashbook_source',true);
  PERFORM set_config('app.teacher_disbursement_cashbook_source',kind||':'||source_id::text,true);
  IF TG_OP='DELETE' THEN
    DELETE FROM public.cashbook_transactions WHERE id=previous.id;
    INSERT INTO public.teacher_disbursement_cashbook_audit(source_kind,source_id,transaction_id,action,actor_id,previous_entry)
    VALUES(kind,source_id,previous.id,'DELETE',auth.uid(),to_jsonb(previous));
    PERFORM set_config('app.teacher_disbursement_cashbook_source',coalesce(context_before,''),true);
    RETURN OLD;
  END IF;
  value:=(source->>'amount')::numeric;
  IF value IS NULL OR value<=0 OR value>=10000000000000 OR value<>round(value,2)
    OR value::text IN ('NaN','Infinity','-Infinity') OR paid_date IS NULL THEN
    RAISE EXCEPTION 'Cash Book requires a positive disbursement amount with at most two decimal places and a payment date';
  END IF;
  mode:=CASE lower(btrim(source->>'payment_mode')) WHEN 'cash' THEN 'Cash' WHEN 'online' THEN 'Online' WHEN 'bank_transfer' THEN 'Bank Transfer' END;
  IF mode IS NULL THEN RAISE EXCEPTION 'Select Cash, Online or Bank Transfer using the updated loan/advance screen'; END IF;
  IF mode='Online' AND coalesce(btrim(source->>'proof_image_url'),'')='' THEN RAISE EXCEPTION 'Online disbursements require payment proof'; END IF;
  IF (SELECT currency FROM public.cashbook_settings WHERE id=1) IS DISTINCT FROM 'PKR' THEN
    RAISE EXCEPTION 'Teacher disbursement integration requires Cash Book currency PKR';
  END IF;
  description:=format('%s | Reference: %s%s',label,source_id,
    CASE WHEN coalesce(source->>'notes','')='' THEN '' ELSE E'\n'||(source->>'notes') END);
  INSERT INTO public.cashbook_categories(name) VALUES(label) ON CONFLICT DO NOTHING;
  INSERT INTO public.cashbook_payment_modes(name) VALUES(mode) ON CONFLICT DO NOTHING;
  IF previous.id IS NULL THEN
    INSERT INTO public.cashbook_transactions(type,transaction_date,transaction_time,amount,customer_id,customer_name,category,payment_mode,remarks,source_loan_id,source_advance_id)
    VALUES('cash_out',paid_date,(clock_timestamp() AT TIME ZONE 'Asia/Karachi')::time,value,NULL,label,label,mode,description,
      CASE WHEN kind='loan' THEN source_id END,CASE WHEN kind='advance' THEN source_id END) RETURNING * INTO posted;
  ELSE
    UPDATE public.cashbook_transactions SET amount=value,transaction_date=paid_date,payment_mode=mode,remarks=description,
      customer_name=label WHERE id=previous.id RETURNING * INTO posted;
  END IF;
  INSERT INTO public.teacher_disbursement_cashbook_audit(source_kind,source_id,transaction_id,action,actor_id,previous_entry,next_entry)
  VALUES(kind,source_id,posted.id,TG_OP,auth.uid(),CASE WHEN previous.id IS NOT NULL THEN to_jsonb(previous) END,to_jsonb(posted));
  PERFORM set_config('app.teacher_disbursement_cashbook_source',coalesce(context_before,''),true);
  RETURN NEW;
END $$;

COMMIT;
