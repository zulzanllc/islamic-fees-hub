-- Re-enable an installed module after report-cards-disable.sql. Installation is not repeated.
BEGIN;
GRANT EXECUTE ON FUNCTION public.rc_allowed(text),public.rc_report_payload(uuid),public.rc_manage(text,jsonb),public.rc_backup_snapshot(),public.rc_access_users() TO authenticated;
GRANT SELECT ON public.rc_academic_years,public.rc_exams,public.rc_class_profiles,public.rc_student_profiles,public.rc_exam_classes,public.rc_exam_students,public.rc_marks,public.rc_report_cards,public.rc_audit_log TO authenticated;
DO $$ DECLARE signature text; BEGIN
  FOREACH signature IN ARRAY ARRAY['public.rc_class_students(uuid)','public.rc_start_class_report(uuid)'] LOOP
    IF to_regprocedure(signature) IS NOT NULL THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',to_regprocedure(signature));
    END IF;
  END LOOP;
END $$;
COMMIT;
