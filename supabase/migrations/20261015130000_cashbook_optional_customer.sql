BEGIN;

-- Customer IDs are already nullable. Only relax the Cash Book trigger validation.
CREATE OR REPLACE FUNCTION public.cashbook_validate_customer()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.customer_id IS NULL THEN
    IF TG_OP = 'INSERT' THEN
      NEW.customer_name = 'No customer';
    ELSE
      -- Preserve historical names when a customer has been deleted.
      NEW.customer_name = COALESCE(NULLIF(btrim(NEW.customer_name), ''), 'No customer');
    END IF;
  ELSE
    SELECT name INTO NEW.customer_name FROM public.cashbook_customers WHERE id = NEW.customer_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Cash Book customer not found'; END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
