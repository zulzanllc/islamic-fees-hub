import { supabase } from "@/integrations/supabase/client";
import type { ExamClass, ReportConfig, ReportPayload, ReportStudent } from "./types";
// Generated portal types are updated after the migration is installed.
const db = supabase as any;
async function readAll<T>(makeQuery: () => any): Promise<T[]> {
    const result: T[] = [];
    const pageSize = 500;
    for (let offset = 0;; offset += pageSize) {
        const page = await unwrap<T[]>(makeQuery().range(offset, offset + pageSize - 1));
        result.push(...page);
        if (page.length < pageSize)
            return result;
    }
}
async function unwrap<T>(query: PromiseLike<{
    data: T;
    error: {
        message: string;
    } | null;
}>): Promise<T> {
    const { data, error } = await query;
    if (error)
        throw new Error(error.message);
    return data;
}
export interface ReportExam {
    id: string;
    name_en: string;
    name_ar: string;
    exam_date: string;
    academic_year_id: string;
}
export interface ReportYear {
    id: string;
    name: string;
    starts_on: string;
    ends_on: string;
}
export interface ClassProfile {
    class_id: string;
    config: ReportConfig;
    revision: number;
}
export interface IssuedCard {
    id: string;
    exam_student_id: string;
    issue: number;
    payload: ReportPayload;
    published_at: string;
}
export async function loadReportData() {
    const [years, exams, profiles, sessions] = await Promise.all([
        unwrap<ReportYear[]>(db.from("rc_academic_years").select("*").order("starts_on", { ascending: false })),
        unwrap<ReportExam[]>(db.from("rc_exams").select("*").order("exam_date", { ascending: false })),
        unwrap<ClassProfile[]>(db.from("rc_class_profiles").select("*")),
        unwrap<ExamClass[]>(db.from("rc_exam_classes").select("*")),
    ]);
    return {
        years, exams, profiles, sessions
    };
}
export async function loadRoster(id: string) {
    const [students, marks] = await Promise.all([
        readAll<ReportStudent>(() => db.from("rc_exam_students").select("*").eq("exam_class_id", id).order("id")),
        readAll<{
            exam_student_id: string;
            subject_id: string;
            status: ReportStudent["marks"][number]["status"];
            obtained: number | null;
        }>(() => db.from("rc_marks").select("*").eq("exam_class_id", id).order("exam_student_id").order("subject_id")),
    ]);
    const cards: IssuedCard[] = [];
    for (let offset = 0; offset < students.length; offset += 100) {
        cards.push(...await readAll<IssuedCard>(() => db.from("rc_report_cards").select("*").in("exam_student_id", students.slice(offset, offset + 100).map(student => student.id)).order("issue", { ascending: false }).order("id")));
    }
    return { students: students.sort((a, b) => a.name_en.localeCompare(b.name_en)).map(student => ({ ...student, marks: marks.filter(mark => mark.exam_student_id === student.id).map(mark => ({ ...mark, obtained: mark.obtained === null ? null : Number(mark.obtained) })) })), cards };
}
export function manageReport(action: string, input: Record<string, unknown>) {
    return unwrap<{
        id: string;
    }>(db.rpc("rc_manage", { action, input }));
}
export function backupReports() {
    return unwrap<Record<string, unknown>>(db.rpc("rc_backup_snapshot"));
}
export function loadClassStudents(classId: string) {
    return unwrap<ReportStudent[]>(db.rpc("rc_class_students", { selected_class: classId }));
}
export function startClassReport(classId: string) {
    return unwrap<{ id: string; exam_id: string; academic_year_id: string }>(
        db.rpc("rc_start_class_report", { selected_class: classId })
    );
}
