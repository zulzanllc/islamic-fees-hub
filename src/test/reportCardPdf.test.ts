import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createReportPdf } from "@/modules/report-cards/output";
import { calculateReport, defaultConfig, type ReportPayload } from "@/modules/report-cards/types";

afterEach(()=>vi.unstubAllGlobals());
describe('Report Card PDF output',()=>{
  it('renders English, Arabic and bilingual student/class cards with embedded fonts',async()=>{
    const bytes=readFileSync('src/modules/cashbook/Amiri-Regular.ttf');
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}));
    const config={...defaultConfig,subjects:[{id:'subject',name_en:'Arabic Language',name_ar:'اللغة العربية',maximum:100,pass_percent:40,required:true}]};
    const student={id:'s1',student_id:'student',code:'STU-001',name_en:'Ahmad Muhammad',name_ar:'أحمد محمد',guardian_en:'Muhammad',guardian_ar:'محمد',marks:[{subject_id:'subject',status:'entered' as const,obtained:85}]};
    const card:ReportPayload={school_en:config.school_en,school_ar:config.school_ar,exam_en:'Annual Examination',exam_ar:'الامتحان السنوي',year:'2026–2027',class_name:'الصف الأول',config,student,result:calculateReport(config,student.marks),issue:1};
    for(const language of ['en','ar','bilingual'] as const){
      const pdf=await createReportPdf([card,{...card,student:{...student,code:'STU-002',name_en:'Second Student',name_ar:'الطالب الثاني'}}],language);
      expect(pdf.getNumberOfPages()).toBe(2);
      expect(pdf.getFontList()).toHaveProperty('Amiri');
      if(process.env.REPORT_PDF_QA==='1'){
        mkdirSync('tmp/pdfs',{recursive:true});
        writeFileSync(`tmp/pdfs/report-card-${language}.pdf`,new Uint8Array(pdf.output('arraybuffer')));
      }
    }
    const compact=await createReportPdf([{...card,config:{...config,template:'compact'}}],'ar');
    expect(compact.internal.pageSize.getWidth()).toBeGreaterThan(compact.internal.pageSize.getHeight());
    if(process.env.REPORT_PDF_QA==='1') writeFileSync('tmp/pdfs/report-card-compact.pdf',new Uint8Array(compact.output('arraybuffer')));
    const manySubjects=Array.from({length:30},(_,index)=>({...config.subjects[0],id:`subject-${index}`,name_en:`Arabic language and recitation ${index+1}`,name_ar:`اللغة العربية والتلاوة والتجويد ${index+1}`}));
    const manyMarks=manySubjects.map(item=>({subject_id:item.id,status:'entered' as const,obtained:85}));
    const longCard={...card,config:{...config,subjects:manySubjects,numerals:'arabic' as const},student:{...student,marks:manyMarks},result:calculateReport({...config,subjects:manySubjects},manyMarks)};
    const longPdf=await createReportPdf([longCard,longCard],'bilingual');
    expect(longPdf.getNumberOfPages()).toBeGreaterThanOrEqual(4);
    if(process.env.REPORT_PDF_QA==='1') writeFileSync('tmp/pdfs/report-card-long.pdf',new Uint8Array(longPdf.output('arraybuffer')));
  });
});
