import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReportCardsPage from "@/modules/report-cards/ReportCardsPage";
import { calculateReport, defaultConfig } from "@/modules/report-cards/types";

const mocks=vi.hoisted(()=>({auth:{} as any,data:{} as any,roster:{} as any,manage:vi.fn(),load:vi.fn(),savePdf:vi.fn(),createPdf:vi.fn(),classStudents:vi.fn(),start:vi.fn()}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>mocks.auth}));
vi.mock("@/hooks/useClasses",()=>({useClasses:()=>({classes:[{id:"class",name:"Class A"}]})}));
vi.mock("@/modules/report-cards/repository",()=>({loadReportData:()=>mocks.load(),loadRoster:async()=>mocks.roster,manageReport:(...args:unknown[])=>mocks.manage(...args),backupReports:vi.fn(),loadClassStudents:(id:string)=>mocks.classStudents(id),startClassReport:(id:string)=>mocks.start(id)}));
vi.mock("@/modules/report-cards/output",async importOriginal=>({...await importOriginal<any>(),createReportPdf:(...args:unknown[])=>mocks.createPdf(...args)}));
const config={...defaultConfig,subjects:[{id:"subject",name_en:"Arabic",name_ar:"العربية",maximum:100,pass_percent:40,required:true}]};
function open(){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><ReportCardsPage/></QueryClientProvider>);}
async function selectClass(){
  await screen.findByText("Marks & Results");
  fireEvent.click(screen.getByLabelText("Choose year and exam (optional)"));
  fireEvent.change(screen.getByLabelText("Academic Year"),{target:{value:"year"}});
  fireEvent.change(screen.getByLabelText("Exam"),{target:{value:"exam"}});
  fireEvent.change(screen.getByLabelText("Class"),{target:{value:"class"}});
  await screen.findByDisplayValue("Student");
}
beforeEach(()=>{
  vi.clearAllMocks();
  mocks.auth={user:{id:"admin"},isAdmin:true,permissions:{}};
  mocks.data={years:[{id:"year",name:"2026"}],exams:[{id:"exam",name_en:"Annual",name_ar:"سنوي",exam_date:"2026-11-18",academic_year_id:"year"}],profiles:[{class_id:"class",config,revision:0}],sessions:[{id:"session",exam_id:"exam",class_id:"class",class_name:"Class A",config,status:"draft",revision:0}]};
  mocks.roster={students:[{id:"roster",student_id:"student",code:"S1",name_en:"Student",name_ar:"طالب",guardian_en:"Guardian",guardian_ar:"ولي الأمر",marks:[]}],cards:[]};
  mocks.load.mockImplementation(async()=>mocks.data);mocks.manage.mockResolvedValue({id:"session"});
  mocks.createPdf.mockResolvedValue({save:mocks.savePdf});
  mocks.classStudents.mockResolvedValue([{id:'student',student_id:'student',code:'S1',name_en:'Student',name_ar:'طالب',guardian_en:'Guardian',guardian_ar:'ولي الأمر',marks:[]}]);
  mocks.start.mockResolvedValue({id:'session',exam_id:'exam',academic_year_id:'year'});
});
afterEach(cleanup);
describe("Report Card portal workflow",()=>{
  it("loads students by selecting a class without choosing year or exam or creating records",async()=>{
    open();await screen.findByText('Marks & Results');
    expect(screen.queryByLabelText('Academic Year')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Class'),{target:{value:'class'}});
    expect(await screen.findByText('1 students in this class')).toBeInTheDocument();
    expect(screen.getByText('Student / طالب')).toBeInTheDocument();
    expect(mocks.classStudents).toHaveBeenCalledWith('class');
    expect(mocks.start).not.toHaveBeenCalled();expect(mocks.manage).not.toHaveBeenCalled();
  });
  it("starts a class report with automatic year and exam and opens the marks grid",async()=>{
    open();await screen.findByText('Marks & Results');
    fireEvent.change(screen.getByLabelText('Class'),{target:{value:'class'}});
    fireEvent.click(await screen.findByRole('button',{name:"Start / Continue This Month's Report"}));
    await waitFor(()=>expect(mocks.start).toHaveBeenCalledWith('class'));
    expect(await screen.findByLabelText('S1 Arabic status')).toBeInTheDocument();
  });
  it("keeps an uninstalled module failure contained in its setup screen",async()=>{
    mocks.load.mockRejectedValue(new Error('relation rc_exams does not exist'));
    open();expect(await screen.findByRole('alert')).toHaveTextContent('rc_exams');
  });
  it("saves a student's marks and bilingual identity with the current revision",async()=>{
    open();await selectClass();
    fireEvent.change(screen.getByLabelText('S1 Arabic status'),{target:{value:'entered'}});
    fireEvent.change(screen.getByLabelText('S1 Arabic marks'),{target:{value:'77.5'}});
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Save Draft'}));
    await waitFor(()=>expect(mocks.manage).toHaveBeenCalledWith('save',expect.objectContaining({id:'session',revision:0,students:[expect.objectContaining({name_ar:'طالب',marks:[{subject_id:'subject',status:'entered',obtained:77.5}]})]})));
  });
  it("keeps viewing users read-only",async()=>{
    mocks.auth={...mocks.auth,isAdmin:false,permissions:{canViewReportCards:true}};
    open();await selectClass();
    expect(screen.getByLabelText('English name S1')).toBeDisabled();
    expect(screen.queryByRole('button',{name:'Publish Class Results'})).not.toBeInTheDocument();
    expect(screen.queryByRole('tab',{name:'Configuration'})).not.toBeInTheDocument();
  });
  it("uses the issued snapshot for published output",async()=>{
    mocks.data.sessions[0].status='published';
    const student={...mocks.roster.students[0],name_en:'Issued Name',marks:[{subject_id:'subject',status:'entered',obtained:80}]};
    mocks.roster.cards=[{id:'card',exam_student_id:'roster',issue:1,published_at:'2026-11-18T10:00:00Z',payload:{school_en:'School',school_ar:'مدرسة',exam_en:'Annual',exam_ar:'سنوي',year:'2026',class_name:'Class A',config,student,result:calculateReport(config,student.marks),issue:1}}];
    open();await selectClass();fireEvent.mouseDown(screen.getByRole('tab',{name:'Report Preview'}),{button:0,ctrlKey:false});
    expect(screen.getByText(/Issued Name/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Download Class PDF'}));
    await waitFor(()=>expect(mocks.createPdf).toHaveBeenCalledWith([expect.objectContaining({issue:1,student:expect.objectContaining({name_en:'Issued Name'})})],'bilingual'));
  });
});

describe('Report calculations',()=>{
  it('uses total marks weighting and grades before rounding',()=>{
    const c={...config,subjects:[...config.subjects,{id:'second',name_en:'Second',name_ar:'الثانية',maximum:50,pass_percent:40,required:true}]};
    const result=calculateReport(c,[{subject_id:'subject',status:'entered',obtained:80},{subject_id:'second',status:'entered',obtained:40}]);
    expect(result).toMatchObject({obtained:120,maximum:150,percentage:80,grade_en:'A',result:'pass'});
    expect(calculateReport(config,[{subject_id:'subject',status:'entered',obtained:79.999}]).grade_en).toBe('B');
  });
  it('distinguishes missing, absent, exempt and compulsory subject failures',()=>{
    expect(calculateReport(config,[]).result).toBe('incomplete');
    expect(calculateReport(config,[{subject_id:'subject',status:'exempt',obtained:null}]).result).toBe('incomplete');
    expect(calculateReport(config,[{subject_id:'subject',status:'absent',obtained:null}]).result).toBe('fail');
    const c={...config,subjects:[...config.subjects,{id:'second',name_en:'Second',name_ar:'الثانية',maximum:100,pass_percent:40,required:true}]};
    expect(calculateReport(c,[{subject_id:'subject',status:'entered',obtained:100},{subject_id:'second',status:'entered',obtained:20}]).result).toBe('fail');
  });
});
