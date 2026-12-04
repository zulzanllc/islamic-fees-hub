import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TeacherSecurityDeposits from "@/pages/TeacherSecurityDeposits";
import PendingSalaries from "@/pages/PendingSalaries";
import TeacherSalaries from "@/pages/TeacherSalaries";
import { getTeacherPendingSalaryDetails } from "@/lib/teacherPendingSalary";
import { getSalaryRecoveryCorrection, isSalaryMonthSettled } from "@/lib/teacherAdvanceRecovery";
import { securityMonthlyAmount, type SecuritySchedule } from "@/lib/teacherSecurityDeposit";

const mocks=vi.hoisted(()=>({rpc:vi.fn(),add:vi.fn(),refresh:vi.fn(),edit:true,salaries:[] as any[],loans:[] as any[],collections:[] as any[],refunds:[] as any[],schedule:null as SecuritySchedule|null}));
const teacher={id:"t1",name:"Iqbal",contact:"",cnic:"",joiningDate:"2026-01-01",monthlySalary:30000,perMinuteSalary:0,status:"active" as const};
vi.mock("@/hooks/useTeacherSecurity",()=>({useTeacherSecurity:()=>({schedule:mocks.schedule,loading:false,error:"",refresh:mocks.refresh})}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({permissions:{canViewTeachers:true,canPaySalaries:true,canViewStudents:true,canEditSalaries:mocks.edit}})}));
vi.mock("@/components/ProofUpload",()=>({default:()=>null}));
vi.mock("@/store/useTeacherAdvances",()=>({useTeacherAdvances:()=>({advances:[],loading:false,fetchAdvances:async()=>{}})}));
vi.mock("@/store/useTeacherStore",()=>({
  useTeachers:()=>({teachers:[{id:"t1",name:"Iqbal",contact:"",cnic:"",joiningDate:"2026-01-01",monthlySalary:30000,perMinuteSalary:0,status:"active"}]}),
  useTeacherSalaries:()=>({salaries:mocks.salaries,addSalary:mocks.add,loading:false}),
  useTeacherLoans:()=>({loans:mocks.loans}),useTeacherShortHours:()=>({shortHours:[]}),
  useTeacherSalarySettings:()=>({settings:{annualIncrementPercentage:0,advanceRecoveryEnabled:true},loading:false}),
}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:(...args:any[])=>mocks.rpc(...args),from:(table:string)=>({select:()=>({order:()=>({range:async()=>({data:table==="teacher_security_collections"?mocks.collections:mocks.refunds,count:table==="teacher_security_collections"?mocks.collections.length:mocks.refunds.length,error:null})})})})}}));
const baseSchedule:SecuritySchedule={enabled:true,monthly_amount:1000,start_month:"2026-12",overrides:[],months:[]};
const pending=(salaries:any[]=[],schedule:SecuritySchedule=baseSchedule,advances:any[]=[])=>getTeacherPendingSalaryDetails({teacher,month:"2026-12",salaries,loans:[],advances,annualIncrementPercentage:0,securitySchedule:schedule});
beforeEach(()=>{vi.clearAllMocks();vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date("2026-12-02T12:00:00"));mocks.schedule=structuredClone(baseSchedule);mocks.edit=true;mocks.salaries=[];mocks.collections=[];mocks.refunds=[];mocks.rpc.mockResolvedValue({error:null});mocks.add.mockResolvedValue(undefined);mocks.refresh.mockResolvedValue(undefined);});
afterEach(()=>{cleanup();vi.useRealTimers();});

