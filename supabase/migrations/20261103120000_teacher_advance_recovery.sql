BEGIN;
-- Additive, disabled until an administrator enables new tracked advances.
ALTER TABLE public.teacher_salary_settings ADD COLUMN advance_recovery_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.teacher_advances
  ADD COLUMN deduction_month text CHECK (deduction_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  ADD COLUMN recovered_amount numeric(15,2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT teacher_advance_recovered_bounds CHECK (recovered_amount >= 0 AND recovered_amount <= GREATEST(amount, 0));
ALTER TABLE public.teacher_salaries
  ADD COLUMN advance_deduction_snapshot numeric(15,2),
  ADD COLUMN advance_recovery_amount numeric(15,2),
  ADD CONSTRAINT teacher_salary_advance_bounds CHECK (
    (advance_deduction_snapshot IS NULL AND advance_recovery_amount IS NULL) OR
    (advance_deduction_snapshot IS NOT NULL AND advance_recovery_amount IS NOT NULL
     AND advance_deduction_snapshot >= 0 AND advance_recovery_amount >= 0
     AND advance_recovery_amount <= advance_deduction_snapshot AND advance_deduction_snapshot <= loan_deduction));

CREATE TABLE public.teacher_advance_recoveries (
  salary_id uuid NOT NULL REFERENCES public.teacher_salaries(id) ON DELETE CASCADE,
  advance_id uuid NOT NULL REFERENCES public.teacher_advances(id) ON DELETE RESTRICT,
  amount numeric(15,2) NOT NULL CHECK (amount > 0 AND amount < 10000000000000),
  PRIMARY KEY(salary_id, advance_id)
);
CREATE INDEX teacher_advance_recoveries_advance_idx ON public.teacher_advance_recoveries(advance_id);
ALTER TABLE public.teacher_advance_recoveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teacher_advance_recoveries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.teacher_advance_recoveries TO authenticated;
CREATE POLICY teacher_advance_recoveries_read ON public.teacher_advance_recoveries FOR SELECT TO authenticated
USING (public.has_permission(auth.uid(), 'view_teachers'));

CREATE TABLE public.teacher_advance_recovery_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  salary_id uuid NOT NULL, advance_id uuid NOT NULL,
  action text NOT NULL, previous_amount numeric(15,2), next_amount numeric(15,2),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), actor_id uuid
);
ALTER TABLE public.teacher_advance_recovery_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teacher_advance_recovery_audit FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.teacher_salary_month_settled(p_teacher uuid, p_month text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT count(*) > 0 AND coalesce(sum(net_paid + loan_deduction + coalesce(attendance_deduction,0)
    + other_deduction - coalesce(bonus_amount,0)),0) >= coalesce(max(base_salary),0)
  FROM public.teacher_salaries WHERE teacher_id=p_teacher AND month=p_month;
$$;

CREATE FUNCTION public.guard_teacher_advance_recovery()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE tracked boolean;
BEGIN
  -- Let the primary key reject a replay so the client can confirm the saved row.
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.teacher_advances WHERE id=NEW.id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.deduction_month IS NOT NULL THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('advance:' || OLD.teacher_id::text,0));
      IF OLD.recovered_amount > 0 THEN RAISE EXCEPTION 'Recovered advances cannot be deleted; correct the linked salary first'; END IF;
    END IF;
    RETURN OLD;
  END IF;
  tracked := NEW.deduction_month IS NOT NULL;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.recovered_amount IS DISTINCT FROM OLD.recovered_amount AND
       (pg_trigger_depth() < 2 OR current_setting('app.advance_recovery_internal',true) IS DISTINCT FROM 'on') THEN
      RAISE EXCEPTION 'Advance recovery amounts are maintained by salary payments';
    END IF;
    IF OLD.recovered_amount > 0 AND (NEW.teacher_id,NEW.amount,NEW.date_given,NEW.month,NEW.deduction_month)
       IS DISTINCT FROM (OLD.teacher_id,OLD.amount,OLD.date_given,OLD.month,OLD.deduction_month) THEN
      RAISE EXCEPTION 'Recovered advance details are locked; correct the linked salary first';
    END IF;
    IF OLD.deduction_month IS NOT NULL AND NEW.deduction_month IS NULL THEN
      RAISE EXCEPTION 'Tracked advances cannot be converted into legacy advances';
    END IF;
    IF OLD.deduction_month IS NULL AND tracked AND auth.uid() IS NOT NULL THEN
      RAISE EXCEPTION 'Historical advances require administrator SQL review before recovery scheduling';
    END IF;
    -- Internal recovery refresh must not reject a now-settled deduction month.
    IF (NEW.teacher_id,NEW.amount,NEW.date_given,NEW.month,NEW.deduction_month)
       IS NOT DISTINCT FROM (OLD.teacher_id,OLD.amount,OLD.date_given,OLD.month,OLD.deduction_month) THEN RETURN NEW; END IF;
  ELSE
    IF NEW.recovered_amount <> 0 THEN RAISE EXCEPTION 'New advances must start with zero recovered amount'; END IF;
    IF coalesce((SELECT advance_recovery_enabled FROM public.teacher_salary_settings WHERE id=1),false) AND NOT tracked THEN
      RAISE EXCEPTION 'Choose a deduction month using the updated Advance Salary screen';
    END IF;
  END IF;
  IF tracked THEN
    IF NOT coalesce((SELECT advance_recovery_enabled FROM public.teacher_salary_settings WHERE id=1),false) THEN
      RAISE EXCEPTION 'New advance recovery scheduling is disabled';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('advance:' || NEW.teacher_id::text,0));
    IF NEW.amount <= 0 OR NEW.amount >= 10000000000000 OR NEW.amount <> round(NEW.amount,2) THEN
      RAISE EXCEPTION 'Enter a positive advance amount with at most two decimal places';
    END IF;
    IF NEW.deduction_month < to_char(NEW.date_given,'YYYY-MM') THEN
      RAISE EXCEPTION 'Deduction month cannot be earlier than the advance payment month';
    END IF;
    IF NEW.month IS DISTINCT FROM to_char(NEW.date_given,'YYYY-MM') THEN
      RAISE EXCEPTION 'A tracked advance payment month must match its actual payment date';
    END IF;
    IF public.teacher_salary_month_settled(NEW.teacher_id,NEW.deduction_month) THEN
      RAISE EXCEPTION 'That salary month is already settled; select the next unpaid month';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_teacher_advance_recovery BEFORE INSERT OR UPDATE OR DELETE ON public.teacher_advances
