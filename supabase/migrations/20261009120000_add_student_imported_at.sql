ALTER TABLE public.students
ADD COLUMN IF NOT EXISTS imported_at timestamptz;

COMMENT ON COLUMN public.students.imported_at IS
'CSV import timestamp. NULL means the import date was not recorded or the student was created manually.';
