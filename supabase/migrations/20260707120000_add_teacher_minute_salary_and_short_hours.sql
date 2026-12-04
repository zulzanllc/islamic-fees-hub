ALTER TABLE public.teachers
ADD COLUMN IF NOT EXISTS per_minute_salary numeric NOT NULL DEFAULT 0;

ALTER TABLE public.teacher_salaries
ADD COLUMN IF NOT EXISTS short_minutes numeric NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS attendance_deduction numeric NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.teacher_short_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  month text NOT NULL,
  short_minutes numeric NOT NULL DEFAULT 0,
  deduction_amount numeric NOT NULL DEFAULT 0,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(teacher_id, month)
);

ALTER TABLE public.teacher_short_hours ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view teacher short hours with teacher permission" ON public.teacher_short_hours;
DROP POLICY IF EXISTS "Users can insert teacher short hours with salary permission" ON public.teacher_short_hours;
DROP POLICY IF EXISTS "Users can update teacher short hours with salary permission" ON public.teacher_short_hours;
DROP POLICY IF EXISTS "Users can delete teacher short hours with salary permission" ON public.teacher_short_hours;

CREATE POLICY "Users can view teacher short hours with teacher permission"
ON public.teacher_short_hours
FOR SELECT
USING (public.has_permission(auth.uid(), 'view_teachers'));

CREATE POLICY "Users can insert teacher short hours with salary permission"
ON public.teacher_short_hours
FOR INSERT
WITH CHECK (public.has_permission(auth.uid(), 'edit_salaries'));

CREATE POLICY "Users can update teacher short hours with salary permission"
ON public.teacher_short_hours
FOR UPDATE
USING (public.has_permission(auth.uid(), 'edit_salaries'))
WITH CHECK (public.has_permission(auth.uid(), 'edit_salaries'));

CREATE POLICY "Users can delete teacher short hours with salary permission"
ON public.teacher_short_hours
FOR DELETE
USING (public.has_permission(auth.uid(), 'edit_salaries'));
