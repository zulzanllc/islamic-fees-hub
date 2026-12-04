BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.students, public.teachers IN SHARE ROW EXCLUSIVE MODE;

-- Existing rows remain grandfathered. All future inserts are marked by the trigger.
ALTER TABLE public.students ADD COLUMN name_uniqueness_enforced boolean NOT NULL DEFAULT false;
ALTER TABLE public.teachers ADD COLUMN name_uniqueness_enforced boolean NOT NULL DEFAULT false;
ALTER TABLE public.students ALTER COLUMN name_uniqueness_enforced SET DEFAULT true;
ALTER TABLE public.teachers ALTER COLUMN name_uniqueness_enforced SET DEFAULT true;

CREATE FUNCTION public.person_name_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT lower(btrim(regexp_replace(
    translate(normalize(coalesce(value,''), NFC),
      U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF',
      repeat(' ',19)),
    '[[:space:]]+', ' ', 'g')));
$$;

-- Private derived counts permit legacy duplicates and atomic new-name reservations.
CREATE TABLE public.person_name_occupancy (
  record_group text NOT NULL CHECK(record_group IN ('students','teachers')),
  name_key text NOT NULL, occupants bigint NOT NULL CHECK(occupants>=0),
  PRIMARY KEY(record_group,name_key)
);
ALTER TABLE public.person_name_occupancy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.person_name_occupancy FROM PUBLIC,anon,authenticated;
INSERT INTO public.person_name_occupancy
SELECT 'students',public.person_name_key(name),count(*) FROM public.students GROUP BY public.person_name_key(name)
UNION ALL
SELECT 'teachers',public.person_name_key(name),count(*) FROM public.teachers GROUP BY public.person_name_key(name);

CREATE FUNCTION public.guard_future_person_name() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE old_key text; new_key text; reserved bigint; noun text;
BEGIN
  noun:=CASE WHEN TG_TABLE_NAME='students' THEN 'student' ELSE 'teacher' END;
  IF TG_OP<>'INSERT' THEN old_key:=public.person_name_key(OLD.name); END IF;
  IF TG_OP<>'DELETE' THEN
    new_key:=public.person_name_key(NEW.name);
    IF TG_OP='INSERT' THEN NEW.name_uniqueness_enforced:=true;
    ELSE NEW.name_uniqueness_enforced:=OLD.name_uniqueness_enforced; END IF;
    IF TG_OP='UPDATE' AND new_key=old_key THEN RETURN NEW; END IF;
    IF NEW.name_uniqueness_enforced AND new_key='' THEN RAISE EXCEPTION 'Name is required'; END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('person-name:'||TG_TABLE_NAME,0));
  IF TG_OP<>'DELETE' THEN
    IF NEW.name_uniqueness_enforced THEN
      INSERT INTO public.person_name_occupancy(record_group,name_key,occupants)
      VALUES(TG_TABLE_NAME,new_key,1)
      ON CONFLICT(record_group,name_key) DO UPDATE SET occupants=1
      WHERE public.person_name_occupancy.occupants=0
      RETURNING occupants INTO reserved;
      IF reserved IS NULL THEN
        RAISE EXCEPTION 'A % with this name already exists. Please verify the existing record or use a distinct, verified full name.',noun
          USING ERRCODE='23505', CONSTRAINT=TG_TABLE_NAME||'_future_name_unique';
      END IF;
    ELSE
      -- Legacy edits stay unrestricted, but their current names remain reserved.
      INSERT INTO public.person_name_occupancy(record_group,name_key,occupants)
      VALUES(TG_TABLE_NAME,new_key,1)
      ON CONFLICT(record_group,name_key) DO UPDATE SET occupants=public.person_name_occupancy.occupants+1;
    END IF;
  END IF;
  IF TG_OP<>'INSERT' THEN
    UPDATE public.person_name_occupancy SET occupants=occupants-1
    WHERE record_group=TG_TABLE_NAME AND name_key=old_key AND occupants>0;
    IF NOT FOUND THEN RAISE EXCEPTION 'Name register needs administrator review; no records were changed'; END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER future_student_name_guard BEFORE INSERT OR UPDATE OR DELETE ON public.students
FOR EACH ROW EXECUTE FUNCTION public.guard_future_person_name();
CREATE TRIGGER future_teacher_name_guard BEFORE INSERT OR UPDATE OR DELETE ON public.teachers
FOR EACH ROW EXECUTE FUNCTION public.guard_future_person_name();
REVOKE ALL ON FUNCTION public.person_name_key(text),public.guard_future_person_name() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
