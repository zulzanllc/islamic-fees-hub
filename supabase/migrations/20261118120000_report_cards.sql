-- Report Cards. Apply in a clone first, then before deploying the frontend.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.user_permissions
  ADD COLUMN can_view_report_cards boolean NOT NULL DEFAULT false,
  ADD COLUMN can_edit_report_cards boolean NOT NULL DEFAULT false,
  ADD COLUMN can_publish_report_cards boolean NOT NULL DEFAULT false,
  ADD COLUMN can_manage_report_settings boolean NOT NULL DEFAULT false;

CREATE TABLE public.rc_academic_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE CHECK(length(btrim(name)) BETWEEN 1 AND 100),
  starts_on date NOT NULL, ends_on date NOT NULL CHECK(ends_on >= starts_on)
);
CREATE TABLE public.rc_exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), academic_year_id uuid NOT NULL REFERENCES public.rc_academic_years ON DELETE RESTRICT,
  name_en text NOT NULL CHECK(length(btrim(name_en)) BETWEEN 1 AND 150), name_ar text NOT NULL DEFAULT '',
  exam_date date NOT NULL, UNIQUE(academic_year_id,name_en)
);
-- Class defaults are copied into each exam. Grading bands, subjects and controlled
-- template settings are validated JSON to keep this module's configuration together.
CREATE TABLE public.rc_class_profiles (
  class_id uuid PRIMARY KEY REFERENCES public.classes ON DELETE RESTRICT,
  config jsonb NOT NULL, revision integer NOT NULL DEFAULT 0
);
CREATE TABLE public.rc_student_profiles (
  student_id uuid PRIMARY KEY REFERENCES public.students ON DELETE CASCADE,
  name_en text NOT NULL, name_ar text NOT NULL DEFAULT '', guardian_en text NOT NULL DEFAULT '', guardian_ar text NOT NULL DEFAULT ''
);
CREATE TABLE public.rc_exam_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), exam_id uuid NOT NULL REFERENCES public.rc_exams ON DELETE RESTRICT,
  class_id uuid NOT NULL REFERENCES public.classes ON DELETE RESTRICT, class_name text NOT NULL,
  config jsonb NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
  revision integer NOT NULL DEFAULT 0, UNIQUE(exam_id,class_id)
);
CREATE TABLE public.rc_exam_students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), exam_class_id uuid NOT NULL REFERENCES public.rc_exam_classes ON DELETE RESTRICT,
  student_id uuid REFERENCES public.students ON DELETE SET NULL, code text NOT NULL DEFAULT '',
  name_en text NOT NULL, name_ar text NOT NULL DEFAULT '', guardian_en text NOT NULL DEFAULT '', guardian_ar text NOT NULL DEFAULT '',
  UNIQUE(exam_class_id,student_id), UNIQUE(id,exam_class_id)
);
CREATE TABLE public.rc_marks (
  exam_student_id uuid NOT NULL, exam_class_id uuid NOT NULL, subject_id uuid NOT NULL,
  status text NOT NULL CHECK(status IN ('entered','missing','absent','exempt')), obtained numeric(9,2),
  PRIMARY KEY(exam_student_id,subject_id),
  FOREIGN KEY(exam_student_id,exam_class_id) REFERENCES public.rc_exam_students(id,exam_class_id) ON DELETE RESTRICT,
  CHECK((status='entered' AND obtained IS NOT NULL AND obtained>=0 AND obtained::text NOT IN ('NaN','Infinity','-Infinity')) OR (status<>'entered' AND obtained IS NULL))
);
CREATE TABLE public.rc_report_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), exam_student_id uuid NOT NULL REFERENCES public.rc_exam_students ON DELETE RESTRICT,
  issue integer NOT NULL CHECK(issue>0), payload jsonb NOT NULL, published_at timestamptz NOT NULL DEFAULT now(),
  published_by uuid, UNIQUE(exam_student_id,issue)
);
CREATE TABLE public.rc_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid, action text NOT NULL,
  entity_id uuid, details jsonb NOT NULL DEFAULT '{}', recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rc_roster_session_idx ON public.rc_exam_students(exam_class_id);