describe("teacher security calculations",()=>{
  it("separates advances from security and calculates the actual payout",()=>{
    const r=pending([],baseSchedule,[{teacherId:"t1",month:"2026-11",deductionMonth:"2026-11",amount:5000,recoveredAmount:0,dateGiven:"2026-11-25"}]);
    expect(r.advanceTaken).toBe(5000);expect(r.paymentSecurityDeduction).toBe(1000);expect(r.pendingAmount).toBe(24000);
  });
  it("deducts only the monthly remainder after a partial payment",()=>{
    const schedule={...baseSchedule,monthly_amount:1500,months:[{teacher_id:"t1",month:"2026-12",monthly_amount:1000}]};
    const r=pending([{teacherId:"t1",month:"2026-12",baseSalary:30000,netPaid:5000,securityDepositDeduction:1000}],schedule);
    expect(r.securityRate).toBe(1000);expect(r.paymentSecurityDeduction).toBe(0);expect(r.pendingAmount).toBe(24000);
    expect(securityMonthlyAmount(schedule,"t1","2027-01")).toBe(1500);
  });
  it("does not double-deduct a fully settled salary or reopen its month for an advance",()=>{
    const salaries=[{teacherId:"t1",month:"2026-12",baseSalary:30000,netPaid:29000,securityDepositDeduction:1000}];
    expect(pending(salaries).pendingAmount).toBe(0);expect(pending(salaries).status).toBe("paid");expect(isSalaryMonthSettled(salaries,"t1","2026-12")).toBe(true);
  });
  it("caps collection, reports shortfalls and permits a security-only settlement",()=>{
    const r=pending([],{...baseSchedule,monthly_amount:40000});
    expect(r.paymentSecurityDeduction).toBe(30000);expect(r.securityShortfall).toBe(10000);expect(r.pendingAmount).toBe(0);expect(r.status).toBe("unpaid");
  });
  it("honors a zero override and a disabled switch without changing saved deductions",()=>{
    expect(pending([],{...baseSchedule,overrides:[{teacher_id:"t1",monthly_amount:0}]}).pendingAmount).toBe(30000);
    expect(pending([],{...baseSchedule,enabled:false}).pendingAmount).toBe(30000);
    expect(pending([{teacherId:"t1",month:"2026-12",netPaid:5000,securityDepositDeduction:1000}],{...baseSchedule,enabled:false,months:[{teacher_id:"t1",month:"2026-12",monthly_amount:1000}]}).pendingAmount).toBe(24000);
  });
  it("preserves or reduces saved security when correcting salary capacity",()=>{
    expect(getSalaryRecoveryCorrection({baseSalary:30000,bonusAmount:0,loanDeduction:0,attendanceDeduction:0,otherDeduction:29500,securityDepositDeduction:1000})).toMatchObject({netPaid:0,securityDepositDeduction:500});
    expect(getSalaryRecoveryCorrection({baseSalary:30000,bonusAmount:0,loanDeduction:0,attendanceDeduction:0,otherDeduction:0,securityDepositDeduction:1000,previousSettledAmount:24000})).toMatchObject({netPaid:5000,securityDepositDeduction:1000});
  });
});
describe("teacher security portal workflow",()=>{
  it("includes security in the main salary preview and saves it separately from advances",async()=>{
    HTMLElement.prototype.scrollIntoView=vi.fn();
    render(<MemoryRouter><TeacherSalaries/></MemoryRouter>);
    fireEvent.click(screen.getByRole("button",{name:"Pay Salary"}));
    const dialog=screen.getByRole("dialog");
    fireEvent.keyDown(within(dialog).getAllByRole("combobox")[0],{key:"Enter"});
    fireEvent.click(screen.getByRole("option",{name:"Iqbal"}));
    expect(within(dialog).getByText(/Security Deposit Deduction:/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button",{name:"Record Payment"}));
    await waitFor(()=>expect(mocks.add).toHaveBeenCalledWith(expect.objectContaining({netPaid:29000,securityDepositDeduction:1000,securityDepositRate:1000,advanceRecoveryAmount:0,loanDeduction:0}),expect.any(String)));
  });
  it("saves adjustable defaults and a zero teacher exemption",async()=>{
    render(<TeacherSecurityDeposits/>);
    fireEvent.change(screen.getByLabelText("Default monthly deduction (Rs.)"),{target:{value:"1500"}});
    fireEvent.click(screen.getByRole("button",{name:"Save Security Settings"}));
    await waitFor(()=>expect(mocks.rpc).toHaveBeenCalledWith("configure_teacher_security",expect.objectContaining({p_amount:1500,p_teacher:null})));
    await waitFor(()=>expect(screen.getByRole("button",{name:"View details"})).toBeEnabled());
    fireEvent.click(screen.getByRole("button",{name:"View details"}));
    fireEvent.change(screen.getByLabelText("Teacher monthly deduction (0 to exempt)"),{target:{value:"0"}});
    fireEvent.click(screen.getByRole("button",{name:"Save Teacher Rate"}));
    await waitFor(()=>expect(mocks.rpc).toHaveBeenCalledWith("configure_teacher_security",expect.objectContaining({p_amount:0,p_teacher:"t1"})));
  });
  it("hides management actions for read-only staff",async()=>{
    mocks.edit=false;render(<TeacherSecurityDeposits/>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"View details"})).toBeInTheDocument());
    expect(screen.queryByRole("button",{name:"Save Security Settings"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"View details"}));
    expect(screen.queryByRole("button",{name:"Save Teacher Rate"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Record Refund"})).not.toBeInTheDocument();
  });
  it("shows outstanding security separately and sends the net payout from Pending Salaries",async()=>{
    render(<MemoryRouter><PendingSalaries/></MemoryRouter>);
    fireEvent.click(screen.getByRole("button",{name:/^Pay$/}));
    const dialog=screen.getByRole("dialog");
    expect(within(dialog).getByText(/Security Deposit Deduction:/)).toBeInTheDocument();
    expect(within(dialog).getByRole("spinbutton")).toHaveValue(29000);
    fireEvent.click(within(dialog).getByRole("button",{name:"Pay Salary"}));
    await waitFor(()=>expect(mocks.add).toHaveBeenCalledWith(expect.objectContaining({netPaid:29000,securityDepositDeduction:1000,securityDepositRate:1000,loanDeduction:0}),expect.any(String)));
  });
  it("keeps a failed refund open and reuses its request reference on retry",async()=>{
    mocks.collections=[{salary_id:"s1",teacher_id:"t1",amount:1000,month:"2026-12",date_paid:"2026-12-01",recorded_at:"2026-12-01"}];
    render(<TeacherSecurityDeposits/>);
    await waitFor(()=>expect(screen.getByText("Rs. 1,000",{selector:"td"})).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button",{name:"View details"}));fireEvent.click(screen.getByRole("button",{name:"Record Refund"}));
    const dialog=screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Amount"),{target:{value:"400"}});
    fireEvent.change(within(dialog).getByLabelText("Reason / Reference"),{target:{value:"Leaving refund"}});
    mocks.rpc.mockResolvedValueOnce({error:{message:"Network response unavailable"}});
    fireEvent.submit(within(dialog).getByRole("button",{name:"Record Refund"}).closest("form")!);
    await waitFor(()=>expect(mocks.rpc).toHaveBeenCalledOnce());
    await waitFor(()=>expect(within(dialog).getByRole("button",{name:"Record Refund"})).toBeEnabled());
    fireEvent.submit(within(dialog).getByRole("button",{name:"Record Refund"}).closest("form")!);
    await waitFor(()=>expect(mocks.rpc).toHaveBeenCalledTimes(2));
    expect(mocks.rpc.mock.calls[0][1].p_id).toBe(mocks.rpc.mock.calls[1][1].p_id);
  });
});
