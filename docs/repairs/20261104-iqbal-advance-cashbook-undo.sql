-- Restore the missing-link state only if reversing THIS reviewed repair.
-- Preserves the advance/payment/recovery details and audit snapshots.
-- Not a refund. Does not disable future posting. Run the WHOLE script.
BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.teacher_advances,public.cashbook_transactions IN SHARE ROW EXCLUSIVE MODE;
DO $$
DECLARE c public.cashbook_transactions%ROWTYPE;
BEGIN
  SELECT * INTO c FROM public.cashbook_transactions WHERE source_advance_id='237f7da5-5c4e-4281-8115-305852c013f2';
  IF c.id IS NULL THEN RETURN; END IF;
  IF c.amount IS DISTINCT FROM 5000 OR c.type IS DISTINCT FROM 'cash_out'
    OR c.transaction_date IS DISTINCT FROM DATE '2026-11-04' OR c.payment_mode IS DISTINCT FROM 'Cash'
    OR position('Reviewed missing-posting repair' IN c.remarks)=0 THEN
    RAISE EXCEPTION 'Linked entry is not the unchanged reviewed repair. No undo applied.';
  END IF;
END $$;
CREATE FUNCTION public.undo_iqbal_advance_237f7da5() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE previous public.cashbook_transactions%ROWTYPE; context_before text;
BEGIN
  IF NEW.id<>'237f7da5-5c4e-4281-8115-305852c013f2'::uuid THEN RETURN NEW; END IF;
  SELECT * INTO previous FROM public.cashbook_transactions WHERE source_advance_id=NEW.id;
  IF previous.id IS NULL THEN RETURN NEW; END IF;
  context_before:=current_setting('app.teacher_disbursement_cashbook_source',true);
  PERFORM set_config('app.teacher_disbursement_cashbook_source','advance:'||NEW.id::text,true);
  DELETE FROM public.cashbook_transactions WHERE id=previous.id;
  INSERT INTO public.teacher_disbursement_cashbook_audit(source_kind,source_id,transaction_id,action,actor_id,previous_entry)
  VALUES('advance',NEW.id,previous.id,'DELETE',auth.uid(),to_jsonb(previous));
  PERFORM set_config('app.teacher_disbursement_cashbook_source',coalesce(context_before,''),true);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.undo_iqbal_advance_237f7da5() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER zz_undo_iqbal_advance_237f7da5 AFTER UPDATE ON public.teacher_advances
FOR EACH ROW WHEN (NEW.id='237f7da5-5c4e-4281-8115-305852c013f2'::uuid)
EXECUTE FUNCTION public.undo_iqbal_advance_237f7da5();
UPDATE public.teacher_advances a SET notes=a.notes
WHERE a.id='237f7da5-5c4e-4281-8115-305852c013f2'
  AND EXISTS(SELECT 1 FROM public.cashbook_transactions c WHERE c.source_advance_id=a.id);
DROP TRIGGER zz_undo_iqbal_advance_237f7da5 ON public.teacher_advances;
DROP FUNCTION public.undo_iqbal_advance_237f7da5();
COMMIT;
