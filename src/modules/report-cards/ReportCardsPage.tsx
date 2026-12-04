import { formatPortalDate } from "@/lib/formatDate";
import { DateInput } from "@/components/DateInput";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useClasses } from "@/hooks/useClasses";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { backupReports, loadClassStudents, loadReportData, loadRoster, manageReport, startClassReport } from "./repository";
import { calculateReport, defaultConfig, type ReportConfig, type ReportLanguage, type ReportPayload, type ReportStudent, type ReportMark, type ReportSubject } from "./types";
import { bilingual, createReportPdf, label, reportNumber } from "./output";
const selectClass = "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
function Field({ title, children }: {
    title: string;
    children: React.ReactNode;
}) {
    return <label className="block space-y-1 text-sm">
    <span>{title}</span>{children}</label>;
}
export default function ReportCardsPage() {
    const { permissions, isAdmin, user } = useAuth();
    const canEdit = isAdmin || permissions.canEditReportCards;
    const canPublish = isAdmin || permissions.canPublishReportCards;
    const canConfigure = isAdmin || permissions.canManageReportSettings;
    const queryClient = useQueryClient();
    const { classes } = useClasses();
    const [yearId, setYearId] = useState("");
    const [examId, setExamId] = useState("");
    const [classId, setClassId] = useState("");
    const [advanced, setAdvanced] = useState(false);
    const [tab, setTab] = useState("results");
    const [language, setLanguage] = useState<ReportLanguage>("bilingual");
    const [students, setStudents] = useState<ReportStudent[]>([]);
    const [dirty, setDirty] = useState(false);
    const [settingsDirty, setSettingsDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);
    const [selectedStudent, setSelectedStudent] = useState("");
    const [issue, setIssue] = useState("latest");
    const [publishConfirm, setPublishConfirm] = useState(false);
    const [reason, setReason] = useState("");
    const dataQuery = useQuery({ queryKey: ["report-cards", user?.id], queryFn: loadReportData, refetchOnWindowFocus: false });
    const data = dataQuery.data;
    const session = data?.sessions.find(item => item.exam_id === examId && item.class_id === classId);
    const classStudentsQuery = useQuery({
        queryKey: ["report-class-students", user?.id, classId],
        queryFn: () => loadClassStudents(classId),
        enabled: Boolean(classId) && !advanced && !session,
        refetchOnWindowFocus: false,
    });
    const savedReports = data?.sessions.filter(item => item.class_id === classId)
        .map(item => ({ session: item, exam: data.exams.find(exam => exam.id === item.exam_id) }))
        .sort((a, b) => (b.exam?.exam_date ?? "").localeCompare(a.exam?.exam_date ?? "")) ?? [];
    const rosterQuery = useQuery({
        queryKey: ["report-roster", user?.id, session?.id], queryFn: () => loadRoster(session!.id), enabled: Boolean(session), refetchOnWindowFocus: false
    });
    useEffect(() => {
        setStudents(rosterQuery.data?.students ?? []);
        setDirty(false);
        setIssue("latest");
    }, [rosterQuery.data, session?.id]);
    useEffect(() => {
        if (!dirty && !settingsDirty)
            return;
        const prevent = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", prevent);
        return () => window.removeEventListener("beforeunload", prevent);
    }, [dirty, settingsDirty]);
    const choose = (change: () => void) => {
        if ((dirty || settingsDirty) && !window.confirm("Discard unsaved report changes?"))
            return;
        setDirty(false);
        setSettingsDirty(false);
        setStudents([]);
        setSelectedStudent("");
        change();
    };
    async function perform(task: () => Promise<unknown>, message: string) {
        if (lock.current)
            return;
        lock.current = true;
        setBusy(true);
        try {
            await task();
            await queryClient.invalidateQueries({ queryKey: ["report-cards", user?.id] });
            await queryClient.invalidateQueries({ queryKey: ["report-roster", user?.id] });
            toast.success(message);
        }
        catch (error) {
            toast.error(error instanceof Error ? error.message : "Report operation failed");
        }
        finally {
            lock.current = false;
            setBusy(false);
        }
    }
    function updateStudent(id: string, change: Partial<ReportStudent>) {
        setStudents(current => current.map(student => student.id === id ? { ...student, ...change } : student));
        setDirty(true);
    }
    function updateMark(student: ReportStudent, subjectId: string, status: ReportStudent["marks"][number]["status"], obtained: number | null) {
        updateStudent(student.id, { marks: [...student.marks.filter(mark => mark.subject_id !== subjectId), { subject_id: subjectId, status, obtained }] });
    }
    const exam = data?.exams.find(item => item.id === examId);
    const year = data?.years.find(item => item.id === exam?.academic_year_id);
    const cards = useMemo<ReportPayload[]>(() => {
        if (!session || !exam || !year)
            return [];
        return students.map(student => ({
            school_en: session.config.school_en, school_ar: session.config.school_ar, exam_en: exam.name_en, exam_ar: exam.name_ar, year: year.name, class_name: session.class_name, config: session.config, student, result: calculateReport(session.config, student.marks)
        }));
    }, [session, exam, year, students]);
    const visibleStudent = selectedStudent || students[0]?.id;
    const history = rosterQuery.data?.cards.filter(card => card.exam_student_id === visibleStudent) ?? [];
    const preview = issue === "draft" ? cards.find(card => card.student.id === visibleStudent)
        : (issue === "latest" ? history[0]?.payload : history.find(card => card.id === issue)?.payload) ?? cards.find(card => card.student.id === visibleStudent);
    const batch = session?.status === "published" ? students.map(student => rosterQuery.data?.cards.find(card => card.exam_student_id === student.id)?.payload).filter((card): card is ReportPayload => Boolean(card)) : cards;
    async function output(selected: ReportPayload[], print = false) {
        if (lock.current)
            return;
        const popup = print ? window.open("", "_blank") : null;
        if (print && !popup) {
            toast.error("Allow popups to print report cards");
            return;
        }
        lock.current = true;
        setBusy(true);
        try {
            const pdf = await createReportPdf(selected, language);
            if (popup) {
                const url = URL.createObjectURL(pdf.output("blob"));
                popup.location.href = url;
                // Keep the document available for the browser PDF viewer's Print control.
                setTimeout(() => URL.revokeObjectURL(url), 300000);
            }
            else
                pdf.save(`report-cards-${examId.slice(0, 8)}-${language}.pdf`);
        }
        catch (error) {
            popup?.close();
            toast.error(error instanceof Error ? error.message : "Could not generate PDF");
        }
        finally {
            lock.current = false;
            setBusy(false);
        }
    }
    if (dataQuery.isPending)
        return <p className="p-6">Loading Report Cards…</p>;
    if (dataQuery.error)
        return <Card>
        <CardHeader>
        <CardTitle>Report Cards setup</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
        <p role="alert">{dataQuery.error.message}</p>
        <p>Ask an administrator to apply the Report Cards migration if setup is incomplete.</p>
        <Button onClick={() => void dataQuery.refetch()}>Reload</Button>
        </CardContent>
        </Card>;
    return <div className="space-y-6">
    <div>
    <h1 className="text-2xl font-bold">Report Cards</h1>
    <p className="text-muted-foreground">Class exams, marks and English / Arabic reports</p>
    </div>
    <fieldset disabled={busy} className="flex flex-wrap gap-4">
      <Field title="Class">
        <select className={selectClass} value={classId} onChange={event => choose(() => {
            setClassId(event.target.value);
            if (!advanced) { setYearId(""); setExamId(""); }
        })}>
          <option value="">Select class</option>{classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
      {!advanced && savedReports.length > 0 && <Field title="Saved report (optional)">
        <select className={selectClass} value={examId} onChange={event => choose(() => {
            const selected = data?.exams.find(item => item.id === event.target.value);
            setExamId(selected?.id ?? ""); setYearId(selected?.academic_year_id ?? "");
        })}>
          <option value="">Current students / start report</option>
          {savedReports.map(item => <option key={item.session.id} value={item.session.exam_id}>{item.exam?.name_en} · {item.session.status}</option>)}
        </select>
      </Field>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={advanced} onChange={event => choose(() => {
        setAdvanced(event.target.checked); setYearId(""); setExamId("");
      })}/>Choose year and exam (optional)</label>
      {advanced && <>
      <Field title="Academic Year">
    <select className={selectClass} value={yearId} onChange={event => choose(() => {
        setYearId(event.target.value);
        setExamId("");
    })}>
    <option value="">Select year</option>{data?.years.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
    </Field>
      <Field title="Exam">
    <select className={selectClass} value={examId} onChange={event => choose(() => setExamId(event.target.value))}>
    <option value="">Select exam</option>{data?.exams.filter(item => item.academic_year_id === yearId).map(item => <option key={item.id} value={item.id}>{item.name_en}</option>)}</select>
    </Field>
      </>}
    </fieldset>
    <Tabs value={tab} onValueChange={next => {
        if (settingsDirty && !window.confirm("Discard unsaved class configuration?"))
            return;
        setSettingsDirty(false);
        setTab(next);
    }}>
      <TabsList>
    <TabsTrigger value="results">Marks & Results</TabsTrigger>
    <TabsTrigger value="preview">Report Preview</TabsTrigger>{canConfigure && <TabsTrigger value="settings" disabled={dirty}>Configuration</TabsTrigger>}</TabsList>
      <TabsContent value="results" className="space-y-4">
        {!session && !advanced && <Card>
          <CardContent className="space-y-4 pt-6">
            {!classId ? <p>Select a class to load its students.</p> : <>
              {classStudentsQuery.isFetching && <p>Loading class students…</p>}
              {classStudentsQuery.error && <div role="alert" className="space-y-2"><p>{classStudentsQuery.error.message}</p><p>Apply the class-first Report Cards update if this function is missing.</p><Button variant="outline" onClick={() => void classStudentsQuery.refetch()}>Reload Students</Button></div>}
              {classStudentsQuery.data && <>
                <p className="font-medium">{classStudentsQuery.data.length} students in this class</p>
                <div className="overflow-x-auto rounded border"><table className="w-full text-sm"><thead className="bg-muted"><tr><th className="p-3 text-left">Code</th><th className="p-3 text-left">Student</th><th className="p-3 text-left">Guardian</th></tr></thead><tbody>
                  {classStudentsQuery.data.map(student => <tr key={student.id} className="border-t"><td className="p-3">{student.code}</td><td className="p-3" dir="auto">{bilingual(student.name_en, student.name_ar, "bilingual")}</td><td className="p-3" dir="auto">{bilingual(student.guardian_en, student.guardian_ar, "bilingual")}</td></tr>)}
                  {!classStudentsQuery.data.length && <tr><td className="p-4" colSpan={3}>No active enrolled students in this class.</td></tr>}
                </tbody></table></div>
              </>}
              {!data?.profiles.some(item => item.class_id === classId) ? <div className="space-y-2"><p>Set up this class's subjects and grading before entering marks.</p>{canConfigure && <Button onClick={() => setTab("settings")}>Configure Class Subjects</Button>}</div>
                : canEdit && <><Button disabled={busy || classStudentsQuery.isPending || Boolean(classStudentsQuery.error) || !classStudentsQuery.data?.length} onClick={() => void perform(async () => {
                    const report = await startClassReport(classId);
                    setYearId(report.academic_year_id); setExamId(report.exam_id);
                }, "Class report ready")}>Start / Continue This Month's Report</Button><p className="text-sm text-muted-foreground">The report date and title are assigned automatically. An existing report for this month is reopened for viewing without replacing saved marks. Use the optional exam controls for other reporting periods.</p></>}
            </>}
          </CardContent>
        </Card>}
        {!session && advanced && <Card>
        <CardContent className="space-y-3 pt-6">
        <p>Select an exam and class. The exam roster uses the class assigned to students today, filtered by enrollment and leaving dates. Review it for historical transfers.</p>{canEdit && <Button disabled={busy || !examId || !classId || !data?.profiles.some(item => item.class_id === classId)} onClick={() => void perform(() => manageReport("prepare", { exam_id: examId, class_id: classId }), "Exam roster prepared")}>Prepare Class Roster</Button>}<p className="text-sm text-muted-foreground">Save the class configuration before preparing its first exam.</p>
        </CardContent>
        </Card>}
        {session && <>
          <div className="flex flex-wrap items-center gap-3">
        <span className="rounded border px-3 py-1 text-sm">{session.status === "published" ? "Published" : "Draft"} · {students.length} students · Revision {session.revision}</span>
            <Button variant="outline" disabled={busy} onClick={() => choose(() => {
            void dataQuery.refetch();
            void rosterQuery.refetch();
        })}>Reload</Button>
            {canEdit && session.status === "draft" && <Button disabled={busy || !dirty} onClick={() => void perform(async () => {
            await manageReport("save", { id: session.id, revision: session.revision, students });
            setDirty(false);
        }, "Draft saved")}>Save Draft</Button>}
            {canPublish && session.status === "draft" && <Button disabled={busy || dirty || !students.length} onClick={() => setPublishConfirm(true)}>Publish Class Results</Button>}
            {canConfigure && session.status === "draft" && <Button variant="outline" disabled={busy || dirty} onClick={() => {
            if (window.confirm("Copy the current class subjects, template and grading rules into this draft exam? Existing marks must remain compatible."))
                void perform(() => manageReport("refresh_config", { id: session.id, revision: session.revision }), "Exam configuration updated");
        }}>Apply Updated Class Defaults</Button>}
            {dirty && <span className="text-sm text-amber-700">Unsaved changes</span>}
          </div>
          {rosterQuery.isPending ? <p>Loading roster…</p> : rosterQuery.error ? <p role="alert">{rosterQuery.error.message}</p> : <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
            <thead className="bg-muted">
            <tr>
            <th className="min-w-60 p-3 text-left">Student / bilingual names</th>{session.config.subjects.map(subject => <th key={subject.id} className="min-w-40 p-3">{subject.name_en}<div lang="ar" dir="rtl">{subject.name_ar}</div>
                <span className="font-normal">Maximum {subject.maximum}</span>
                </th>)}<th className="min-w-36 p-3">Result</th>
            </tr>
            </thead>
            <tbody>
            {students.map(student => {
                    const result = calculateReport(session.config, student.marks);
                    return <tr key={student.id} className="border-t">
                    <td className="space-y-2 p-3">
                    <p className="font-mono text-xs">{student.code}</p>
                    <fieldset disabled={!canEdit || session.status !== "draft" || busy} className="space-y-2">
                <Input aria-label={`English name ${student.code}`} value={student.name_en} onChange={event => updateStudent(student.id, { name_en: event.target.value })}/>
                <Input aria-label={`Arabic name ${student.code}`} dir="rtl" placeholder="اسم الطالب بالعربية" value={student.name_ar} onChange={event => updateStudent(student.id, { name_ar: event.target.value })}/>
                <Input aria-label={`English guardian ${student.code}`} placeholder="Guardian (English)" value={student.guardian_en} onChange={event => updateStudent(student.id, { guardian_en: event.target.value })}/>
                <Input aria-label={`Arabic guardian ${student.code}`} dir="rtl" placeholder="ولي الأمر بالعربية" value={student.guardian_ar} onChange={event => updateStudent(student.id, { guardian_ar: event.target.value })}/>
              </fieldset>
                    </td>{session.config.subjects.map(subject => {
                            const mark = student.marks.find(item => item.subject_id === subject.id);
                            return <td key={subject.id} className="p-3 align-top">
                            <fieldset disabled={!canEdit || session.status !== "draft" || busy} className="space-y-2">
                            <select aria-label={`${student.code} ${subject.name_en} status`} className={selectClass} value={mark?.status ?? "missing"} onChange={event => {
                                const status = event.target.value as ReportMark["status"];
                                updateMark(student, subject.id, status, status === "entered" ? mark?.obtained ?? null : null);
                            }}>
                            <option value="missing">Not entered</option>
                            <option value="entered">Marks</option>
                            <option value="absent">Absent</option>
                            <option value="exempt">Exempt</option>
                            </select>
                  <Input aria-label={`${student.code} ${subject.name_en} marks`} type="number" min="0" max={subject.maximum} step="0.01" disabled={mark?.status !== "entered"} value={mark?.obtained ?? ""} onChange={event => updateMark(student, subject.id, "entered", event.target.value === "" ? null : Number(event.target.value))}/>
                            </fieldset>
                            </td>;
                        })}<td className="p-3 align-top">
                    <p>{result.obtained} / {result.maximum}</p>
                    <p>{result.percentage?.toFixed(2) ?? "—"}% · {result.grade_en}</p>
                    <p className={result.result === "fail" ? "text-destructive" : ""}>{label(result.result, "en")}</p>
                    </td>
                    </tr>;
                })}
            {!students.length && <tr>
                <td className="p-6" colSpan={session.config.subjects.length + 2}>No eligible students. Check class names and enrollment dates.</td>
                </tr>}
          </tbody>
            </table>
            </div>}
          {canPublish && session.status === "published" && <Card>
            <CardContent className="flex flex-wrap gap-3 pt-6">
            <Input aria-label="Correction reason" placeholder="Reason for reopening (minimum 5 characters)" value={reason} onChange={event => setReason(event.target.value)} className="max-w-lg"/>
            <Button variant="outline" disabled={busy || reason.trim().length < 5} onClick={() => void perform(() => manageReport("reopen", { id: session.id, revision: session.revision, reason }), "Reopened for correction; previous issues retained")}>Reopen for Correction</Button>
            </CardContent>
            </Card>}
        </>}
      </TabsContent>
      <TabsContent value="preview" className="space-y-4">
        <div className="flex flex-wrap gap-3">
    <Field title="Student">
    <select className={selectClass} value={visibleStudent ?? ""} onChange={event => {
        setSelectedStudent(event.target.value);
        setIssue("latest");
    }}>
    <option value="">Select student</option>{students.map(student => <option key={student.id} value={student.id}>{student.name_en}</option>)}</select>
    </Field>
          <Field title="Language">
    <select className={selectClass} value={language} onChange={event => setLanguage(event.target.value as ReportLanguage)}>
    <option value="en">English</option>
    <option value="ar">العربية</option>
    <option value="bilingual">English + العربية</option>
    </select>
    </Field>
          <Field title="Version">
    <select className={selectClass} value={issue} onChange={event => setIssue(event.target.value)}>
    <option value="latest">Latest issued / current draft</option>{session?.status === "draft" && <option value="draft">Current draft</option>}{history.map(card => <option key={card.id} value={card.id}>Issue {card.issue} · {formatPortalDate(card.published_at)}</option>)}</select>
    </Field>
        </div>
        <div className="flex flex-wrap gap-2">
    <Button disabled={busy || !preview} onClick={() => void output([preview!])}>Download Student PDF</Button>
    <Button variant="outline" disabled={busy || !preview} onClick={() => void output([preview!], true)}>Print Student</Button>
    <Button variant="outline" disabled={busy || !batch.length} onClick={() => void output(batch)}>Download Class PDF</Button>
    <Button variant="outline" disabled={busy || !batch.length} onClick={() => void output(batch, true)}>Print Class</Button>
    </div>
        <p className="text-sm text-muted-foreground">Print opens the PDF viewer. Use its Print control. Draft previews include unsaved marks. Published versions retain their issued details.</p>
        {preview && <ReportPreview card={preview} language={language}/>}
      </TabsContent>
      {canConfigure && <TabsContent value="settings">
        <ReportSettings onDirty={setSettingsDirty} classId={classId} profile={data?.profiles.find(item => item.class_id === classId)} subjectLibrary={data?.profiles.flatMap(item => item.config.subjects) ?? []} years={data?.years ?? []} busy={busy} perform={perform}/>{isAdmin && <Button className="mt-4" variant="outline" disabled={busy} onClick={() => void perform(async () => {
                    const backup = await backupReports();
                    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "report-cards-backup.json";
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 10000);
                }, "Report data snapshot downloaded")}>Download Report Data Backup (JSON)</Button>}</TabsContent>}
    </Tabs>
    <AlertDialog open={publishConfirm} onOpenChange={setPublishConfirm}>
    <AlertDialogContent>
    <AlertDialogHeader>
    <AlertDialogTitle>Publish class results?</AlertDialogTitle>
    <AlertDialogDescription>Confirm the student roster, names, subjects and grading rules. Publishing creates an issued version for every student. Corrections require reopening with a reason.</AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
    <AlertDialogCancel>Cancel</AlertDialogCancel>
    <AlertDialogAction onClick={() => {
        if (session)
            void perform(() => manageReport("publish", { id: session.id, revision: session.revision }), "Class results published");
    }}>Publish</AlertDialogAction>
    </AlertDialogFooter>
    </AlertDialogContent>
    </AlertDialog>
  </div>;
}
function ReportPreview({ card, language }: {
    card: ReportPayload;
    language: ReportLanguage;
}) {
    return <article lang={language === "ar" ? "ar" : "en"} dir={language === "en" ? "ltr" : "rtl"} className={`mx-auto rounded-md border bg-white p-6 text-slate-900 shadow-sm ${card.config.template === "compact" ? "max-w-5xl" : "max-w-3xl"}`}>
    <header className="border-b pb-4 text-center">
    <h2 className="whitespace-pre-line text-xl font-bold" dir="auto">{card.config.template === "bilingual" && language === "bilingual" ? `${card.school_en}\n${card.school_ar}` : bilingual(card.school_en, card.school_ar, language)}</h2>
    <h3 className="text-lg">{label("title", language)}</h3>
    <p>{bilingual(card.exam_en, card.exam_ar, language)} · {card.year}</p>{!card.issue && <p className="font-bold text-amber-700">{label("draft", language)}</p>}</header>
    <div className="my-4 grid grid-cols-2 gap-3">
    <p>{label("student", language)} — {bilingual(card.student.name_en, card.student.name_ar, language)}</p>
    <p>{label("class", language)} — {bilingual(card.config.class_en || card.class_name, card.config.class_ar || card.class_name, language)}</p>
    <p>{label("guardian", language)} — {bilingual(card.student.guardian_en, card.student.guardian_ar, language)}</p>
    <p>{label("code", language)} — <bdi>{card.student.code}</bdi>
    </p>
    </div>
    <table className="w-full border-collapse text-sm">
    <thead>
    <tr className="bg-emerald-900 text-white">{["subject", "obtained", "maximum"].map(key => <th key={key} className="border p-2">{label(key as "subject", language)}</th>)}</tr>
    </thead>
    <tbody>{card.config.subjects.map(subject => {
            const mark = card.student.marks.find(item => item.subject_id === subject.id);
            return <tr key={subject.id}>
            <td className="border p-2">{bilingual(subject.name_en, subject.name_ar, language)}</td>
            <td className="border p-2 text-center">{mark?.status === "entered" ? reportNumber(Number(mark.obtained), card) : label(mark?.status ?? "missing", language)}</td>
            <td className="border p-2 text-center">{reportNumber(subject.maximum, card)}</td>
            </tr>;
        })}</tbody>
    </table>
    <div className="mt-4 grid grid-cols-2 gap-3">
    <p>{label("total", language)} — {reportNumber(card.result.obtained, card)} / {reportNumber(card.result.maximum, card)}</p>
    <p>{label("percentage", language)} — {card.result.percentage === null ? "—" : reportNumber(card.result.percentage, card, 2) + "%"}</p>
    <p>{label("grade", language)} — {bilingual(card.result.grade_en, card.result.grade_ar, language)}</p>
    <p>{label("result", language)} — {label(card.result.result, language)}</p>
    </div>
    <footer className="mt-10 flex justify-between">
    <span>{label("issue", language)} {card.issue ?? label("draft", language)}</span>
    <span>{label("signature", language)}</span>
    </footer>
  </article>;
}
function ReportSettings({ classId, profile, subjectLibrary, years, busy, perform, onDirty }: {
    onDirty: (dirty: boolean) => void;
    classId: string;
    profile?: {
        config: ReportConfig;
        revision: number;
    };
    subjectLibrary: ReportSubject[];
    years: Array<{
        id: string;
        name: string;
    }>;
    busy: boolean;
    perform: (task: () => Promise<unknown>, message: string) => Promise<void>;
}) {
    const [config, setConfig] = useState<ReportConfig>(structuredClone(defaultConfig));
    const [year, setYear] = useState({ name: "", starts_on: "", ends_on: "" });
    const [exam, setExam] = useState({
        academic_year_id: "", name_en: "", name_ar: "", exam_date: ""
    });
    useEffect(() => setConfig(structuredClone(profile?.config ?? defaultConfig)), [classId, profile?.revision]);
    const change = (patch: Partial<ReportConfig>) => setConfig(current => ({ ...current, ...patch }));
    const availableSubjects = [...new Map(subjectLibrary.map(subject => [subject.id, subject])).values()].filter(subject => !config.subjects.some(item => item.id === subject.id));
    return <div className="space-y-5">
    <Card>
    <CardHeader>
    <CardTitle>Academic years and exams</CardTitle>
    </CardHeader>
    <CardContent className="space-y-4">
    <form className="grid gap-3 sm:grid-cols-4" onSubmit={event => {
        event.preventDefault();
        void perform(() => manageReport("year", year), "Academic year created");
    }}>
    <Field title="Year name">
    <Input required value={year.name} placeholder="2026–2027" onChange={event => setYear({ ...year, name: event.target.value })}/>
    </Field>
    <Field title="Starts">
    <DateInput required value={year.starts_on} onChange={event => setYear({ ...year, starts_on: event.target.value })}/>
    </Field>
    <Field title="Ends">
    <DateInput required min={year.starts_on} value={year.ends_on} onChange={event => setYear({ ...year, ends_on: event.target.value })}/>
    </Field>
    <Button className="self-end" disabled={busy}>Add Year</Button>
    </form>
    <form className="grid gap-3 sm:grid-cols-5" onSubmit={event => {
        event.preventDefault();
        void perform(() => manageReport("exam", exam), "Exam created");
    }}>
    <Field title="Academic year">
    <select required className={selectClass} value={exam.academic_year_id} onChange={event => setExam({ ...exam, academic_year_id: event.target.value })}>
    <option value="">Select year</option>{years.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
    </Field>
    <Field title="Exam (English)">
    <Input required value={exam.name_en} onChange={event => setExam({ ...exam, name_en: event.target.value })}/>
    </Field>
    <Field title="Exam (Arabic)">
    <Input dir="rtl" value={exam.name_ar} onChange={event => setExam({ ...exam, name_ar: event.target.value })}/>
    </Field>
    <Field title="Exam date">
    <DateInput required value={exam.exam_date} onChange={event => setExam({ ...exam, exam_date: event.target.value })}/>
    </Field>
    <Button disabled={busy} className="self-end">Add Exam</Button>
    </form>
  </CardContent>
    </Card>
  <Card>
    <CardHeader>
    <CardTitle>Class configuration</CardTitle>
    </CardHeader>
    <CardContent>
    <p className="mb-4 text-sm text-muted-foreground">Select a class above. Review these example grading bands before saving. Changes apply when preparing future exams.</p>
    <form className="space-y-5" onChangeCapture={() => onDirty(true)} onSubmit={event => {
        event.preventDefault();
        void perform(async () => {
            await manageReport("profile", { class_id: classId, config, revision: profile?.revision ?? 0 });
            onDirty(false);
        }, "Class defaults saved");
    }}>
    <fieldset disabled={busy || !classId} className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-2">
    <Field title="School (English)">
    <Input required value={config.school_en} onChange={event => change({ school_en: event.target.value })}/>
    </Field>
    <Field title="School (Arabic)">
    <Input dir="rtl" value={config.school_ar} onChange={event => change({ school_ar: event.target.value })}/>
    </Field>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
    <Field title="Class name (English, optional)">
    <Input value={config.class_en ?? ""} onChange={event => change({ class_en: event.target.value })}/>
    </Field>
    <Field title="Class name (Arabic, optional)">
    <Input dir="rtl" value={config.class_ar ?? ""} onChange={event => change({ class_ar: event.target.value })}/>
    </Field>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
    <Field title="Template">
    <select className={selectClass} value={config.template} onChange={event => change({ template: event.target.value as ReportConfig["template"] })}>
    <option value="standard">Standard A4 portrait</option>
    <option value="compact">Compact A4 landscape</option>
    <option value="bilingual">Bilingual A4 portrait</option>
    </select>
    </Field>
    <Field title="Required publication language">
    <select className={selectClass} value={config.language} onChange={event => change({ language: event.target.value as ReportLanguage })}>
    <option value="en">English</option>
    <option value="ar">Arabic</option>
    <option value="bilingual">English + Arabic</option>
    </select>
    </Field>
    <Field title="Numerals">
    <select className={selectClass} value={config.numerals} onChange={event => change({ numerals: event.target.value as ReportConfig["numerals"] })}>
    <option value="western">0 1 2 3</option>
    <option value="arabic">٠ ١ ٢ ٣</option>
    </select>
    </Field>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
    <Field title="Overall pass percentage">
    <Input type="number" min="0" max="100" required step="0.01" value={config.overall_pass} onChange={event => change({ overall_pass: Number(event.target.value) })}/>
    </Field>
    <Field title="Absent subjects">
    <select className={selectClass} value={config.absence} onChange={event => change({ absence: event.target.value as ReportConfig["absence"] })}>
    <option value="zero">Count as zero</option>
    <option value="incomplete">Block publication</option>
    </select>
    </Field>
    <label className="flex items-center gap-2">
    <input type="checkbox" checked={config.require_subject_pass} onChange={event => change({ require_subject_pass: event.target.checked })}/>Must pass compulsory subjects</label>
    </div>
    <div className="space-y-3">
    <h3 className="font-semibold">Subjects</h3>
    <Field title="Add an existing subject">
    <select className={selectClass} value="" onChange={event => {
        const subject = availableSubjects.find(item => item.id === event.target.value);
        if (subject)
            change({ subjects: [...config.subjects, { ...subject }] });
    }}>
    <option value="">Select saved subject</option>{availableSubjects.map(subject => <option key={subject.id} value={subject.id}>{subject.name_en} / {subject.name_ar}</option>)}</select>
    </Field>{config.subjects.map((subject, index) => <div key={subject.id} className="grid items-end gap-2 rounded border p-3 sm:grid-cols-6">
        <Field title="English">
        <Input required value={subject.name_en} onChange={event => change({ subjects: config.subjects.map((item, i) => i === index ? { ...item, name_en: event.target.value } : item) })}/>
        </Field>
        <Field title="Arabic">
        <Input dir="rtl" value={subject.name_ar} onChange={event => change({ subjects: config.subjects.map((item, i) => i === index ? { ...item, name_ar: event.target.value } : item) })}/>
        </Field>
        <Field title="Maximum">
        <Input required type="number" min="0.01" max="1000000" step="0.01" value={subject.maximum} onChange={event => change({ subjects: config.subjects.map((item, i) => i === index ? { ...item, maximum: Number(event.target.value) } : item) })}/>
        </Field>
        <Field title="Pass %">
        <Input required type="number" min="0" max="100" step="0.01" value={subject.pass_percent} onChange={event => change({ subjects: config.subjects.map((item, i) => i === index ? { ...item, pass_percent: Number(event.target.value) } : item) })}/>
        </Field>
        <label>
        <input type="checkbox" checked={subject.required} onChange={event => change({ subjects: config.subjects.map((item, i) => i === index ? { ...item, required: event.target.checked } : item) })}/> Compulsory</label>
        <Button type="button" variant="outline" onClick={() => change({ subjects: config.subjects.filter(item => item.id !== subject.id) })}>Remove</Button>
        </div>)}<Button type="button" variant="outline" disabled={config.subjects.length >= 30} onClick={() => change({ subjects: [...config.subjects, {
                id: crypto.randomUUID(), name_en: "", name_ar: "", maximum: 100, pass_percent: 40, required: true
            }] })}>Add Subject</Button>
    </div>
    <div className="space-y-3">
    <h3 className="font-semibold">Grade bands — minimum inclusive; next higher band is exclusive</h3>{config.grades.map((grade, index) => <div key={index} className="grid gap-2 sm:grid-cols-4">
        <Field title="Minimum %">
        <Input required type="number" min="0" max="100" step="0.01" value={grade.minimum} onChange={event => change({ grades: config.grades.map((item, i) => i === index ? { ...item, minimum: Number(event.target.value) } : item) })}/>
        </Field>
        <Field title="English grade">
        <Input required value={grade.label_en} onChange={event => change({ grades: config.grades.map((item, i) => i === index ? { ...item, label_en: event.target.value } : item) })}/>
        </Field>
        <Field title="Arabic grade">
        <Input dir="rtl" value={grade.label_ar} onChange={event => change({ grades: config.grades.map((item, i) => i === index ? { ...item, label_ar: event.target.value } : item) })}/>
        </Field>
        <Button className="self-end" type="button" variant="outline" onClick={() => change({ grades: config.grades.filter((_, i) => i !== index) })}>Remove Band</Button>
        </div>)}<Button type="button" variant="outline" onClick={() => change({ grades: [...config.grades, { minimum: 0, label_en: "", label_ar: "" }] })}>Add Grade Band</Button>
    </div>
    <Button>Save Class Configuration</Button>
  </fieldset>
    </form>
    </CardContent>
    </Card>
    </div>;
}
