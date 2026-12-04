DROP POLICY IF EXISTS "Users can update own student payment submissions"
ON public.student_payment_submissions;

CREATE POLICY "Users can update own student payment submissions"
ON public.student_payment_submissions
FOR UPDATE
USING (
  public.has_permission(auth.uid(), 'collect_fees')
  AND (submitted_by = auth.uid() OR collected_by = auth.uid())
)
WITH CHECK (
  public.has_permission(auth.uid(), 'collect_fees')
  AND (submitted_by = auth.uid() OR collected_by = auth.uid())
);