CREATE INDEX rc_marks_session_idx ON public.rc_marks(exam_class_id);

CREATE FUNCTION public.rc_allowed(capability text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='admin') OR
    EXISTS(SELECT 1 FROM public.user_permissions WHERE user_id=auth.uid() AND CASE capability
      WHEN 'view' THEN can_view_report_cards OR can_edit_report_cards OR can_publish_report_cards OR can_manage_report_settings
      WHEN 'edit' THEN can_edit_report_cards
      WHEN 'publish' THEN can_publish_report_cards
      WHEN 'settings' THEN can_manage_report_settings ELSE false END))
$$;

CREATE FUNCTION public.rc_validate_config(c jsonb) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE s jsonb; g jsonb; previous numeric:=101; threshold numeric;
BEGIN
  IF c IS NULL OR NOT(c ?& ARRAY['template','language','absence','numerals','overall_pass','require_subject_pass','school_en','subjects','grades']) OR c->>'template' NOT IN ('standard','compact','bilingual')
    OR c->>'language' NOT IN ('en','ar','bilingual') OR c->>'absence' NOT IN ('zero','incomplete')
    OR c->>'numerals' NOT IN ('western','arabic') OR jsonb_typeof(c->'require_subject_pass') IS DISTINCT FROM 'boolean'
    OR nullif(btrim(c->>'school_en'),'') IS NULL
    OR jsonb_typeof(c->'subjects') IS DISTINCT FROM 'array' OR jsonb_array_length(c->'subjects') NOT BETWEEN 1 AND 30
    OR jsonb_typeof(c->'grades') IS DISTINCT FROM 'array' OR jsonb_array_length(c->'grades') NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'Invalid report configuration. Add 1–30 subjects and a grading scheme.';
  END IF;
  threshold:=(c->>'overall_pass')::numeric;
  IF threshold IS NULL OR NOT(threshold BETWEEN 0 AND 100) THEN RAISE EXCEPTION 'Overall pass percentage must be 0–100'; END IF;
  FOR s IN SELECT value FROM jsonb_array_elements(c->'subjects') LOOP
    IF nullif(btrim(s->>'name_en'),'') IS NULL OR (s->>'id')::uuid IS NULL OR s->>'id' IS DISTINCT FROM ((s->>'id')::uuid)::text
      OR NOT(coalesce((s->>'maximum')::numeric,0)>0 AND (s->>'maximum')::numeric<=1000000)
      OR (s->>'maximum')::numeric<>round((s->>'maximum')::numeric,2)
      OR NOT(coalesce((s->>'pass_percent')::numeric,-1) BETWEEN 0 AND 100)
      OR jsonb_typeof(s->'required') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid subject marks or pass threshold'; END IF;
  END LOOP;
  IF (SELECT count(*)<>count(DISTINCT value->>'id') OR count(*)<>count(DISTINCT lower(btrim(value->>'name_en'))) FROM jsonb_array_elements(c->'subjects')) THEN
    RAISE EXCEPTION 'Duplicate subject';
  END IF;
  FOR g IN SELECT value FROM jsonb_array_elements(c->'grades') ORDER BY (value->>'minimum')::numeric DESC LOOP
    threshold:=(g->>'minimum')::numeric;
    IF threshold IS NULL OR NOT(threshold BETWEEN 0 AND 100) OR threshold>=previous OR nullif(btrim(g->>'label_en'),'') IS NULL THEN
      RAISE EXCEPTION 'Grade minima must be unique percentages with English labels';
    END IF;
    previous:=threshold;
  END LOOP;
  IF previous<>0 THEN RAISE EXCEPTION 'Grading scheme must include a band starting at zero'; END IF;
END $$;

