# Report Cards installation and operation

The module uses dedicated `rc_` tables plus four default-false report permission columns on `user_permissions`. Configuration groups subjects, grading bands and controlled template settings in validated JSON. Each exam copies that configuration, and each issued card stores a full versioned snapshot. This is a smaller schema than separate subject/grade/template version tables, with the same snapshot protection.

## Install

1. Take a restorable database backup, including schema, functions, permissions and data. Verify installation against your Supabase clone first.
2. Run the complete `supabase/migrations/20261118120000_report_cards.sql` in SQL Editor once. It is one transaction with a five-second lock timeout. If it fails, resolve the reported prerequisite or conflict before retrying the complete script. It expects the existing portal's students, classes, roles and permissions tables and student enrollment/leaving fields.
3. Run `supabase/migrations/20261118150000_report_cards_class_first.sql` after the original migration. If the original installation has already succeeded, run only this follow-up migration. It adds two report-specific functions for class previews and automatic progress reports. Deploy the updated frontend after installation. No new Edge Function is required. Existing user creation/access functions continue to manage the original portal profiles. Report permissions are assigned separately through the authenticated, admin-only report RPC from Role Management.
4. Sign out/in or use Reload Access. Administrators can open Report Cards immediately. Other users require explicit report permissions in Role Management → Report Card Permissions. Editing, publishing and managing settings also grant viewing access. An administrator retains full access regardless of those checkboxes.
5. Pilot a single class and check names, subject marks, totals, Arabic wording, the printed PDF and permission behavior before wider use.

## Set up an exam

### Class-first progress reports (default)

Select a class to immediately see its currently active, enrolled students. This read-only preview does not create a report. If subjects have not been configured, click Configure Class Subjects, add subjects and grading, and save. Return to Marks & Results and click Start / Continue This Month's Report. The server assigns a calendar year and bilingual `Progress Report — YYYY-MM` title automatically using Pakistan time. No year or exam selection is required.

Each class has one automatic progress report per month. Repeated starts resume that month's existing roster and marks, including published versions, without overwriting them. A new month creates a separate report. Each new class report snapshots its own current students, even when another class started its report earlier in the month. Once created, the saved roster remains fixed. Use Saved report to reopen older records, or choose the optional year/exam controls to create additional reports for the same month.

### Explicit academic year and exam (optional)

Check Choose year and exam (optional) to use the original exam workflow below.

1. Open Report Cards → Configuration. Add an academic year, then an exam with English/Arabic names and a date inside the year.
2. Select a class above. Add subjects or select subjects already saved for other classes. Configure maximum marks, subject pass thresholds, compulsory subjects, grading bands, overall pass percentage and absence handling. Example grading bands are presented for explicit review; nothing is seeded as your institution's approved grading policy.
3. Set English/Arabic school and optional class display names. Choose standard portrait, compact landscape or stacked-heading bilingual portrait, output numeral style, and required publication language. Save Class Configuration.
4. Select the year/exam/class and click Prepare Class Roster. Initial students match the current class name and the exam date's enrollment/leaving conditions. The existing portal stores a current class name, not class transfer history. Historical exams require an administrator to verify this roster against historical enrollment evidence. Do not assume the module can reconstruct old transfers.
5. Fill in each student's English/Arabic name and guardian names. Existing student names initially populate English report fields and may need translation or transliteration. These report profiles are separate from the original student records. The profiles are reused when creating future exam rosters.
6. Choose Marks, Absent or Exempt for each subject and enter obtained marks. Missing marks prevent publication. Exempt subjects are excluded from total maximum marks. A student exempt from every subject remains incomplete.
7. Save Draft. Saving is explicit. Unsaved changes are marked and browser reload/selector changes warn about discarding them. Reload resolves concurrent-edit conflicts; review saved data before retrying uncertain responses.
8. Preview the report in English, Arabic or both. Publish Class Results when reviewed. Arabic publication/export requires Arabic student names, exam/school/subject titles and grade translations. Guardian translations and optional class display names are institution-managed.
9. Download Student PDF or Download Class PDF. Print opens the generated PDF in a browser tab; use the viewer's Print control. Allow popups. Large reports can occupy multiple pages; a new student starts on a new page. Font files must be served successfully by the host.

## Calculation and corrections

Percentages use total obtained / total included maximum × 100, with two-decimal display. Grade band minima are inclusive and comparisons occur before display rounding. A compulsory subject can fail the result despite a passing overall percentage. Absent means zero or blocks publication according to configuration. Unentered marks are never silently converted to zero.

PostgreSQL calculates issued results inside the publication transaction. The frontend calculation is a draft preview. Maximums must be positive, marks cannot exceed maximums, and marks accept at most two decimal places. Different editors use revision checks to prevent lost updates. A whole class publishes atomically.

For corrections, enter a reason and select Reopen for Correction. Previously issued cards remain immutable. Save and publish a new issue. The preview version selector retains earlier issues. You can apply updated class defaults to a draft explicitly; the server rejects removal of marked subjects or a maximum below existing marks. New subjects must be completed before publishing. Original issued snapshots retain their own subjects and grading rules.

## Security and backup

RLS protects report reads. Ordinary authenticated clients have no direct write access to report tables. Permission-checked SQL RPCs perform changes and log audit details. No service key is used in the browser. Report permissions cover all classes in this initial release; class-scoped assignments are not part of the current access model.

The existing weekly Google Sheets backup lists selected portal tables and does not cover these report tables. Use a complete database backup for restoration. Administrators can additionally download a Report Data Backup JSON from Configuration. That export includes all report tables and is a supplementary data snapshot. It depends on the existing student/class/user IDs and is not a standalone full database restore. Store it securely. No report PDF files or signatures are stored in Supabase Storage in this release; PDFs are generated on demand from snapshots.

## Revert

For an application rollback, restore only this module's frontend integration changes from your reviewed deployment version. Preserve other local changes. Keep the report schema and issued history for review/export.

To stop all report table/RPC access immediately while retaining data, run `docs/rollback/report-cards-disable.sql`, then deploy the frontend rollback. This only revokes access to new report objects. Other portal permissions and modules retain their grants. To restore module access, run `docs/rollback/report-cards-enable.sql` and deploy the Report Cards frontend again. These scripts retain all report data and the four permission settings. Do not rerun the installation migration for re-enablement.

The optional scripts do not delete tables, revoke existing portal table grants, reset integration switches, or migrate historical fees/payroll. A full removal of report schema should be separately reviewed after exporting issued academic history.

Classes referenced by report configurations or exam history cannot be deleted through class management until those dependencies are reviewed. This protects the academic relationship and is an intentional new restriction. Student deletion retains issued report snapshots and detaches the student reference.

## Verification

Database tests run with isolated PGlite fixtures using the actual migration. They cover roster preparation/retries, invalid marks, stale revisions, publication snapshots, correction versions, RLS, and permissions. UI tests cover setup failure, mark saving, read-only accounts and published PDF payloads. PDF tests use the real embedded Amiri font. Synthetic English/Arabic/bilingual PDFs were rendered and visually inspected locally. Existing portal regression suites and production build should pass before deploying.
