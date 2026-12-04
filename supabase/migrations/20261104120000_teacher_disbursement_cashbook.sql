BEGIN;
-- Requires the existing salary Cash Book integration. Never backfill or enable here.
ALTER TABLE public.teacher_loans
  ADD COLUMN payment_mode text CHECK (payment_mode IN ('cash','online')),
  ADD COLUMN proof_image_url text NOT NULL DEFAULT '';

CREATE TABLE public.teacher_disbursement_cashbook_integration (
  source_kind text PRIMARY KEY CHECK (source_kind IN ('loan','advance')),
  enabled boolean NOT NULL DEFAULT false,
  activated_at timestamptz,
  CHECK (NOT enabled OR activated_at IS NOT NULL)
);
INSERT INTO public.teacher_disbursement_cashbook_integration(source_kind) VALUES ('loan'),('advance');
ALTER TABLE public.teacher_disbursement_cashbook_integration ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teacher_disbursement_cashbook_integration FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.teacher_disbursement_cashbook_activation() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.source_kind IS DISTINCT FROM OLD.source_kind THEN RAISE EXCEPTION 'Integration source cannot change'; END IF;
  IF NEW.enabled AND NOT OLD.enabled THEN
    IF (SELECT currency FROM public.cashbook_settings WHERE id=1) IS DISTINCT FROM 'PKR' THEN
      RAISE EXCEPTION 'Teacher disbursement integration requires Cash Book currency PKR';
    END IF;
    NEW.activated_at:=clock_timestamp();
  ELSE NEW.activated_at:=OLD.activated_at;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_disbursement_cashbook_activation BEFORE UPDATE ON public.teacher_disbursement_cashbook_integration
FOR EACH ROW EXECUTE FUNCTION public.teacher_disbursement_cashbook_activation();

ALTER TABLE public.cashbook_transactions
  ADD COLUMN source_loan_id uuid REFERENCES public.teacher_loans(id) ON DELETE RESTRICT,
  ADD COLUMN source_advance_id uuid REFERENCES public.teacher_advances(id) ON DELETE RESTRICT,
  ADD CONSTRAINT cashbook_single_teacher_source CHECK (num_nonnulls(source_salary_id,source_loan_id,source_advance_id)<=1);
CREATE UNIQUE INDEX cashbook_source_loan_unique ON public.cashbook_transactions(source_loan_id) WHERE source_loan_id IS NOT NULL;
CREATE UNIQUE INDEX cashbook_source_advance_unique ON public.cashbook_transactions(source_advance_id) WHERE source_advance_id IS NOT NULL;

CREATE TABLE public.teacher_disbursement_cashbook_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_kind text NOT NULL CHECK (source_kind IN ('loan','advance')),
  source_id uuid NOT NULL, transaction_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('INSERT','UPDATE','DELETE')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), actor_id uuid,
  previous_entry jsonb, next_entry jsonb
);
ALTER TABLE public.teacher_disbursement_cashbook_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teacher_disbursement_cashbook_audit FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.guard_teacher_disbursement_cashbook_entry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE source_id uuid; kind text;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.source_loan_id,NEW.source_advance_id) IS DISTINCT FROM (OLD.source_loan_id,OLD.source_advance_id) THEN
    RAISE EXCEPTION 'Teacher disbursement source links cannot change';
  END IF;
  IF TG_OP='INSERT' THEN source_id:=coalesce(NEW.source_loan_id,NEW.source_advance_id);
    kind:=CASE WHEN NEW.source_loan_id IS NOT NULL THEN 'loan' ELSE 'advance' END;
  ELSE source_id:=coalesce(OLD.source_loan_id,OLD.source_advance_id);
    kind:=CASE WHEN OLD.source_loan_id IS NOT NULL THEN 'loan' ELSE 'advance' END;
  END IF;
  IF source_id IS NOT NULL THEN
    IF pg_trigger_depth()<2 OR current_setting('app.teacher_disbursement_cashbook_source',true) IS DISTINCT FROM kind||':'||source_id::text THEN
      RAISE EXCEPTION 'Linked Cash Book entries must be changed through Teacher Loans or Advance Salary';
    END IF;
    IF TG_OP<>'DELETE' THEN
      IF kind='loan' THEN
        SELECT left(t.name,200) INTO NEW.customer_name FROM public.teacher_loans l JOIN public.teachers t ON t.id=l.teacher_id WHERE l.id=source_id;
      ELSE
        SELECT left(t.name,200) INTO NEW.customer_name FROM public.teacher_advances a JOIN public.teachers t ON t.id=a.teacher_id WHERE a.id=source_id;
      END IF;
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
-- After optional-customer validation, before the existing salary guard.
CREATE TRIGGER zy_cashbook_teacher_disbursement_guard BEFORE INSERT OR UPDATE OR DELETE ON public.cashbook_transactions
FOR EACH ROW EXECUTE FUNCTION public.guard_teacher_disbursement_cashbook_entry();

CREATE FUNCTION public.sync_teacher_disbursement_cashbook() RETURNS trigger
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
  mode:=CASE lower(btrim(source->>'payment_mode')) WHEN 'cash' THEN 'Cash' WHEN 'online' THEN 'Online' END;
  IF mode IS NULL THEN RAISE EXCEPTION 'Select Cash or Online using the updated loan/advance screen'; END IF;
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
CREATE TRIGGER loan_cashbook_post AFTER INSERT OR UPDATE ON public.teacher_loans
FOR EACH ROW EXECUTE FUNCTION public.sync_teacher_disbursement_cashbook('loan');
CREATE TRIGGER loan_cashbook_cancel BEFORE DELETE ON public.teacher_loans
FOR EACH ROW EXECUTE FUNCTION public.sync_teacher_disbursement_cashbook('loan');
CREATE TRIGGER advance_cashbook_post AFTER INSERT OR UPDATE ON public.teacher_advances
FOR EACH ROW EXECUTE FUNCTION public.sync_teacher_disbursement_cashbook('advance');
CREATE TRIGGER advance_cashbook_cancel BEFORE DELETE ON public.teacher_advances
FOR EACH ROW EXECUTE FUNCTION public.sync_teacher_disbursement_cashbook('advance');

CREATE FUNCTION public.guard_teacher_disbursement_cashbook_currency() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.currency<>'PKR' AND (EXISTS(SELECT 1 FROM public.teacher_disbursement_cashbook_integration WHERE enabled)
    OR EXISTS(SELECT 1 FROM public.cashbook_transactions WHERE source_loan_id IS NOT NULL OR source_advance_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'Cash Book currency must remain PKR while teacher disbursement integration or linked entries exist';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER teacher_disbursement_cashbook_currency BEFORE UPDATE OF currency ON public.cashbook_settings
FOR EACH ROW EXECUTE FUNCTION public.guard_teacher_disbursement_cashbook_currency();
REVOKE ALL ON FUNCTION public.teacher_disbursement_cashbook_activation(),public.guard_teacher_disbursement_cashbook_entry(),
  public.sync_teacher_disbursement_cashbook(),public.guard_teacher_disbursement_cashbook_currency() FROM PUBLIC,anon,authenticated;
COMMIT;
