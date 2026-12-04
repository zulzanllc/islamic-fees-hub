# Cashbook-only Role: Complete Deployment Guide

This profile grants full Cash Book operations (entries, customers, reports,
export, categories, payment modes, and Cash Book settings). It does not grant
student, teacher, salary, fee, role-management, or log access. Existing admins
retain Cash Book access. This is not a read-only Cash Book role.

## 1. Back Up the Current Configuration

Download the deployed `create-user` and `update-user-access` functions from the
Supabase dashboard before replacing their code. Keep your normal database
backup. Do not delete users, Cash Book records, or existing finance tables.

## 2. Run the Database Migration FIRST

Open the existing Darul Quran Supabase project, then SQL Editor -> New query.
Run the complete contents of:

`supabase/migrations/20261015120000_add_cashbook_only_access.sql`

The earlier Cash Book migration (`20261014120000_create_isolated_cashbook.sql`)
must already be installed. Do not rerun that original CREATE TABLE migration if
Cash Book is already working. If the prerequisite is missing, this new migration
stops without committing changes.

The new migration adds `can_manage_cashbook` to `user_permissions`, defaulting to
false. It updates only Cash Book access policies, adds one Cash Book permission
helper, and blocks Cashbook-only users from the otherwise shared class directory.
It does not change the existing `has_permission` function, any fee/salary logic,
or existing users' access assignments. No change to the `app_role` enum is needed.

## 3. Update BOTH Edge Functions

For each existing function:

1. Supabase Dashboard -> Edge Functions -> select the function -> Code.
2. Open its `index.ts`.
3. Replace the ENTIRE file with the matching local file listed below.
4. Click Deploy updates and wait for success.

| Existing Function | Complete Local Source |
| --- | --- |
| `create-user` | `supabase/functions/create-user/index.ts` |
| `update-user-access` | `supabase/functions/update-user-access/index.ts` |

Do not create duplicate functions, deploy all functions, or add client-side
service-role keys. The functions continue to validate the caller with
`auth.getUser(token)` and require an admin role before changing any user.
The upsert retains `onConflict: "user_id"` to handle the signup trigger safely.

Run the SQL first: both updated functions write the new permission column.
New Cashbook-only users keep database role `user`, with all student/teacher/admin
flags false and only `can_manage_cashbook` true. Updating an existing user resets
the role to `user` and replaces its module permissions. Switching away from this
profile clears its dedicated Cash Book permission.

### Function Configuration

The repository uses `verify_jwt = false` for these two functions because the
handler validates the bearer token and the caller's admin role itself. If your
existing dashboard settings already work, keep them. If deployment/invocation
fails with a gateway `Invalid JWT` before the handler runs, compare the settings
with `supabase/config.toml`. Only these provided authenticated handlers should
use this configuration; do not remove their internal token/admin checks.

## 4. Publish the Updated Portal

The portal UI must also be rebuilt/deployed; Edge Function changes alone cannot
add a dropdown option or grant frontend route access. Run your normal deployment
using the updated project. For local use, the Vite dev server reloads the edits.

## 5. Assign the Profile

Sign in as your existing administrator and open Role Management.

- New user: enter email/password, choose Cashbook only, and select Add User.
- Existing user: select Cashbook only in that user's Change Access dropdown.

Do not recreate an existing account. Have the affected user sign out, then sign
in again. They should land on `/cash-book`, see only Cash Book and Sign Out in
the sidebar, and be able to use the Cash Book workflows.

## 6. Verify Access

- Existing admin still sees all its original modules and Cash Book.
- Cashbook-only user can create/edit/delete Cash Book entries and customers.
- Cashbook-only user cannot open `/students`, `/payments`, `/submit-payment`,
  `/teachers`, `/pending-salaries`, `/roles`, or `/logs` by entering their URLs.
- Existing student-only and teacher-only users still have their original access,
  and do not gain Cash Book access.

You can inspect the new assignment with this read-only SQL (replace the email):

```sql
SELECT u.email, r.role, p.can_manage_cashbook, p.can_manage_roles,
       p.can_view_students, p.can_edit_students, p.can_edit_fees,
       p.can_view_teachers, p.can_edit_teachers, p.can_edit_salaries
FROM auth.users u
LEFT JOIN public.user_roles r ON r.user_id = u.id
LEFT JOIN public.user_permissions p ON p.user_id = u.id
WHERE lower(u.email) = lower('cashbook-user@example.com');
```

Expected: `role = user`, `can_manage_cashbook = true`, and all other permission
flags listed above false. Test RLS with the user's session, not a service-role
key, because service-role requests bypass RLS.

## Troubleshooting

- Option absent: deploy/reload the updated portal build.
- Invalid access level: redeploy the COMPLETE matching Edge Function file.
- Missing `can_manage_cashbook` column: run the new migration first.
- Cash Book permission denied or empty settings: confirm the new Cash Book RLS
  policies are installed, check the assignment, then sign out and back in.
- Old modules still visible: check both `user_roles` and `user_permissions` with
  the query above; updating the profile must succeed before the user signs in.

No live database or function deployment is performed by the local code changes.
