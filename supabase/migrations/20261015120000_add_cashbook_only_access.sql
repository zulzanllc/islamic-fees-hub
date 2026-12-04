BEGIN;

DO $$
BEGIN
  IF to_regclass('public.cashbook_settings') IS NULL THEN
    RAISE EXCEPTION 'Apply 20261014120000_create_isolated_cashbook.sql first';
  END IF;
END;
$$;

ALTER TABLE public.user_permissions
  ADD COLUMN IF NOT EXISTS can_manage_cashbook boolean NOT NULL DEFAULT false;

-- Keep existing role/finance helpers unchanged. This checks only Cash Book access.
CREATE OR REPLACE FUNCTION public.can_access_cashbook()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_permission(auth.uid(), 'manage_roles') OR EXISTS (
    SELECT 1 FROM public.user_permissions
    WHERE user_id = auth.uid() AND can_manage_cashbook
  );
$$;
REVOKE ALL ON FUNCTION public.can_access_cashbook() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_cashbook() TO authenticated;

ALTER POLICY cashbook_customers_admin ON public.cashbook_customers
  USING (public.can_access_cashbook()) WITH CHECK (public.can_access_cashbook());
ALTER POLICY cashbook_transactions_admin ON public.cashbook_transactions
  USING (public.can_access_cashbook()) WITH CHECK (public.can_access_cashbook());
ALTER POLICY cashbook_categories_admin ON public.cashbook_categories
  USING (public.can_access_cashbook()) WITH CHECK (public.can_access_cashbook());
ALTER POLICY cashbook_payment_modes_admin ON public.cashbook_payment_modes
  USING (public.can_access_cashbook()) WITH CHECK (public.can_access_cashbook());
ALTER POLICY cashbook_settings_read ON public.cashbook_settings
  USING (public.can_access_cashbook());
ALTER POLICY cashbook_settings_update ON public.cashbook_settings
  USING (public.can_access_cashbook()) WITH CHECK (public.can_access_cashbook());

-- The legacy class directory was readable by every signed-in account.
-- Restrict Cashbook-only accounts without changing access for existing roles.
DROP POLICY IF EXISTS cashbook_only_class_boundary ON public.classes;
CREATE POLICY cashbook_only_class_boundary ON public.classes
AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin') OR NOT EXISTS (
    SELECT 1 FROM public.user_permissions
    WHERE user_id = auth.uid() AND can_manage_cashbook
      AND NOT can_view_students AND NOT can_view_teachers AND NOT can_manage_roles
  )
);

COMMIT;
