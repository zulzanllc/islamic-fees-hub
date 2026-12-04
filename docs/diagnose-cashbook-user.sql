-- Read-only: run in Supabase SQL Editor. Does not change the account or records.
SELECT u.email, r.role, p.can_manage_cashbook, p.can_manage_roles,
       p.can_view_students, p.can_edit_students, p.can_edit_fees,
       p.can_view_teachers, p.can_edit_teachers, p.can_edit_salaries
FROM auth.users u
LEFT JOIN public.user_roles r ON r.user_id = u.id
LEFT JOIN public.user_permissions p ON p.user_id = u.id
WHERE lower(u.email) = 'shahrukh.rehman@zulzan.com';

-- Cashbook-only: role = user; can_manage_cashbook = true; other flags = false.
