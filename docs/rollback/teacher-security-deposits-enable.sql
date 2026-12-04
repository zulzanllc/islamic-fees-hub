BEGIN;
UPDATE public.teacher_security_settings SET enabled=true WHERE id=1;
GRANT EXECUTE ON FUNCTION public.refund_teacher_security(uuid,uuid,numeric,date,text,text) TO authenticated;
INSERT INTO public.teacher_security_audit(action,next_entry,actor_id)
VALUES('RESUME',jsonb_build_object('enabled',true),auth.uid());
NOTIFY pgrst,'reload schema';
COMMIT;
