-- Add class-first reporting to the installed Report Cards module.
-- The original installation migration must already be applied.
BEGIN;
CREATE FUNCTION public.rc_class_students(selected_class uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; class_label text; today date:=(now() AT TIME ZONE 'Asia/Karachi')::date;
BEGIN
  IF NOT public.rc_allowed('view') THEN RAISE EXCEPTION 'Report viewing permission required' USING ERRCODE='42501'; END IF;
  SELECT name INTO STRICT class_label FROM public.classes WHERE id=selected_class;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'student_id',s.id,'code',coalesce(s.student_code,''),
    'name_en',coalesce(p.name_en,s.name),'name_ar',coalesce(p.name_ar,''),
    'guardian_en',coalesce(p.guardian_en,s.guardian_name),'guardian_ar',coalesce(p.guardian_ar,''),
    'marks','[]'::jsonb) ORDER BY s.name,s.id),'[]'::jsonb) INTO result
  FROM public.students s LEFT JOIN public.rc_student_profiles p ON p.student_id=s.id
  WHERE s.class_grade=class_label AND s.status='active' AND s.enrollment_date<=today
    AND (s.leaving_date IS NULL OR s.leaving_date>=today);
  RETURN result;
END $$;

CREATE FUNCTION public.rc_start_class_report(selected_class uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE today date:=(now() AT TIME ZONE 'Asia/Karachi')::date; year_start date; year_end date;
  selected_year uuid; selected_exam uuid; year_label text; exam_label text; class_label text;
  selected_config jsonb; session_id uuid;
BEGIN
  IF NOT public.rc_allowed('edit') THEN RAISE EXCEPTION 'Report editing permission required' USING ERRCODE='42501'; END IF;
  SELECT config INTO selected_config FROM public.rc_class_profiles WHERE class_id=selected_class;
  IF NOT FOUND THEN RAISE EXCEPTION 'Save this class''s subjects and grading in Configuration first'; END IF;
  PERFORM public.rc_validate_config(selected_config);
  SELECT name INTO STRICT class_label FROM public.classes WHERE id=selected_class;
  year_start:=make_date(extract(year FROM today)::integer,1,1);
  year_end:=make_date(extract(year FROM today)::integer,12,31);
  year_label:='Progress Reports '||extract(year FROM today)::integer::text;
  exam_label:='Progress Report — '||to_char(today,'YYYY-MM');
  INSERT INTO public.rc_academic_years(name,starts_on,ends_on) VALUES(year_label,year_start,year_end)
    ON CONFLICT(name) DO NOTHING;
  SELECT id INTO STRICT selected_year FROM public.rc_academic_years
    WHERE name=year_label AND starts_on=year_start AND ends_on=year_end;
  INSERT INTO public.rc_exams(academic_year_id,name_en,name_ar,exam_date)
    VALUES(selected_year,exam_label,'تقرير التقدم — '||to_char(today,'YYYY-MM'),today)
    ON CONFLICT(academic_year_id,name_en) DO NOTHING;
  SELECT id INTO STRICT selected_exam FROM public.rc_exams WHERE academic_year_id=selected_year AND name_en=exam_label;
  INSERT INTO public.rc_exam_classes(exam_id,class_id,class_name,config)
    VALUES(selected_exam,selected_class,class_label,selected_config)
    ON CONFLICT(exam_id,class_id) DO NOTHING RETURNING id INTO session_id;
  IF session_id IS NULL THEN
    SELECT id INTO STRICT session_id FROM public.rc_exam_classes WHERE exam_id=selected_exam AND class_id=selected_class;
  ELSE
    -- Use today's roster for this class, even if another class started the month earlier.
    INSERT INTO public.rc_exam_students(exam_class_id,student_id,code,name_en,name_ar,guardian_en,guardian_ar)
    SELECT session_id,(s->>'student_id')::uuid,s->>'code',s->>'name_en',s->>'name_ar',s->>'guardian_en',s->>'guardian_ar'
    FROM jsonb_array_elements(public.rc_class_students(selected_class)) s;
    INSERT INTO public.rc_audit_log(actor_id,action,entity_id,details)
      VALUES(auth.uid(),'prepare_progress',session_id,jsonb_build_object('date',today,'class_id',selected_class));
  END IF;
  RETURN jsonb_build_object('id',session_id,'exam_id',selected_exam,'academic_year_id',selected_year);
END $$;
REVOKE ALL ON FUNCTION public.rc_class_students(uuid),public.rc_start_class_report(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rc_class_students(uuid),public.rc_start_class_report(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
