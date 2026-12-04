BEGIN;
UPDATE public.teacher_security_settings SET enabled=false WHERE id=1;
REVOKE EXECUTE ON FUNCTION public.refund_teacher_security(uuid,uuid,numeric,date,text,text) FROM authenticated;
INSERT INTO public.teacher_security_audit(action,next_entry,actor_id)
VALUES('PAUSE',jsonb_build_object('enabled',false),auth.uid());
NOTIFY pgrst,'reload schema';
COMMIT;