CREATE FUNCTION public.rc_result(c jsonb, marks jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
DECLARE s jsonb; m jsonb; g jsonb; total numeric:=0; maximum numeric:=0; score numeric; percentage numeric;
  incomplete boolean:=false; failed boolean:=false;
BEGIN
  FOR s IN SELECT value FROM jsonb_array_elements(c->'subjects') LOOP
    SELECT value INTO m FROM jsonb_array_elements(marks) WHERE value->>'subject_id'=s->>'id';
    IF m->>'status'='exempt' THEN CONTINUE; END IF;
    maximum:=maximum+(s->>'maximum')::numeric;
    IF m IS NULL OR m->>'status'='missing' OR (m->>'status'='absent' AND c->>'absence'='incomplete') THEN incomplete:=true; END IF;
    score:=CASE WHEN m->>'status'='entered' THEN (m->>'obtained')::numeric ELSE 0 END;
    total:=total+score;
    IF (s->>'required')::boolean AND score*100<(s->>'maximum')::numeric*(s->>'pass_percent')::numeric THEN failed:=true; END IF;
  END LOOP;
  IF maximum=0 THEN incomplete:=true; ELSE percentage:=total/maximum*100; END IF;
  SELECT value INTO g FROM jsonb_array_elements(c->'grades') WHERE (value->>'minimum')::numeric<=percentage ORDER BY (value->>'minimum')::numeric DESC LIMIT 1;
  RETURN jsonb_build_object('obtained',total,'maximum',maximum,'percentage',percentage,
    'grade_en',CASE WHEN incomplete THEN '—' ELSE g->>'label_en' END,
    'grade_ar',CASE WHEN incomplete THEN '—' ELSE g->>'label_ar' END,
    'result',CASE WHEN incomplete THEN 'incomplete' WHEN percentage>=(c->>'overall_pass')::numeric AND (NOT (c->>'require_subject_pass')::boolean OR NOT failed) THEN 'pass' ELSE 'fail' END);
END $$;

CREATE FUNCTION public.rc_report_payload(roster_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT jsonb_build_object('school_en',ec.config->>'school_en','school_ar',ec.config->>'school_ar',
    'exam_en',e.name_en,'exam_ar',e.name_ar,'year',y.name,'class_name',ec.class_name,'config',ec.config,
    'student',to_jsonb(s)||jsonb_build_object('marks',m.items),'result',public.rc_result(ec.config,m.items))
  FROM public.rc_exam_students s JOIN public.rc_exam_classes ec ON ec.id=s.exam_class_id
  JOIN public.rc_exams e ON e.id=ec.exam_id JOIN public.rc_academic_years y ON y.id=e.academic_year_id
  CROSS JOIN LATERAL (SELECT coalesce(jsonb_agg(jsonb_build_object('subject_id',subject_id,'status',status,'obtained',obtained)),'[]') AS items FROM public.rc_marks WHERE exam_student_id=s.id) m
  WHERE s.id=roster_id AND public.rc_allowed('view')
$$;

CREATE FUNCTION public.rc_manage(action text, input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
<<report_operation>>
DECLARE ec public.rc_exam_classes%ROWTYPE; config jsonb; row_data jsonb; mark jsonb; subject jsonb;
  target uuid; output jsonb; card jsonb; roster public.rc_exam_students%ROWTYPE; issue_number integer;
  class_label text; exam_date date; actor uuid:=auth.uid(); audit_before jsonb;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
  IF action='set_access' THEN
    IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=actor AND role='admin') THEN RAISE EXCEPTION 'Admin required'; END IF;
    UPDATE public.user_permissions SET can_view_report_cards=coalesce((input->>'view')::boolean,can_view_report_cards),
      can_edit_report_cards=coalesce((input->>'edit')::boolean,can_edit_report_cards),can_publish_report_cards=coalesce((input->>'publish')::boolean,can_publish_report_cards),
      can_manage_report_settings=coalesce((input->>'settings')::boolean,can_manage_report_settings) WHERE user_id=(input->>'user_id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Assign an existing portal access profile to this user first'; END IF;
    target:=(input->>'user_id')::uuid;
  ELSIF action IN ('year','exam','profile') THEN
    IF NOT public.rc_allowed('settings') THEN RAISE EXCEPTION 'Report settings permission required'; END IF;
    IF action='year' THEN
      INSERT INTO public.rc_academic_years(name,starts_on,ends_on) VALUES(input->>'name',(input->>'starts_on')::date,(input->>'ends_on')::date) RETURNING id INTO target;
    ELSIF action='exam' THEN
      IF NOT EXISTS(SELECT 1 FROM public.rc_academic_years WHERE id=(input->>'academic_year_id')::uuid AND (input->>'exam_date')::date BETWEEN starts_on AND ends_on) THEN RAISE EXCEPTION 'Exam date must fall within academic year'; END IF;
      INSERT INTO public.rc_exams(academic_year_id,name_en,name_ar,exam_date) VALUES((input->>'academic_year_id')::uuid,input->>'name_en',coalesce(input->>'name_ar',''),(input->>'exam_date')::date) RETURNING id INTO target;
    ELSE
      config:=input->'config'; PERFORM public.rc_validate_config(config);
      target:=(input->>'class_id')::uuid;
      INSERT INTO public.rc_class_profiles(class_id,config) VALUES(target,config)
        ON CONFLICT(class_id) DO UPDATE SET config=excluded.config,revision=rc_class_profiles.revision+1 WHERE rc_class_profiles.revision=(input->>'revision')::integer;
      IF NOT FOUND THEN RAISE EXCEPTION 'Class configuration changed. Reload before saving'; END IF;
    END IF;
  ELSIF action='prepare' THEN
    IF NOT public.rc_allowed('edit') THEN RAISE EXCEPTION 'Report editing permission required'; END IF;
    SELECT name INTO STRICT class_label FROM public.classes WHERE id=(input->>'class_id')::uuid;
    SELECT e.exam_date INTO STRICT exam_date FROM public.rc_exams e WHERE e.id=(input->>'exam_id')::uuid;
    SELECT p.config INTO STRICT config FROM public.rc_class_profiles p WHERE class_id=(input->>'class_id')::uuid;
    PERFORM public.rc_validate_config(config);
    -- Concurrent/retried requests resolve to the same existing session.
    INSERT INTO public.rc_exam_classes(exam_id,class_id,class_name,config) VALUES((input->>'exam_id')::uuid,(input->>'class_id')::uuid,class_label,config)
      ON CONFLICT(exam_id,class_id) DO NOTHING RETURNING id INTO target;
    IF target IS NULL THEN SELECT id INTO target FROM public.rc_exam_classes WHERE exam_id=(input->>'exam_id')::uuid AND class_id=(input->>'class_id')::uuid;
    ELSE
      INSERT INTO public.rc_exam_students(exam_class_id,student_id,code,name_en,name_ar,guardian_en,guardian_ar)
      SELECT target,s.id,coalesce(to_jsonb(s)->>'student_code',''),coalesce(p.name_en,s.name),coalesce(p.name_ar,''),coalesce(p.guardian_en,s.guardian_name),coalesce(p.guardian_ar,'')
      FROM public.students s LEFT JOIN public.rc_student_profiles p ON p.student_id=s.id
      WHERE s.class_grade=class_label AND s.enrollment_date<=exam_date
        AND ((s.status='active' AND s.leaving_date IS NULL) OR s.leaving_date>=exam_date);
    END IF;
  ELSIF action IN ('save','publish','reopen','refresh_config') THEN
    target:=(input->>'id')::uuid;
    SELECT * INTO STRICT ec FROM public.rc_exam_classes WHERE id=target FOR UPDATE;
    IF ec.revision IS DISTINCT FROM (input->>'revision')::integer THEN RAISE EXCEPTION 'This exam changed in another session. Reload before saving'; END IF;
    audit_before:=to_jsonb(ec);
    IF action='refresh_config' THEN
      IF NOT public.rc_allowed('settings') OR ec.status<>'draft' THEN RAISE EXCEPTION 'Only draft configurations may be changed by a report settings manager'; END IF;
      SELECT p.config INTO STRICT config FROM public.rc_class_profiles p WHERE class_id=ec.class_id;
      PERFORM public.rc_validate_config(config);
      IF EXISTS(SELECT 1 FROM public.rc_marks m WHERE m.exam_class_id=target AND NOT EXISTS(
        SELECT 1 FROM jsonb_array_elements(config->'subjects') s WHERE (s->>'id')::uuid=m.subject_id AND (m.obtained IS NULL OR m.obtained<=(s->>'maximum')::numeric))) THEN
        RAISE EXCEPTION 'Configuration would remove a marked subject or reduce its maximum below saved marks';
      END IF;
      UPDATE public.rc_exam_classes SET config=report_operation.config WHERE id=target;
    ELSIF action='save' THEN
      IF NOT public.rc_allowed('edit') OR ec.status<>'draft' THEN RAISE EXCEPTION 'Only editable draft results can be saved'; END IF;
      audit_before:=audit_before||jsonb_build_object('marks',(SELECT coalesce(jsonb_agg(to_jsonb(m)),'[]') FROM public.rc_marks m WHERE exam_class_id=target),
        'students',(SELECT coalesce(jsonb_agg(to_jsonb(s)),'[]') FROM public.rc_exam_students s WHERE exam_class_id=target));
      FOR row_data IN SELECT value FROM jsonb_array_elements(input->'students') LOOP
        SELECT * INTO STRICT roster FROM public.rc_exam_students WHERE id=(row_data->>'id')::uuid AND exam_class_id=target;
        IF nullif(btrim(row_data->>'name_en'),'') IS NULL THEN RAISE EXCEPTION 'Student name is required'; END IF;
        UPDATE public.rc_exam_students SET name_en=row_data->>'name_en',name_ar=coalesce(row_data->>'name_ar',''),guardian_en=coalesce(row_data->>'guardian_en',''),guardian_ar=coalesce(row_data->>'guardian_ar','') WHERE id=roster.id;
        IF roster.student_id IS NOT NULL THEN
          INSERT INTO public.rc_student_profiles(student_id,name_en,name_ar,guardian_en,guardian_ar)
          VALUES(roster.student_id,row_data->>'name_en',coalesce(row_data->>'name_ar',''),coalesce(row_data->>'guardian_en',''),coalesce(row_data->>'guardian_ar',''))
          ON CONFLICT(student_id) DO UPDATE SET name_en=excluded.name_en,name_ar=excluded.name_ar,guardian_en=excluded.guardian_en,guardian_ar=excluded.guardian_ar;
        END IF;
        FOR mark IN SELECT value FROM jsonb_array_elements(row_data->'marks') LOOP
          SELECT value INTO subject FROM jsonb_array_elements(ec.config->'subjects') WHERE value->>'id'=mark->>'subject_id';
          IF subject IS NULL THEN RAISE EXCEPTION 'Subject does not belong to this exam'; END IF;
          IF mark->>'status'='entered' AND ((mark->>'obtained')::numeric>(subject->>'maximum')::numeric OR (mark->>'obtained')::numeric<>round((mark->>'obtained')::numeric,2)) THEN RAISE EXCEPTION 'Marks exceed maximum or have more than two decimal places'; END IF;
          INSERT INTO public.rc_marks(exam_student_id,exam_class_id,subject_id,status,obtained)
          VALUES(roster.id,target,(mark->>'subject_id')::uuid,mark->>'status',CASE WHEN mark->>'status'='entered' THEN (mark->>'obtained')::numeric ELSE NULL END)
          ON CONFLICT(exam_student_id,subject_id) DO UPDATE SET status=excluded.status,obtained=excluded.obtained;
        END LOOP;
      END LOOP;
    ELSIF action='publish' THEN
      IF NOT public.rc_allowed('publish') OR ec.status<>'draft' THEN RAISE EXCEPTION 'Publishing permission and draft results required'; END IF;
      IF NOT EXISTS(SELECT 1 FROM public.rc_exam_students WHERE exam_class_id=target) THEN RAISE EXCEPTION 'No students in roster'; END IF;
      FOR roster IN SELECT * FROM public.rc_exam_students WHERE exam_class_id=target LOOP
        card:=public.rc_report_payload(roster.id);
        IF card->'result'->>'result'='incomplete' THEN RAISE EXCEPTION 'Incomplete marks for %',roster.name_en; END IF;
        IF ec.config->>'language' IN ('ar','bilingual') AND (nullif(btrim(roster.name_ar),'') IS NULL OR nullif(btrim(ec.config->>'school_ar'),'') IS NULL
          OR nullif(btrim(card->>'exam_ar'),'') IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(ec.config->'subjects') s WHERE nullif(btrim(s->>'name_ar'),'') IS NULL)
          OR EXISTS(SELECT 1 FROM jsonb_array_elements(ec.config->'grades') g WHERE nullif(btrim(g->>'label_ar'),'') IS NULL)) THEN RAISE EXCEPTION 'Complete Arabic names, titles and grade labels before publishing'; END IF;
        SELECT coalesce(max(issue),0)+1 INTO issue_number FROM public.rc_report_cards WHERE exam_student_id=roster.id;
        INSERT INTO public.rc_report_cards(exam_student_id,issue,payload,published_by)
          VALUES(roster.id,issue_number,card||jsonb_build_object('issue',issue_number,'published_at',now()),actor);
      END LOOP;
      UPDATE public.rc_exam_classes SET status='published' WHERE id=target;
    ELSE
      IF NOT public.rc_allowed('publish') OR ec.status<>'published' OR length(btrim(coalesce(input->>'reason','')))<5 THEN RAISE EXCEPTION 'Publishing permission and a correction reason of at least five characters required'; END IF;
      UPDATE public.rc_exam_classes SET status='draft' WHERE id=target;
    END IF;
    UPDATE public.rc_exam_classes SET revision=revision+1 WHERE id=target;
  ELSE RAISE EXCEPTION 'Unknown report action'; END IF;
  INSERT INTO public.rc_audit_log(actor_id,action,entity_id,details) VALUES(actor,action,target,
    jsonb_build_object('revision',input->'revision','reason',input->'reason','before',audit_before,'input',input));
  RETURN jsonb_build_object('id',target);
END $$;

DO $$ DECLARE name text; BEGIN
  FOREACH name IN ARRAY ARRAY['rc_academic_years','rc_exams','rc_class_profiles','rc_student_profiles','rc_exam_classes','rc_exam_students','rc_marks','rc_report_cards','rc_audit_log'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',name);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon,authenticated',name);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated',name);
    EXECUTE format('CREATE POLICY report_read ON public.%I FOR SELECT TO authenticated USING (public.rc_allowed(%L))',name,CASE WHEN name='rc_audit_log' THEN 'settings' ELSE 'view' END);
  END LOOP;
END $$;

CREATE FUNCTION public.rc_backup_snapshot() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE name text; content jsonb; result jsonb:=jsonb_build_object('format','report-cards-v1','exported_at',now());
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='admin') THEN RAISE EXCEPTION 'Admin required'; END IF;
  FOREACH name IN ARRAY ARRAY['rc_academic_years','rc_exams','rc_class_profiles','rc_student_profiles','rc_exam_classes','rc_exam_students','rc_marks','rc_report_cards','rc_audit_log'] LOOP
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t)),''[]'') FROM public.%I t',name) INTO content;
    result:=result||jsonb_build_object(name,content);
  END LOOP;
  RETURN result;
END $$;
CREATE FUNCTION public.rc_access_users() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role='admin') THEN RAISE EXCEPTION 'Admin required'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'hasProfile',p.user_id IS NOT NULL,
    'view',coalesce(p.can_view_report_cards,false),'edit',coalesce(p.can_edit_report_cards,false),
    'publish',coalesce(p.can_publish_report_cards,false),'settings',coalesce(p.can_manage_report_settings,false)) ORDER BY u.email),'[]') INTO result
  FROM auth.users u LEFT JOIN public.user_permissions p ON p.user_id=u.id;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.rc_allowed(text),public.rc_validate_config(jsonb),public.rc_result(jsonb,jsonb),public.rc_report_payload(uuid),public.rc_manage(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rc_allowed(text),public.rc_report_payload(uuid),public.rc_manage(text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rc_backup_snapshot() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rc_backup_snapshot() TO authenticated;
REVOKE ALL ON FUNCTION public.rc_access_users() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rc_access_users() TO authenticated;
COMMIT;
