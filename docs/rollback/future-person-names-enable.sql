BEGIN;
SET LOCAL lock_timeout='5s';
LOCK TABLE public.students,public.teachers IN SHARE ROW EXCLUSIVE MODE;
UPDATE public.person_name_occupancy SET occupants=0;
INSERT INTO public.person_name_occupancy(record_group,name_key,occupants)
SELECT 'students',public.person_name_key(name),count(*) FROM public.students GROUP BY public.person_name_key(name)
UNION ALL
SELECT 'teachers',public.person_name_key(name),count(*) FROM public.teachers GROUP BY public.person_name_key(name)
ON CONFLICT(record_group,name_key) DO UPDATE SET occupants=excluded.occupants;
CREATE TRIGGER future_student_name_guard BEFORE INSERT OR UPDATE OR DELETE ON public.students
FOR EACH ROW EXECUTE FUNCTION public.guard_future_person_name();
CREATE TRIGGER future_teacher_name_guard BEFORE INSERT OR UPDATE OR DELETE ON public.teachers
FOR EACH ROW EXECUTE FUNCTION public.guard_future_person_name();
COMMIT;
