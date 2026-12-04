export type ReportLanguage = "en" | "ar" | "bilingual";
export interface ReportSubject {
    id: string;
    name_en: string;
    name_ar: string;
    maximum: number;
    pass_percent: number;
    required: boolean;
}
export interface GradeBand {
    minimum: number;
    label_en: string;
    label_ar: string;
}
export interface ReportConfig {
    class_en?: string;
    class_ar?: string;
    school_en: string;
    school_ar: string;
    template: "standard" | "compact" | "bilingual";
    language: ReportLanguage;
    overall_pass: number;
    require_subject_pass: boolean;
    absence: "zero" | "incomplete";
    numerals: "western" | "arabic";
    grades: GradeBand[];
    subjects: ReportSubject[];
}
export interface ReportMark {
    subject_id: string;
    status: "entered" | "missing" | "absent" | "exempt";
    obtained: number | null;
}
export interface ReportStudent {
    id: string;
    student_id: string;
    code: string;
    name_en: string;
    name_ar: string;
    guardian_en: string;
    guardian_ar: string;
    marks: ReportMark[];
}
export interface ReportResult {
    obtained: number;
    maximum: number;
    percentage: number | null;
    grade_en: string;
    grade_ar: string;
    result: "incomplete" | "pass" | "fail";
}
export interface ReportPayload {
    school_en: string;
    school_ar: string;
    exam_en: string;
    exam_ar: string;
    year: string;
    class_name: string;
    config: ReportConfig;
    student: ReportStudent;
    result: ReportResult;
    issue?: number;
    published_at?: string;
}
export interface ExamClass {
    id: string;
    exam_id: string;
    class_id: string;
    class_name: string;
    config: ReportConfig;
    status: "draft" | "published";
    revision: number;
}
export const defaultConfig: ReportConfig = {
    school_en: "Madrasa Darul Quran Education System", school_ar: "مدرسة دار القرآن",
    template: "standard", language: "bilingual", overall_pass: 40, require_subject_pass: true,
    absence: "zero", numerals: "western",
    grades: [{ minimum: 80, label_en: "A", label_ar: "ممتاز" }, { minimum: 70, label_en: "B", label_ar: "جيد جداً" }, { minimum: 60, label_en: "C", label_ar: "جيد" }, { minimum: 40, label_en: "D", label_ar: "مقبول" }, { minimum: 0, label_en: "F", label_ar: "ضعيف" }],
    subjects: [],
};
// Preview only. Publication always uses the database's authoritative calculation.
export function calculateReport(config: ReportConfig, marks: ReportMark[]): ReportResult {
    let obtained = 0, maximum = 0;
    let incomplete = false, subjectFailed = false;
    for (const subject of config.subjects) {
        const mark = marks.find(item => item.subject_id === subject.id);
        if (mark?.status === "exempt")
            continue;
        maximum += Number(subject.maximum);
        if (!mark || mark.status === "missing" || (mark.status === "absent" && config.absence === "incomplete"))
            incomplete = true;
        const score = mark?.status === "entered" ? Number(mark.obtained) : 0;
        if (!Number.isFinite(score) || score < 0 || score > subject.maximum || (mark?.status === "entered" && mark.obtained === null))
            incomplete = true;
        obtained += Number.isFinite(score) ? score : 0;
        if (subject.required && score * 100 < subject.maximum * subject.pass_percent)
            subjectFailed = true;
    }
    const percentage = maximum > 0 ? obtained / maximum * 100 : null;
    incomplete ||= percentage === null || config.subjects.length === 0;
    const grade = [...config.grades].sort((a, b) => b.minimum - a.minimum).find(band => percentage !== null && percentage >= band.minimum);
    return {
        obtained, maximum, percentage, grade_en: incomplete ? "—" : grade?.label_en ?? "—", grade_ar: incomplete ? "—" : grade?.label_ar ?? "—", result: incomplete ? "incomplete" : percentage! >= config.overall_pass && (!config.require_subject_pass || !subjectFailed) ? "pass" : "fail"
    };
}
