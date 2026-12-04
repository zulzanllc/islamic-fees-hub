-- READ ONLY: run in Supabase SQL Editor on the same project as the portal.
-- No activation changes, backfill, salary edits, or Cash Book writes.

SELECT
  (SELECT to_jsonb(i) FROM public.salary_cashbook_integration i WHERE id = 1) AS integration_configuration,
  (SELECT jsonb_agg(jsonb_build_object('trigger', tgname, 'enabled', tgenabled))
   FROM pg_trigger
   WHERE tgrelid = 'public.teacher_salaries'::regclass
     AND tgname IN ('salary_cashbook_post', 'salary_cashbook_cancel')) AS salary_triggers,
  (SELECT currency FROM public.cashbook_settings WHERE id = 1) AS cashbook_currency;

SELECT s.id AS salary_id, t.name AS teacher, s.month AS salary_month,
       s.date_paid, s.created_at AS salary_recorded_at, s.net_paid, s.payment_mode,
       c.id AS cashbook_id, c.amount AS cashbook_amount,
       c.transaction_date AS cashbook_date, c.type AS cashbook_type,
       i.enabled AS integration_enabled, i.activated_at,
       (i.activated_at AT TIME ZONE 'Asia/Karachi')::date AS activation_date_pkt,
       CASE
         WHEN c.id IS NOT NULL THEN 'POSTED: check Cash Book month, date, type, mode, customer and search filters; refresh'
         WHEN s.net_paid = 0 THEN 'NO CASH MOVEMENT: zero net salary does not create Cash Out'
         WHEN i.id IS NULL THEN 'CONFIGURATION MISSING: integration requires review'
         WHEN NOT EXISTS (
           SELECT 1 FROM pg_trigger
           WHERE tgrelid = 'public.teacher_salaries'::regclass
             AND tgname = 'salary_cashbook_post' AND tgenabled IN ('O', 'A')
         ) THEN 'POSTING TRIGGER MISSING OR DISABLED: review installed migration'
         WHEN i.activated_at IS NULL THEN 'NOT ACTIVATED: no automatic posting or backfill'
         WHEN s.created_at < i.activated_at THEN 'RECORDED BEFORE CURRENT ACTIVATION: not automatically backfilled'
         WHEN s.date_paid < (i.activated_at AT TIME ZONE 'Asia/Karachi')::date THEN 'BACKDATED BEFORE ACTIVATION DATE: excluded by future-only rule'
         WHEN NOT i.enabled THEN 'CURRENTLY DISABLED: review when this payment was recorded'
         ELSE 'MISSING LINK: investigate deployed trigger/function and activation history before repairing'
       END AS diagnostic
FROM public.teacher_salaries s
LEFT JOIN public.teachers t ON t.id = s.teacher_id
LEFT JOIN public.cashbook_transactions c ON c.source_salary_id = s.id
LEFT JOIN public.salary_cashbook_integration i ON i.id = 1
ORDER BY s.created_at DESC, s.id
LIMIT 30;

-- Activation can have changed since a payment was recorded. These classifications
-- describe current evidence, not a complete history of previous enable/disable times.
-- Do not delete/re-record salary or insert manual Cash Out just to repair a missing
-- link: first check manual Cash Book entries and proof of payment to avoid duplicates.
