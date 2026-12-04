BEGIN;

-- Installation never enables posting or backfills existing salary records.
CREATE TABLE public.salary_cashbook_integration (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  activated_at timestamptz,
  CHECK (NOT enabled OR activated_at IS NOT NULL)
);
INSERT INTO public.salary_cashbook_integration (id) VALUES (1);
ALTER TABLE public.salary_cashbook_integration ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.salary_cashbook_integration FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.salary_cashbook_activation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.enabled AND NOT OLD.enabled THEN
    NEW.activated_at := clock_timestamp();
  ELSE
    NEW.activated_at := OLD.activated_at;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER salary_cashbook_activation BEFORE UPDATE ON public.salary_cashbook_integration
FOR EACH ROW EXECUTE FUNCTION public.salary_cashbook_activation();

ALTER TABLE public.cashbook_transactions ADD COLUMN source_salary_id uuid;
CREATE UNIQUE INDEX cashbook_transactions_source_salary_unique
ON public.cashbook_transactions(source_salary_id) WHERE source_salary_id IS NOT NULL;
ALTER TABLE public.cashbook_transactions ADD CONSTRAINT cashbook_salary_source_fkey
FOREIGN KEY (source_salary_id) REFERENCES public.teacher_salaries(id) ON DELETE RESTRICT;

-- Audit snapshots survive source deletion and emergency disablement.
CREATE TABLE public.salary_cashbook_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  salary_id uuid NOT NULL,
  transaction_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid,
  previous_entry jsonb,
  next_entry jsonb
);
ALTER TABLE public.salary_cashbook_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.salary_cashbook_audit FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.guard_salary_cashbook_entry()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  source_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN source_id := NEW.source_salary_id;
  ELSE source_id := OLD.source_salary_id;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.source_salary_id IS DISTINCT FROM OLD.source_salary_id THEN
    RAISE EXCEPTION 'The salary source link cannot be changed';
  END IF;
  IF source_id IS NOT NULL THEN
    IF pg_trigger_depth() < 2
       OR current_setting('app.salary_cashbook_source', true) IS DISTINCT FROM source_id::text THEN
      RAISE EXCEPTION 'Linked Cash Book entries must be changed through Teacher Salaries';
    END IF;
    IF TG_OP <> 'DELETE' THEN
      -- Runs after the existing optional-customer trigger, which uses No customer.
      SELECT left(t.name, 200) INTO NEW.customer_name
      FROM public.teacher_salaries s JOIN public.teachers t ON t.id = s.teacher_id
      WHERE s.id = source_id;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER zz_cashbook_salary_guard BEFORE INSERT OR UPDATE OR DELETE
ON public.cashbook_transactions FOR EACH ROW EXECUTE FUNCTION public.guard_salary_cashbook_entry();

CREATE FUNCTION public.sync_salary_cashbook()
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
  mode := CASE lower(btrim(NEW.payment_mode)) WHEN 'cash' THEN 'Cash' WHEN 'online' THEN 'Online' END;
  IF mode IS NULL THEN RAISE EXCEPTION 'Salary payment mode must be Cash or Online'; END IF;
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
CREATE TRIGGER salary_cashbook_post AFTER INSERT OR UPDATE ON public.teacher_salaries
FOR EACH ROW EXECUTE FUNCTION public.sync_salary_cashbook();
CREATE TRIGGER salary_cashbook_cancel BEFORE DELETE ON public.teacher_salaries
FOR EACH ROW EXECUTE FUNCTION public.sync_salary_cashbook();

CREATE FUNCTION public.guard_salary_cashbook_currency()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.currency <> 'PKR' AND (EXISTS (SELECT 1 FROM public.salary_cashbook_integration WHERE enabled)
    OR EXISTS (SELECT 1 FROM public.cashbook_transactions WHERE source_salary_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'Cash Book currency must remain PKR while salary integration or linked entries exist';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER salary_cashbook_currency BEFORE UPDATE OF currency ON public.cashbook_settings
FOR EACH ROW EXECUTE FUNCTION public.guard_salary_cashbook_currency();

REVOKE ALL ON FUNCTION public.salary_cashbook_activation(), public.guard_salary_cashbook_entry(),
  public.sync_salary_cashbook(), public.guard_salary_cashbook_currency() FROM PUBLIC, anon, authenticated;
COMMIT;