FOR EACH ROW EXECUTE FUNCTION public.guard_teacher_advance_recovery();

CREATE FUNCTION public.guard_salary_advance_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE previous_settled numeric; available numeric; outstanding numeric; expected_recovery numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('advance:' || NEW.teacher_id::text,0));
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.teacher_salaries WHERE id=NEW.id) THEN RETURN NEW; END IF;
    IF NEW.advance_recovery_amount IS NULL AND EXISTS (SELECT 1 FROM public.teacher_advances
      WHERE teacher_id=NEW.teacher_id AND deduction_month <= NEW.month
        AND date_given <= NEW.date_paid AND amount > recovered_amount) THEN
      RAISE EXCEPTION 'Refresh the salary screen to include outstanding advance recoveries';
    END IF;
    IF NEW.advance_deduction_snapshot IS NULL THEN
      SELECT least(NEW.loan_deduction,coalesce(sum(amount),0)) INTO NEW.advance_deduction_snapshot
      FROM public.teacher_advances WHERE teacher_id=NEW.teacher_id AND month=NEW.month AND deduction_month IS NULL;
      NEW.advance_recovery_amount := 0;
    END IF;
  ELSE
    IF OLD.advance_recovery_amount IS NULL THEN
      IF NEW.advance_recovery_amount IS NOT NULL THEN RAISE EXCEPTION 'Historical salaries cannot be enrolled into advance recovery automatically'; END IF;
      RETURN NEW;
    END IF;
    IF (NEW.teacher_id,NEW.month) IS DISTINCT FROM (OLD.teacher_id,OLD.month) THEN
      RAISE EXCEPTION 'Salary teacher and month cannot change after its deduction breakdown is saved';
    END IF;
    IF NEW.advance_recovery_amount IS NULL OR NEW.advance_deduction_snapshot IS NULL OR
       NEW.advance_deduction_snapshot - OLD.advance_deduction_snapshot IS DISTINCT FROM NEW.advance_recovery_amount - OLD.advance_recovery_amount THEN
      RAISE EXCEPTION 'Saved advance deductions must be corrected together with their recovery amount';
    END IF;
  END IF;
  IF TG_OP='INSERT' OR NEW.advance_recovery_amount > 0 THEN
    SELECT coalesce(sum(net_paid+loan_deduction+coalesce(attendance_deduction,0)+other_deduction-coalesce(bonus_amount,0)),0)
    INTO previous_settled FROM public.teacher_salaries WHERE teacher_id=NEW.teacher_id AND month=NEW.month AND id<>NEW.id;
    available := NEW.base_salary+coalesce(NEW.bonus_amount,0)-previous_settled;
    IF TG_OP='INSERT' THEN
      SELECT coalesce(sum(amount-recovered_amount),0) INTO outstanding FROM public.teacher_advances
      WHERE teacher_id=NEW.teacher_id AND deduction_month<=NEW.month AND date_given<=NEW.date_paid;
      expected_recovery:=least(outstanding,round(greatest(0,available-(NEW.loan_deduction-NEW.advance_recovery_amount)-coalesce(NEW.attendance_deduction,0)-NEW.other_deduction),2));
      IF NEW.advance_recovery_amount IS DISTINCT FROM expected_recovery THEN
        RAISE EXCEPTION 'Outstanding advance recovery changed; refresh the salary screen before payment';
      END IF;
    END IF;
    IF NEW.advance_recovery_amount > 0 AND (NEW.net_paid < 0 OR round(NEW.net_paid+NEW.loan_deduction+coalesce(NEW.attendance_deduction,0)+NEW.other_deduction,2) > round(available,2)) THEN
      RAISE EXCEPTION 'Salary and deductions exceed the remaining salary; refresh and review advance recovery';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER a_salary_advance_snapshot BEFORE INSERT OR UPDATE ON public.teacher_salaries
