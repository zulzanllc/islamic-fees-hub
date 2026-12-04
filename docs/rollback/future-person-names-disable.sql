BEGIN;
SET LOCAL lock_timeout='5s';
DROP TRIGGER IF EXISTS future_student_name_guard ON public.students;
DROP TRIGGER IF EXISTS future_teacher_name_guard ON public.teachers;
COMMIT;
