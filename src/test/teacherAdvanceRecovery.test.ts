import { describe, expect, it } from "vitest";
import { getAdvanceRecoveryDue, getLegacyAdvanceForMonth, getSalaryAdvanceDeduction, getSalaryRecoveryCorrection, suggestAdvanceDeductionMonth } from "@/lib/teacherAdvanceRecovery";
import { getTeacherPendingSalaryDetails } from "@/lib/teacherPendingSalary";
import { getTeacherLoansWithCalculatedBalance } from "@/lib/teacherLoanBalance";
import type { Teacher, TeacherLoan, TeacherSalary } from "@/types";

const teacher:Teacher={id:"t1",name:"Iqbal",contact:"",cnic:"",joiningDate:"2026-01-01",status:"active",monthlySalary:30000,perMinuteSalary:0};
const salary=(month:string,netPaid=30000,loanDeduction=0):TeacherSalary=>({id:month,teacherId:"t1",month,netPaid,loanDeduction,baseSalary:30000,attendanceDeduction:0,otherDeduction:0,bonusAmount:0,shortMinutes:0,datePaid:`${month}-30`,paymentMode:"cash",notes:"",receiptUrl:"",proofImageUrl:"",customAmount:0});
const advance={teacherId:"t1",month:"2026-10",deductionMonth:"2026-11",dateGiven:"2026-10-31",amount:5000,recoveredAmount:0};
describe("advance month selection and recovery calculations",()=>{
  it("suggests November after October has been paid without changing the payment month",()=>{
    expect(suggestAdvanceDeductionMonth([salary("2026-10")],"t1","2026-10-31")).toBe("2026-11");
    expect(advance.month).toBe("2026-10");
  });
  it("skips multiple settled months across a year boundary, but not a partial month",()=>{
    expect(suggestAdvanceDeductionMonth([salary("2026-12"),salary("2027-01")],"t1","2026-12-31")).toBe("2027-02");
    expect(suggestAdvanceDeductionMonth([salary("2026-10",10000)],"t1","2026-10-31")).toBe("2026-10");
  });
  it("caps recovery at salary capacity, keeps the remainder for later and excludes future dates",()=>{
    expect(getAdvanceRecoveryDue([advance],"t1","2026-11",2000,"2026-11-01")).toBe(2000);
    expect(getAdvanceRecoveryDue([{...advance,recoveredAmount:2000}],"t1","2026-12",30000,"2026-12-01")).toBe(3000);
    expect(getAdvanceRecoveryDue([advance],"t1","2026-10",30000,"2026-10-30")).toBe(0);
    expect(getAdvanceRecoveryDue([{...advance,recoveredAmount:5000}],"t1","2026-12",30000)).toBe(0);
  });
  it("does not add late tracked advances to legacy salary slips or loan deductions",()=>{
    const legacy={teacherId:"t1",month:"2026-10",amount:2000};
    expect(getLegacyAdvanceForMonth([legacy,advance],"t1","2026-10")).toBe(2000);
    expect(getSalaryAdvanceDeduction(salary("2026-10"),[legacy,advance])).toBe(2000);
    expect(getSalaryAdvanceDeduction({...salary("2026-11"),advanceDeductionSnapshot:4000},[advance])).toBe(4000);
    const loan:TeacherLoan={id:"l1",teacherId:"t1",amount:10000,remaining:10000,dateIssued:"2026-01-01",notes:"",status:"active",repaymentType:"custom_amount",repaymentAmount:2000,repaymentMonth:null,repaymentPercentage:null,deductionStartMonth:"2026-01"};
    const result=getTeacherLoansWithCalculatedBalance([loan],[{...salary("2026-11",23000,7000),advanceDeductionSnapshot:5000}],[advance]);
    expect(result[0].remaining).toBe(8000);
  });
  it("deducts the eligible advance from next-month pending salary only once",()=>{
    const next=getTeacherPendingSalaryDetails({teacher,month:"2026-11",salaries:[salary("2026-10")],loans:[],advances:[advance],annualIncrementPercentage:0});
    expect(next.pendingAmount).toBe(25000); expect(next.trackedAdvanceDeduction).toBe(5000);
    const paid=getTeacherPendingSalaryDetails({teacher,month:"2026-11",salaries:[{...salary("2026-11",25000,5000),advanceDeductionSnapshot:5000}],loans:[],advances:[{...advance,recoveredAmount:5000}],annualIncrementPercentage:0});
    expect(paid.pendingAmount).toBe(0); expect(paid.advanceTaken).toBe(5000); expect(paid.paymentAdvanceDeduction).toBe(0);
  });
  it("keeps top-up deductions separate from prior partial payments",()=>{
    const pending=getTeacherPendingSalaryDetails({teacher,month:"2026-11",salaries:[salary("2026-11",10000)],loans:[],advances:[advance],annualIncrementPercentage:0});
    expect(pending.pendingAmount).toBe(15000); expect(pending.paymentAdvanceDeduction).toBe(5000); expect(pending.paymentLoanDeduction).toBe(0);
    const topup=getTeacherPendingSalaryDetails({teacher,month:"2026-11",salaries:[{...salary("2026-11",10000,5000),advanceDeductionSnapshot:5000}],loans:[],advances:[{...advance,recoveredAmount:5000}],annualIncrementPercentage:0});
    expect(topup.pendingAmount).toBe(15000); expect(topup.paymentAdvanceDeduction).toBe(0);
  });
  it("allows a zero-cash recovery-only settlement to remain actionable",()=>{
    const pending=getTeacherPendingSalaryDetails({teacher,month:"2026-11",salaries:[salary("2026-11",25000)],loans:[],advances:[advance],annualIncrementPercentage:0});
    expect(pending.pendingAmount).toBe(0); expect(pending.trackedAdvanceDeduction).toBe(5000); expect(pending.status).toBe("partial");
  });
  it("releases only the recovery that no longer fits a salary correction",()=>{
    expect(getSalaryRecoveryCorrection({baseSalary:30000,bonusAmount:0,loanDeduction:5000,attendanceDeduction:0,otherDeduction:28000,advanceRecoveryAmount:5000,advanceDeductionSnapshot:5000})).toEqual({netPaid:0,loanDeduction:2000,advanceRecoveryAmount:2000,advanceDeductionSnapshot:2000});
  });
});
