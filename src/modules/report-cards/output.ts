import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import fontUrl from "../cashbook/Amiri-Regular.ttf?url";
import type { ReportLanguage, ReportPayload } from "./types";
export const reportLabels = {
    title: ["Report Card", "كشف الدرجات"], subject: ["Subject", "المادة"], obtained: ["Obtained", "الدرجة المحصلة"], maximum: ["Maximum", "الدرجة النهائية"],
    total: ["Total", "المجموع"], percentage: ["Percentage", "النسبة المئوية"], grade: ["Grade", "التقدير"], result: ["Result", "النتيجة"],
    student: ["Student", "الطالب"], guardian: ["Guardian", "ولي الأمر"], class: ["Class", "الصف"], year: ["Academic Year", "العام الدراسي"],
    code: ["Code", "الرمز"],
    pass: ["Passed", "ناجح"], fail: ["Failed", "راسب"], incomplete: ["Incomplete", "غير مكتمل"], absent: ["Absent", "غائب"], exempt: ["Exempt", "معفى"],
    missing: ["Not entered", "لم تدخل الدرجة"], signature: ["Authorized Signature", "التوقيع المعتمد"], draft: ["DRAFT", "مسودة"], issue: ["Issue", "الإصدار"],
} as const;
export function label(key: keyof typeof reportLabels, language: ReportLanguage) {
    const [en, ar] = reportLabels[key];
    return language === "en" ? en : language === "ar" ? ar : `${en} / ${ar}`;
}
export function bilingual(en: string, ar: string, language: ReportLanguage) {
    return language === "en" ? en : language === "ar" ? ar || "—" : [en, ar].filter(Boolean).join(" / ");
}
export function reportNumber(value: number, card: ReportPayload, decimals = 0) {
    return new Intl.NumberFormat(card.config.numerals === "arabic" ? "ar-EG" : "en-US", { minimumFractionDigits: decimals, maximumFractionDigits: Math.max(decimals, 2) }).format(value);
}
let fontPromise: Promise<string> | undefined;
async function loadFont() {
    fontPromise ??= fetch(fontUrl).then(async (response) => {
        if (!response.ok)
            throw new Error("Could not load report font. Refresh and try again.");
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = "";
        for (let index = 0; index < bytes.length; index += 8192)
            binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
        return btoa(binary);
    }).catch(error => {
        fontPromise = undefined;
        throw error;
    });
    return fontPromise;
}
export async function createReportPdf(cards: ReportPayload[], language: ReportLanguage) {
    if (!cards.length)
        throw new Error("No report cards selected");
    if (language !== "en" && cards.some(card => !card.student.name_ar.trim() || !card.school_ar.trim() || !card.exam_ar.trim() || card.config.subjects.some(subject => !subject.name_ar.trim()) || (card.result.result !== "incomplete" && !card.result.grade_ar?.trim()))) {
        throw new Error("Complete Arabic student names, school/exam titles, subject names and grades before exporting Arabic or bilingual reports.");
    }
    const font = await loadFont();
    const orientation = cards[0].config.template === "compact" ? "landscape" : "portrait";
    const doc = new jsPDF({ orientation, format: "a4", unit: "mm" });
    doc.addFileToVFS("Amiri-Regular.ttf", font);
    doc.addFont("Amiri-Regular.ttf", "Amiri", "normal");
    doc.internal.events.subscribe("preProcessText", (payload: {
        options: Record<string, unknown>;
    }) => {
        Object.assign(payload.options, { isInputVisual: false, isOutputVisual: true, isOutputRtl: false });
    });
    doc.setProperties({ title: label("title", language), author: cards[0].school_en });
    cards.forEach((card, index) => {
        if (index)
            doc.addPage("a4", orientation);
        const width = doc.internal.pageSize.getWidth();
        const rtl = language !== "en";
        // Shape before AutoTable measures cell widths, including Arabic-only labels.
        const shape = (value: string) => doc.processArabic(value);
        const info = (key: keyof typeof reportLabels, value: string) => [shape(label(key, language)), shape(value)];
        doc.setFont("Amiri", "normal");
        doc.setFontSize(19);
        doc.setTextColor("#183c32");
        const headingText = card.config.template === "bilingual" && language === "bilingual" ? `${card.school_en}\n${card.school_ar}` : bilingual(card.school_en, card.school_ar, language);
        const heading = doc.splitTextToSize(headingText, width - 28);
        doc.text(heading, width / 2, 16, { align: "center" });
        let y = 18 + heading.length * 8;
        doc.setFontSize(14);
        const subtitle = doc.splitTextToSize(`${label("title", language)} — ${bilingual(card.exam_en, card.exam_ar, language)}`, width - 28);
        doc.text(subtitle, width / 2, y, { align: "center" });
        y += subtitle.length * 7;
        if (!card.issue) {
            doc.setTextColor("#b45309");
            doc.text(label("draft", language), width / 2, y, { align: "center" });
            y += 7;
        }
        const className = card.config.class_en || card.config.class_ar ? bilingual(card.config.class_en || card.class_name, card.config.class_ar || card.class_name, language) : card.class_name;
        const body = [info("student", bilingual(card.student.name_en, card.student.name_ar, language)), info("guardian", bilingual(card.student.guardian_en, card.student.guardian_ar, language)), info("class", className), info("year", card.year), info("code", card.student.code || "—")];
        autoTable(doc, {
            startY: y, margin: 14, body: rtl ? body.map(row => row.reverse()) : body, theme: "plain", styles: {
                font: "Amiri", fontStyle: "normal", fontSize: 11, cellPadding: 1.5, halign: rtl ? "right" : "left"
            }
        });
        y = (doc as any).lastAutoTable.finalY + 5;
        const rows = card.config.subjects.map(subject => {
            const mark = card.student.marks.find(item => item.subject_id === subject.id);
            const value = mark?.status === "entered" ? reportNumber(Number(mark.obtained), card) : label(mark?.status ?? "missing", language);
            const row = [bilingual(subject.name_en, subject.name_ar, language), value, reportNumber(subject.maximum, card)].map(shape);
            return rtl ? row.reverse() : row;
        });
        const columns = [label("subject", language), label("obtained", language), label("maximum", language)].map(shape);
        autoTable(doc, {
            startY: y, margin: 14, head: [rtl ? columns.reverse() : columns], body: rows, theme: "grid", rowPageBreak: "avoid",
            styles: {
                font: "Amiri", fontStyle: "normal", fontSize: 11, cellPadding: 2, halign: rtl ? "right" : "left"
            }, headStyles: { fillColor: [29, 68, 55], fontStyle: "normal" }
        });
        y = (doc as any).lastAutoTable.finalY + 5;
        const totals = [info("total", `${reportNumber(card.result.obtained, card)} / ${reportNumber(card.result.maximum, card)}`), info("percentage", card.result.percentage === null ? "—" : `${reportNumber(card.result.percentage, card, 2)}%`), info("grade", bilingual(card.result.grade_en, card.result.grade_ar, language)), info("result", label(card.result.result, language)), info("issue", card.issue ? reportNumber(card.issue, card) : label("draft", language))];
        autoTable(doc, {
            startY: y, margin: { left: 14, right: 14, bottom: 24 }, body: rtl ? totals.map(row => row.reverse()) : totals, theme: "plain", styles: {
                font: "Amiri", fontStyle: "normal", fontSize: 12, cellPadding: 1.5, halign: rtl ? "right" : "left"
            }
        });
        y = (doc as any).lastAutoTable.finalY + 12;
        if (y > doc.internal.pageSize.getHeight() - 18) {
            doc.addPage("a4", orientation);
            y = 25;
        }
        doc.setFontSize(11);
        doc.setTextColor("#183c32");
        doc.text(label("signature", language), width - 14, y, { align: "right" });
    });
    for (let page = 1; page <= doc.getNumberOfPages(); page++) {
        doc.setPage(page);
        doc.setFontSize(9);
        doc.text(`${page} / ${doc.getNumberOfPages()}`, 14, doc.internal.pageSize.getHeight() - 8);
    }
    return doc;
}
