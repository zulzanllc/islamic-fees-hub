BEGIN;

CREATE TABLE public.cashbook_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cashbook_customers_name_unique ON public.cashbook_customers (lower(btrim(name)));

CREATE TABLE public.cashbook_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('cash_in', 'cash_out')),
  transaction_date date NOT NULL DEFAULT current_date,
  transaction_time time NOT NULL DEFAULT localtime,
  amount numeric(15, 2) NOT NULL CHECK (amount > 0),
  customer_id uuid REFERENCES public.cashbook_customers(id) ON DELETE SET NULL,
  customer_name text NOT NULL CHECK (length(btrim(customer_name)) BETWEEN 1 AND 200),
  category text NOT NULL CHECK (length(btrim(category)) BETWEEN 1 AND 100),
  payment_mode text NOT NULL CHECK (length(btrim(payment_mode)) BETWEEN 1 AND 100),
  remarks text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cashbook_transactions_customer_idx ON public.cashbook_transactions(customer_id);
CREATE INDEX cashbook_transactions_date_idx ON public.cashbook_transactions(transaction_date, transaction_time, created_at, id);

CREATE TABLE public.cashbook_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cashbook_categories_name_unique ON public.cashbook_categories(lower(btrim(name)));

CREATE TABLE public.cashbook_payment_modes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cashbook_payment_modes_name_unique ON public.cashbook_payment_modes(lower(btrim(name)));

CREATE TABLE public.cashbook_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  business_name text NOT NULL CHECK (length(btrim(business_name)) BETWEEN 1 AND 200),
  currency text NOT NULL DEFAULT 'PKR' CHECK (currency ~ '^[A-Z]{3}$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.cashbook_categories(name) VALUES
  ('Sales'), ('Receivables'), ('Supplies'), ('Rent'), ('Salary'), ('Utilities'), ('Travel'), ('Other');
INSERT INTO public.cashbook_payment_modes(name) VALUES ('Cash'), ('Bank'), ('UPI'), ('Card'), ('Online');
INSERT INTO public.cashbook_settings(business_name) VALUES ('Darul Quran');

-- Only Cash Book rows are touched. Customer deletion retains historical names.
CREATE FUNCTION public.cashbook_stamp_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER cashbook_customers_stamp BEFORE UPDATE ON public.cashbook_customers
  FOR EACH ROW EXECUTE FUNCTION public.cashbook_stamp_updated_at();
CREATE TRIGGER cashbook_transactions_stamp BEFORE UPDATE ON public.cashbook_transactions
  FOR EACH ROW EXECUTE FUNCTION public.cashbook_stamp_updated_at();
CREATE TRIGGER cashbook_settings_stamp BEFORE UPDATE ON public.cashbook_settings
  FOR EACH ROW EXECUTE FUNCTION public.cashbook_stamp_updated_at();

CREATE FUNCTION public.cashbook_sync_customer_name()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE public.cashbook_transactions SET customer_name = NEW.name WHERE customer_id = NEW.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER cashbook_customer_rename AFTER UPDATE OF name ON public.cashbook_customers
  FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name)
  EXECUTE FUNCTION public.cashbook_sync_customer_name();

CREATE FUNCTION public.cashbook_validate_customer()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.customer_id IS NULL THEN
    IF TG_OP = 'INSERT' THEN RAISE EXCEPTION 'A Cash Book customer is required'; END IF;
  ELSE
    SELECT name INTO NEW.customer_name FROM public.cashbook_customers WHERE id = NEW.customer_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Cash Book customer not found'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER cashbook_transaction_customer BEFORE INSERT OR UPDATE OF customer_id, customer_name ON public.cashbook_transactions
  FOR EACH ROW EXECUTE FUNCTION public.cashbook_validate_customer();

ALTER TABLE public.cashbook_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashbook_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashbook_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashbook_payment_modes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashbook_settings ENABLE ROW LEVEL SECURITY;

-- Reuse login, not student/teacher finance permissions. Administrators only.
CREATE POLICY cashbook_customers_admin ON public.cashbook_customers FOR ALL TO authenticated
  USING (public.has_permission(auth.uid(), 'manage_roles')) WITH CHECK (public.has_permission(auth.uid(), 'manage_roles'));
CREATE POLICY cashbook_transactions_admin ON public.cashbook_transactions FOR ALL TO authenticated
  USING (public.has_permission(auth.uid(), 'manage_roles')) WITH CHECK (public.has_permission(auth.uid(), 'manage_roles'));
CREATE POLICY cashbook_categories_admin ON public.cashbook_categories FOR ALL TO authenticated
  USING (public.has_permission(auth.uid(), 'manage_roles')) WITH CHECK (public.has_permission(auth.uid(), 'manage_roles'));
CREATE POLICY cashbook_payment_modes_admin ON public.cashbook_payment_modes FOR ALL TO authenticated
  USING (public.has_permission(auth.uid(), 'manage_roles')) WITH CHECK (public.has_permission(auth.uid(), 'manage_roles'));
CREATE POLICY cashbook_settings_read ON public.cashbook_settings FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'manage_roles'));
CREATE POLICY cashbook_settings_update ON public.cashbook_settings FOR UPDATE TO authenticated
  USING (public.has_permission(auth.uid(), 'manage_roles')) WITH CHECK (public.has_permission(auth.uid(), 'manage_roles'));

REVOKE ALL ON public.cashbook_customers, public.cashbook_transactions, public.cashbook_categories,
  public.cashbook_payment_modes, public.cashbook_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cashbook_customers, public.cashbook_transactions,
  public.cashbook_categories, public.cashbook_payment_modes TO authenticated;
GRANT SELECT, UPDATE ON public.cashbook_settings TO authenticated;
REVOKE ALL ON FUNCTION public.cashbook_stamp_updated_at(), public.cashbook_sync_customer_name(),
  public.cashbook_validate_customer() FROM PUBLIC;

COMMIT;