FOR EACH ROW EXECUTE FUNCTION public.guard_salary_advance_snapshot();

CREATE FUNCTION public.lock_salary_advance_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('advance:' || OLD.teacher_id::text,0));
  RETURN OLD;
END;
$$;
CREATE TRIGGER a_salary_advance_delete BEFORE DELETE ON public.teacher_salaries
FOR EACH ROW EXECUTE FUNCTION public.lock_salary_advance_deletion();

CREATE FUNCTION public.refresh_teacher_advance_recovered()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE advance_key uuid; salary_key uuid; context_before text;
BEGIN
  IF TG_OP='DELETE' THEN advance_key:=OLD.advance_id; salary_key:=OLD.salary_id;
  ELSE advance_key:=NEW.advance_id; salary_key:=NEW.salary_id; END IF;
  context_before:=current_setting('app.advance_recovery_internal',true);
  PERFORM set_config('app.advance_recovery_internal','on',true);
  UPDATE public.teacher_advances SET recovered_amount=(SELECT coalesce(sum(amount),0)
    FROM public.teacher_advance_recoveries WHERE advance_id=advance_key) WHERE id=advance_key;
  INSERT INTO public.teacher_advance_recovery_audit(salary_id,advance_id,action,previous_amount,next_amount,actor_id)
  VALUES(salary_key,advance_key,TG_OP,CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.amount END,
    CASE WHEN TG_OP='DELETE' THEN NULL ELSE NEW.amount END,auth.uid());
  PERFORM set_config('app.advance_recovery_internal',coalesce(context_before,''),true);
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER refresh_teacher_advance_recovered AFTER INSERT OR UPDATE OR DELETE ON public.teacher_advance_recoveries
FOR EACH ROW EXECUTE FUNCTION public.refresh_teacher_advance_recovered();

CREATE FUNCTION public.apply_salary_advance_recovery()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE remaining numeric; allocated numeric; candidate record;
BEGIN
  IF NEW.advance_recovery_amount IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND NEW.advance_recovery_amount IS NOT DISTINCT FROM OLD.advance_recovery_amount
    AND NEW.date_paid IS NOT DISTINCT FROM OLD.date_paid THEN RETURN NEW; END IF;
  DELETE FROM public.teacher_advance_recoveries WHERE salary_id=NEW.id;
  remaining:=NEW.advance_recovery_amount;
  IF remaining=0 THEN RETURN NEW; END IF;
  FOR candidate IN SELECT * FROM public.teacher_advances WHERE teacher_id=NEW.teacher_id
    AND deduction_month <= NEW.month AND date_given <= NEW.date_paid AND amount > recovered_amount
    ORDER BY deduction_month,date_given,created_at,id FOR UPDATE LOOP
    EXIT WHEN remaining<=0;
    allocated:=least(remaining,candidate.amount-candidate.recovered_amount);
    INSERT INTO public.teacher_advance_recoveries(salary_id,advance_id,amount) VALUES(NEW.id,candidate.id,allocated);
    remaining:=remaining-allocated;
  END LOOP;
  IF remaining>0 THEN RAISE EXCEPTION 'Advance recovery changed or exceeds outstanding advances; refresh and retry'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER teacher_salary_advance_recovery AFTER INSERT OR UPDATE ON public.teacher_salaries
FOR EACH ROW EXECUTE FUNCTION public.apply_salary_advance_recovery();

REVOKE ALL ON FUNCTION public.teacher_salary_month_settled(uuid,text),public.guard_teacher_advance_recovery(),
  public.guard_salary_advance_snapshot(),public.refresh_teacher_advance_recovered(),public.apply_salary_advance_recovery()
  ,public.lock_salary_advance_deletion()
FROM PUBLIC,anon,authenticated;
COMMIT;
