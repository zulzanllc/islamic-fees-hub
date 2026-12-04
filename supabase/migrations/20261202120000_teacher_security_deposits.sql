BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.teacher_security_settings (
  id integer PRIMARY KEY CHECK(id=1), enabled boolean NOT NULL DEFAULT false,
  monthly_amount numeric(14,2) NOT NULL DEFAULT 1000 CHECK(monthly_amount>=0 AND monthly_amount<1000000000000),
  start_month text NOT NULL DEFAULT to_char(now() AT TIME ZONE 'Asia/Karachi','YYYY-MM') CHECK(start_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
INSERT INTO public.teacher_security_settings(id) VALUES(1);
CREATE TABLE public.teacher_security_overrides (
  teacher_id uuid PRIMARY KEY REFERENCES public.teachers(id) ON DELETE RESTRICT,
  monthly_amount numeric(14,2) NOT NULL CHECK(monthly_amount>=0 AND monthly_amount<1000000000000)
);
CREATE TABLE public.teacher_security_months (
  teacher_id uuid NOT NULL REFERENCES public.teachers(id) ON DELETE RESTRICT,
  month text NOT NULL, monthly_amount numeric(14,2) NOT NULL CHECK(monthly_amount>=0),
  PRIMARY KEY(teacher_id,month)
);
ALTER TABLE public.teacher_salaries
  ADD COLUMN security_deposit_deduction numeric(14,2) NOT NULL DEFAULT 0 CHECK(security_deposit_deduction>=0),
  ADD COLUMN security_deposit_rate numeric(14,2) CHECK(security_deposit_rate>=0);
CREATE TABLE public.teacher_security_collections (
  salary_id uuid PRIMARY KEY REFERENCES public.teacher_salaries(id) ON DELETE CASCADE,
  teacher_id uuid NOT NULL REFERENCES public.teachers(id) ON DELETE RESTRICT,
  month text NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0),
  date_paid date NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX teacher_security_collections_teacher_idx ON public.teacher_security_collections(teacher_id);
CREATE TABLE public.teacher_security_refunds (
  id uuid PRIMARY KEY, teacher_id uuid NOT NULL REFERENCES public.teachers(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK(amount>0), paid_on date NOT NULL,
  payment_mode text NOT NULL CHECK(payment_mode IN ('cash','online','bank_transfer')),
  notes text NOT NULL CHECK(length(btrim(notes)) BETWEEN 1 AND 2000),
  actor_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.teacher_security_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, teacher_id uuid, salary_id uuid,
  action text NOT NULL, previous_entry jsonb, next_entry jsonb,
  actor_id uuid, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
DO $$ DECLARE tab text; BEGIN
  FOREACH tab IN ARRAY ARRAY['teacher_security_settings','teacher_security_overrides','teacher_security_months','teacher_security_collections','teacher_security_refunds','teacher_security_audit'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',tab);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated',tab);
    EXECUTE format('CREATE POLICY security_read ON public.%I FOR SELECT TO authenticated USING (public.has_permission(auth.uid(), ''view_teachers''))',tab);
  END LOOP;
END $$;

CREATE FUNCTION public.teacher_security_schedule() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(),'view_teachers') THEN RAISE EXCEPTION 'Teacher access required'; END IF;
  RETURN (SELECT to_jsonb(s) || jsonb_build_object(
    'overrides',coalesce((SELECT jsonb_agg(to_jsonb(o)) FROM public.teacher_security_overrides o),'[]'::jsonb),
    'months',coalesce((SELECT jsonb_agg(to_jsonb(m)) FROM public.teacher_security_months m),'[]'::jsonb)) FROM public.teacher_security_settings s WHERE id=1);
END $$;

CREATE FUNCTION public.configure_teacher_security(p_enabled boolean,p_amount numeric,p_start_month text,p_teacher uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE before_entry jsonb; BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(),'edit_salaries') THEN RAISE EXCEPTION 'Salary management permission required'; END IF;
  IF p_amount IS NULL OR p_amount<0 OR p_amount>=1000000000000 OR p_amount<>round(p_amount,2) OR p_amount::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'Enter a valid security amount with at most two decimal places'; END IF;
  IF p_teacher IS NULL THEN
    IF p_enabled IS NULL OR p_start_month IS NULL OR p_start_month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR (p_start_month<to_char(now() AT TIME ZONE 'Asia/Karachi','YYYY-MM') AND p_start_month IS DISTINCT FROM (SELECT start_month FROM public.teacher_security_settings WHERE id=1)) THEN RAISE EXCEPTION 'Start month must be current or future'; END IF;
    SELECT to_jsonb(s) INTO before_entry FROM public.teacher_security_settings s WHERE id=1 FOR UPDATE;
    UPDATE public.teacher_security_settings SET enabled=p_enabled,monthly_amount=p_amount,start_month=p_start_month WHERE id=1;
  ELSE
    PERFORM 1 FROM public.teacher_security_settings WHERE id=1 FOR UPDATE;
    SELECT to_jsonb(o) INTO before_entry FROM public.teacher_security_overrides o WHERE teacher_id=p_teacher;
    INSERT INTO public.teacher_security_overrides VALUES(p_teacher,p_amount) ON CONFLICT(teacher_id) DO UPDATE SET monthly_amount=excluded.monthly_amount;
  END IF;
  INSERT INTO public.teacher_security_audit(teacher_id,action,previous_entry,next_entry,actor_id)
  VALUES(p_teacher,'CONFIGURE',before_entry,jsonb_build_object('enabled',p_enabled,'amount',p_amount,'start_month',p_start_month),auth.uid());
END $$;

-- Locks match advance recovery locks so deductions/refunds/corrections serialize per teacher.
CREATE FUNCTION public.guard_teacher_security_salary() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE cfg public.teacher_security_settings%ROWTYPE; rate numeric; collected numeric; settled numeric; capacity numeric; expected numeric;
BEGIN
  IF TG_OP='INSERT' AND EXISTS(SELECT 1 FROM public.teacher_salaries WHERE id=NEW.id) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('advance:'||NEW.teacher_id::text,0));
  IF TG_OP='UPDATE' THEN
    IF NEW.security_deposit_rate IS DISTINCT FROM OLD.security_deposit_rate OR (NEW.teacher_id,NEW.month) IS DISTINCT FROM (OLD.teacher_id,OLD.month) THEN
      IF OLD.security_deposit_rate IS NOT NULL OR NEW.security_deposit_deduction<>0 THEN RAISE EXCEPTION 'Saved security teacher, month and rate cannot change'; END IF;
    END IF;
    IF OLD.security_deposit_rate IS NULL THEN
      IF NEW.security_deposit_deduction<>0 OR NEW.security_deposit_rate IS NOT NULL THEN RAISE EXCEPTION 'Historical salaries cannot acquire security deductions'; END IF;
      RETURN NEW;
    END IF;
    IF NEW.security_deposit_deduction>OLD.security_deposit_deduction THEN RAISE EXCEPTION 'Security corrections cannot increase a saved deduction; record the remaining salary separately'; END IF;
    SELECT coalesce(sum(net_paid+loan_deduction+coalesce(attendance_deduction,0)+other_deduction+security_deposit_deduction-coalesce(bonus_amount,0)),0)
      INTO settled FROM public.teacher_salaries WHERE teacher_id=NEW.teacher_id AND month=NEW.month AND id<>NEW.id;
    capacity:=greatest(0,NEW.base_salary+coalesce(NEW.bonus_amount,0)-settled-NEW.loan_deduction-coalesce(NEW.attendance_deduction,0)-NEW.other_deduction);
    IF NEW.security_deposit_deduction>capacity OR NEW.net_paid<0 OR NEW.net_paid+NEW.security_deposit_deduction>capacity THEN RAISE EXCEPTION 'Salary and security exceed remaining salary capacity'; END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO cfg FROM public.teacher_security_settings WHERE id=1 FOR SHARE;
  SELECT monthly_amount INTO rate FROM public.teacher_security_months WHERE teacher_id=NEW.teacher_id AND month=NEW.month;
  IF rate IS NULL THEN
    IF cfg.enabled AND NEW.month>=cfg.start_month AND NOT EXISTS(SELECT 1 FROM public.teacher_salaries WHERE teacher_id=NEW.teacher_id AND month=NEW.month) THEN
      SELECT monthly_amount INTO rate FROM public.teacher_security_overrides WHERE teacher_id=NEW.teacher_id;
      rate:=coalesce(rate,cfg.monthly_amount);
      INSERT INTO public.teacher_security_months VALUES(NEW.teacher_id,NEW.month,rate);
    ELSE
      IF NEW.security_deposit_deduction<>0 OR NEW.security_deposit_rate IS NOT NULL THEN RAISE EXCEPTION 'Security collection is not enabled for this salary month'; END IF;
      RETURN NEW;
    END IF;
  END IF;
  SELECT coalesce(sum(security_deposit_deduction),0),coalesce(sum(net_paid+loan_deduction+coalesce(attendance_deduction,0)+other_deduction+security_deposit_deduction-coalesce(bonus_amount,0)),0)
    INTO collected,settled FROM public.teacher_salaries WHERE teacher_id=NEW.teacher_id AND month=NEW.month;
  capacity:=greatest(0,NEW.base_salary+coalesce(NEW.bonus_amount,0)-settled-NEW.loan_deduction-coalesce(NEW.attendance_deduction,0)-NEW.other_deduction);
  expected:=CASE WHEN cfg.enabled THEN least(greatest(0,rate-collected),capacity) ELSE 0 END;
  IF NEW.security_deposit_rate IS DISTINCT FROM rate OR NEW.security_deposit_deduction IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Security deposit changed; refresh salary details before payment'; END IF;
  IF NEW.net_paid<0 OR NEW.net_paid+expected>capacity THEN RAISE EXCEPTION 'Salary and security exceed remaining salary capacity'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a0_teacher_security_salary BEFORE INSERT OR UPDATE ON public.teacher_salaries FOR EACH ROW EXECUTE FUNCTION public.guard_teacher_security_salary();

CREATE FUNCTION public.sync_teacher_security_collection() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE tid uuid; sid uuid; held numeric; refunded numeric;
BEGIN
  IF TG_OP='DELETE' THEN tid:=OLD.teacher_id; sid:=OLD.id; ELSE tid:=NEW.teacher_id; sid:=NEW.id; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('advance:'||tid::text,0));
  IF TG_OP='DELETE' THEN
    DELETE FROM public.teacher_security_collections WHERE salary_id=sid;
  ELSIF NEW.security_deposit_deduction>0 THEN
    INSERT INTO public.teacher_security_collections(salary_id,teacher_id,month,amount,date_paid)
    VALUES(sid,tid,NEW.month,NEW.security_deposit_deduction,NEW.date_paid)
    ON CONFLICT(salary_id) DO UPDATE SET amount=excluded.amount,date_paid=excluded.date_paid;
  ELSE DELETE FROM public.teacher_security_collections WHERE salary_id=sid;
  END IF;
  SELECT coalesce(sum(amount),0) INTO held FROM public.teacher_security_collections WHERE teacher_id=tid;
  SELECT coalesce(sum(amount),0) INTO refunded FROM public.teacher_security_refunds WHERE teacher_id=tid;
  IF refunded>held THEN RAISE EXCEPTION 'Security already refunded; this salary correction would make the deposit negative'; END IF;
  IF (TG_OP='DELETE' AND OLD.security_deposit_rate IS NOT NULL) OR (TG_OP<>'DELETE' AND NEW.security_deposit_rate IS NOT NULL) THEN
    INSERT INTO public.teacher_security_audit(teacher_id,salary_id,action,previous_entry,next_entry,actor_id)
    VALUES(tid,sid,TG_OP,CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END,auth.uid());
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER teacher_security_collection AFTER INSERT OR UPDATE OR DELETE ON public.teacher_salaries FOR EACH ROW EXECUTE FUNCTION public.sync_teacher_security_collection();

CREATE FUNCTION public.refund_teacher_security(p_id uuid,p_teacher uuid,p_amount numeric,p_date date,p_mode text,p_notes text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE previous public.teacher_security_refunds%ROWTYPE; balance numeric; BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(),'edit_salaries') THEN RAISE EXCEPTION 'Salary management permission required'; END IF;
  IF p_id IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>=1000000000000 OR p_amount<>round(p_amount,2) OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_date IS NULL OR p_date>(now() AT TIME ZONE 'Asia/Karachi')::date OR p_mode IS NULL OR p_mode NOT IN ('cash','online','bank_transfer') OR p_notes IS NULL OR length(btrim(p_notes)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Enter valid refund details'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('advance:'||p_teacher::text,0));
  SELECT * INTO previous FROM public.teacher_security_refunds WHERE id=p_id;
  IF FOUND THEN
    IF (previous.teacher_id,previous.amount,previous.paid_on,previous.payment_mode,previous.notes,previous.actor_id) IS DISTINCT FROM (p_teacher,p_amount,p_date,p_mode,btrim(p_notes),auth.uid()) THEN RAISE EXCEPTION 'Refund reference already used'; END IF;
    RETURN;
  END IF;
  SELECT coalesce((SELECT sum(amount) FROM public.teacher_security_collections WHERE teacher_id=p_teacher),0)-coalesce((SELECT sum(amount) FROM public.teacher_security_refunds WHERE teacher_id=p_teacher),0) INTO balance;
  IF p_amount>balance THEN RAISE EXCEPTION 'Refund exceeds security deposit held'; END IF;
  IF p_date<coalesce((SELECT max(date_paid) FROM public.teacher_security_collections WHERE teacher_id=p_teacher),p_date) THEN RAISE EXCEPTION 'Refund date cannot precede the latest collection'; END IF;
  INSERT INTO public.teacher_security_refunds VALUES(p_id,p_teacher,p_amount,p_date,p_mode,btrim(p_notes),auth.uid(),clock_timestamp());
  INSERT INTO public.teacher_security_audit(teacher_id,action,next_entry,actor_id) VALUES(p_teacher,'REFUND',jsonb_build_object('id',p_id,'amount',p_amount,'date',p_date,'mode',p_mode,'notes',btrim(p_notes)),auth.uid());
END $$;

-- Keep advance-recovery capacity and salary settlement aware of the separate deposit.
CREATE OR REPLACE FUNCTION public.teacher_salary_month_settled(p_teacher uuid,p_month text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT count(*)>0 AND coalesce(sum(net_paid+loan_deduction+coalesce(attendance_deduction,0)+other_deduction+security_deposit_deduction-coalesce(bonus_amount,0)),0)>=coalesce(max(base_salary),0)
  FROM public.teacher_salaries WHERE teacher_id=p_teacher AND month=p_month;
$$;
DO $$ DECLARE body text; BEGIN
  body:=pg_get_functiondef('public.guard_salary_advance_snapshot()'::regprocedure);
  IF position('other_deduction-coalesce(bonus_amount,0)' IN body)=0 THEN RAISE EXCEPTION 'Advance salary guard differs from expected version; review before integrating security deposits'; END IF;
  body:=replace(body,'other_deduction-coalesce(bonus_amount,0)','other_deduction+security_deposit_deduction-coalesce(bonus_amount,0)');
  EXECUTE body;
END $$;
REVOKE ALL ON FUNCTION public.guard_teacher_security_salary(),public.sync_teacher_security_collection(),public.teacher_security_schedule(),public.configure_teacher_security(boolean,numeric,text,uuid),public.refund_teacher_security(uuid,uuid,numeric,date,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.teacher_security_schedule(),public.configure_teacher_security(boolean,numeric,text,uuid),public.refund_teacher_security(uuid,uuid,numeric,date,text,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
