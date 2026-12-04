import { formatPortalDate } from "@/lib/formatDate";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import fontUrl from "./Amiri-Regular.ttf?url";
import { cashBookDateTime, formatCashBookAmount, getCashBookTotals } from "./calculations";
import type { CashBookCustomer, CashBookSettings, CashBookTransaction } from "./types";

export interface CashBookPdfOptions {
  entries: CashBookTransaction[];
  period: string;
  settings: Pick<CashBookSettings, "business_name" | "currency">;
  customer?: CashBookCustomer;
}

const hasArabic = (value: string) => /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/.test(value);

export function createCashBookPdf({ entries: inputEntries, period, settings, customer }: CashBookPdfOptions, font: string) {
  const entries = customer ? inputEntries.filter(entry => entry.customer_id === customer.id) : inputEntries;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  doc.addFileToVFS("Amiri-Regular.ttf", font);
  doc.addFont("Amiri-Regular.ttf", "Amiri", "normal");
  // Use Unicode bidi ordering instead of reversing mixed English/Urdu strings.
  doc.internal.events.subscribe("preProcessText", (payload: { options: { isInputVisual?: boolean; isOutputVisual?: boolean; isOutputRtl?: boolean } }) => {
    Object.assign(payload.options, { isInputVisual: false, isOutputVisual: true, isOutputRtl: false });
  });
  doc.setProperties({ title: `Cash Book${customer ? " Customer Statement" : ""} - ${period}`, author: settings.business_name });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const totals = getCashBookTotals(entries);
  const amount = (value: number) => formatCashBookAmount(value, settings.currency);
  const generated = cashBookDateTime();
  const text = (value: string, y: number, size: number, color = "#183c32") => {
    doc.setFont(hasArabic(value) ? "Amiri" : "helvetica", "normal");
    doc.setFontSize(size);
    doc.setTextColor(color);
    const lines = doc.splitTextToSize(value, width - 24);
    doc.text(lines, hasArabic(value) ? width - 12 : 12, y, { align: hasArabic(value) ? "right" : "left" });
    return y + lines.length * size * 0.45;
  };
  let y = text(settings.business_name || "Cash Book", 16, 17);
  y = text(customer ? "Cash Book Customer Statement" : "Cash Book", y + 3, 12);
  y = text(`${period} | ${entries.length} entries | Currency: ${settings.currency}`, y + 2, 9, "#555555");
  if (customer) {
    autoTable(doc, {
      startY: y + 3,
      margin: { left: 12, right: 12, top: 15, bottom: 16 },
      body: [["Customer", customer.name], ["Phone", customer.phone || "-"], ["Email", customer.email || "-"],
        ["Address", customer.address || "-"], ["Notes", customer.notes || "-"]],
      theme: "grid",
      styles: { font: "helvetica", fontStyle: "normal", fontSize: 9, cellPadding: 2.5, overflow: "linebreak" },
      columnStyles: { 0: { cellWidth: 30, fillColor: [246, 248, 247] } },
      didParseCell: ({ cell }) => {
        if (hasArabic(cell.text.join(" "))) { cell.styles.font = "Amiri"; cell.styles.halign = "right"; cell.styles.fontSize = 11; }
      },
    });
    y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3;
    if (y + 25 > height - 16) { doc.addPage(); y = 16; }
  }
  y = text(`Cash In: ${amount(totals.cashIn)}    Cash Out: ${amount(totals.cashOut)}    Period Net: ${amount(totals.balance)}`, y + 3, 10);
  autoTable(doc, {
    startY: y + 5,
    margin: { left: 12, right: 12, top: 15, bottom: 16 },
    head: [["Date", "Time", "Contact", "Category", "Mode", "Cash In", "Cash Out", "Remarks"]],
    body: entries.map(entry => [formatPortalDate(entry.transaction_date), entry.transaction_time.slice(0, 5), entry.customer_name || "-",
      entry.category || "-", entry.payment_mode || "-", entry.type === "cash_in" ? amount(entry.amount) : "-",
      entry.type === "cash_out" ? amount(entry.amount) : "-", entry.remarks || "-"]),
    theme: "grid",
    styles: { font: "helvetica", fontStyle: "normal", fontSize: 9, cellPadding: 2.5, overflow: "linebreak", valign: "middle", lineColor: [220, 226, 223], lineWidth: 0.15 },
    headStyles: { fillColor: [29, 64, 53], textColor: 255, fontStyle: "normal" },
    alternateRowStyles: { fillColor: [246, 248, 247] },
    columnStyles: { 0: { cellWidth: 25 }, 1: { cellWidth: 16 }, 2: { cellWidth: 39 }, 3: { cellWidth: 32 },
      4: { cellWidth: 23 }, 5: { cellWidth: 31, halign: "right" }, 6: { cellWidth: 31, halign: "right" }, 7: { cellWidth: "auto" } },
    rowPageBreak: "avoid",
    showHead: "everyPage",
    didParseCell: ({ cell }) => {
      if (hasArabic(cell.text.join(" "))) {
        cell.styles.font = "Amiri";
        cell.styles.fontSize = 11;
        cell.styles.halign = "right";
      }
    },
  });
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor("#666666");
    doc.text(`Generated ${formatPortalDate(generated.date)} ${generated.time} PKT`, 12, height - 7);
    doc.text(`Page ${page} of ${pages}`, width - 12, height - 7, { align: "right" });
  }
  return doc;
}

let fontData: Promise<string> | undefined;
function loadFont() {
  if (!fontData) {
    fontData = fetch(fontUrl).then(async response => {
      if (!response.ok) throw new Error("Unable to load the PDF font.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary);
    }).catch(error => { fontData = undefined; throw error; });
  }
  return fontData;
}

export async function downloadCashBookPdf(filename: string, options: CashBookPdfOptions) {
  const doc = createCashBookPdf(options, await loadFont());
  await doc.save(filename, { returnPromise: true });
}
