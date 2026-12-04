-- ONE-RECORD REPAIR: ADV-237F7DA5, Iqbal, Cash 5,000 given 2026-11-04.
-- Run the WHOLE script in Supabase SQL Editor. Export the existing advance first.
-- Existing posting/recovery triggers remain enabled. No other advance is enrolled.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.teacher_advances,public.cashbook_transactions IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE a public.teacher_advances%ROWTYPE; cfg public.teacher_disbursement_cashbook_integration%ROWTYPE;
  linked public.cashbook_transactions%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.teacher_advances WHERE id='237f7da5-5c4e-4281-8115-305852c013f2' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The reviewed advance was not found. No repair applied.'; END IF;
  IF a.teacher_id IS DISTINCT FROM '865c7d6e-577b-4d11-8027-8e68c73d844b'::uuid
    OR a.amount IS DISTINCT FROM 5000 OR a.date_given IS DISTINCT FROM DATE '2026-11-04'
    OR a.month IS DISTINCT FROM '2026-11' OR lower(btrim(a.payment_mode)) IS DISTINCT FROM 'cash' THEN
    RAISE EXCEPTION 'Advance details differ from the reviewed receipt. No repair applied.';
  END IF;
  SELECT * INTO cfg FROM public.teacher_disbursement_cashbook_integration WHERE source_kind='advance' FOR SHARE;
  IF cfg.enabled IS DISTINCT FROM true OR cfg.activated_at IS NULL
    OR a.created_at<cfg.activated_at OR a.date_given<(cfg.activated_at AT TIME ZONE 'Asia/Karachi')::date THEN
    RAISE EXCEPTION 'This advance is not eligible under the current activation. Review settings; no repair applied.';
  END IF;
  SELECT * INTO linked FROM public.cashbook_transactions WHERE source_advance_id=a.id;
  IF linked.id IS NOT NULL THEN
    IF linked.amount IS DISTINCT FROM 5000 OR linked.type IS DISTINCT FROM 'cash_out'
      OR linked.transaction_date IS DISTINCT FROM DATE '2026-11-04'
      OR linked.payment_mode IS DISTINCT FROM 'Cash' THEN
      RAISE EXCEPTION 'An existing linked entry differs from the receipt. Review it instead of repairing.';
    END IF;
    RETURN; -- Already linked: no duplicate, and no further source update below.
  END IF;
  IF EXISTS(SELECT 1 FROM public.teacher_disbursement_cashbook_audit
    WHERE source_kind='advance' AND source_id=a.id) THEN
    RAISE EXCEPTION 'This advance has prior Cash Book audit history. Reconcile it before repair.';
  END IF;
  IF EXISTS(SELECT 1 FROM public.cashbook_transactions WHERE type='cash_out'
    AND transaction_date=a.date_given AND amount=a.amount AND lower(btrim(payment_mode))='cash'
    AND source_salary_id IS NULL AND source_loan_id IS NULL AND source_advance_id IS NULL) THEN
    RAISE EXCEPTION 'Possible existing manual Cash Out: Cash 5,000 on 2026-11-04. Review that entry before repair; no duplicate was added.';
  END IF;
END $$;

CREATE FUNCTION public.repair_iqbal_advance_237f7da5() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE posted public.cashbook_transactions%ROWTYPE; context_before text;
BEGIN
  IF NEW.id<>'237f7da5-5c4e-4281-8115-305852c013f2'::uuid THEN RETURN NEW; END IF;
  IF EXISTS(SELECT 1 FROM public.cashbook_transactions WHERE source_advance_id=NEW.id) THEN RETURN NEW; END IF;
  context_before:=current_setting('app.teacher_disbursement_cashbook_source',true);
  PERFORM set_config('app.teacher_disbursement_cashbook_source','advance:'||NEW.id::text,true);
  INSERT INTO public.cashbook_categories(name) VALUES('Advance Salary') ON CONFLICT DO NOTHING;
  INSERT INTO public.cashbook_payment_modes(name) VALUES('Cash') ON CONFLICT DO NOTHING;
  INSERT INTO public.cashbook_transactions(type,transaction_date,transaction_time,amount,
    customer_id,customer_name,category,payment_mode,remarks,source_advance_id)
  VALUES('cash_out',NEW.date_given,(NEW.created_at AT TIME ZONE 'Asia/Karachi')::time,NEW.amount,
    NULL,'Advance Salary','Advance Salary','Cash',
    format('Advance Salary | Reference: %s | Reviewed missing-posting repair%s',NEW.id,
      CASE WHEN coalesce(NEW.notes,'')='' THEN '' ELSE E'\n'||NEW.notes END),NEW.id)
  RETURNING * INTO posted;
  IF posted.id IS NULL THEN RAISE EXCEPTION 'Cash Book did not return a saved entry; repair rolled back'; END IF;
  INSERT INTO public.teacher_disbursement_cashbook_audit(source_kind,source_id,transaction_id,action,actor_id,next_entry)
  VALUES('advance',NEW.id,posted.id,'INSERT',auth.uid(),to_jsonb(posted));
  PERFORM set_config('app.teacher_disbursement_cashbook_source',coalesce(context_before,''),true);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.repair_iqbal_advance_237f7da5() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER zz_repair_iqbal_advance_237f7da5 AFTER UPDATE ON public.teacher_advances
FOR EACH ROW WHEN (NEW.id='237f7da5-5c4e-4281-8115-305852c013f2'::uuid)
EXECUTE FUNCTION public.repair_iqbal_advance_237f7da5();

-- Touch only the reviewed missing row; no financial/recovery fields change.
UPDATE public.teacher_advances a SET notes=a.notes
WHERE a.id='237f7da5-5c4e-4281-8115-305852c013f2'
  AND NOT EXISTS(SELECT 1 FROM public.cashbook_transactions c WHERE c.source_advance_id=a.id);

DROP TRIGGER zz_repair_iqbal_advance_237f7da5 ON public.teacher_advances;
DROP FUNCTION public.repair_iqbal_advance_237f7da5();
COMMIT;

SELECT a.id AS advance_id,a.amount,a.date_given,a.deduction_month,a.recovered_amount,
       c.id AS cashbook_id,c.type,c.category,c.payment_mode,c.amount AS cashbook_amount,c.transaction_date
FROM public.teacher_advances a
JOIN public.cashbook_transactions c ON c.source_advance_id=a.id
WHERE a.id='237f7da5-5c4e-4281-8115-305852c013f2';
