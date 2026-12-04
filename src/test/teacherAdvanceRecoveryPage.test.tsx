import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TeacherAdvances from "@/pages/TeacherAdvances";
import type { TeacherAdvance } from "@/store/useTeacherAdvances";

const mocks=vi.hoisted(()=>({add:vi.fn(),update:vi.fn(),remove:vi.fn(),advances:[] as TeacherAdvance[],enabled:true}));
vi.mock("@/store/useTeacherStore",()=>({
  useTeachers:()=>({teachers:[{id:"t1",name:"Iqbal",contact:"",cnic:"",status:"active",joiningDate:"2026-01-01",monthlySalary:30000}]}),
  useTeacherSalarySettings:()=>({settings:{annualIncrementPercentage:0,advanceRecoveryEnabled:mocks.enabled}}),
  useTeacherSalaries:()=>({loading:false,salaries:[{id:"oct-salary",teacherId:"t1",month:"2026-10",baseSalary:30000,netPaid:30000,loanDeduction:0,attendanceDeduction:0,otherDeduction:0,bonusAmount:0}]}),
}));
vi.mock("@/store/useTeacherAdvances",()=>({useTeacherAdvances:()=>({advances:mocks.advances,loading:false,addAdvance:mocks.add,updateAdvance:mocks.update,deleteAdvance:mocks.remove})}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({permissions:{canPaySalaries:true,canEditSalaries:true}})}));
vi.mock("@/components/ProofUpload",()=>({default:()=>null}));
function open(){
  render(<MemoryRouter><TeacherAdvances/></MemoryRouter>);
  fireEvent.click(screen.getByRole("button",{name:"Issue Advance Salary"}));
  const dialog=screen.getByRole("dialog");
  fireEvent.keyDown(within(dialog).getAllByRole("combobox")[0],{key:"Enter"});
  fireEvent.click(screen.getByRole("option",{name:"Iqbal"}));
  return dialog;
}
beforeEach(()=>{
  vi.useFakeTimers({toFake:["Date"]}); vi.setSystemTime(new Date("2026-10-31T12:00:00"));
  vi.clearAllMocks(); HTMLElement.prototype.scrollIntoView=vi.fn();
  mocks.enabled=true; mocks.advances=[]; mocks.add.mockResolvedValue(null);
});
afterEach(()=>{cleanup();vi.useRealTimers();});
describe("Advance Salary recovery month",()=>{
  it("suggests November for Iqbal while preserving the 31 October payment date",async()=>{
    const dialog=open();
    expect(screen.getByLabelText("Date Given")).toHaveValue("2026-10-31");
    expect(screen.getByLabelText("Deduction Month")).toHaveValue("2026-11");
    fireEvent.change(within(dialog).getByRole("spinbutton"),{target:{value:"5000"}});
    fireEvent.click(within(dialog).getByRole("button",{name:"Issue Advance"}));
    await waitFor(()=>expect(mocks.add).toHaveBeenCalledOnce());
    expect(mocks.add.mock.calls[0][0]).toMatchObject({teacherId:"t1",month:"2026-10",dateGiven:"2026-10-31",deductionMonth:"2026-11",amount:5000});
  });
  it("refuses a settled deduction month before submitting",()=>{
    const dialog=open();
    fireEvent.change(screen.getByLabelText("Deduction Month"),{target:{value:"2026-10"}});
    fireEvent.change(within(dialog).getByRole("spinbutton"),{target:{value:"5000"}});
    fireEvent.click(within(dialog).getByRole("button",{name:"Issue Advance"}));
    expect(mocks.add).not.toHaveBeenCalled();
  });
  it("keeps a failed request ID on retry and blocks concurrent issue clicks",async()=>{
    mocks.add.mockResolvedValueOnce({message:"Response lost"}); const dialog=open();
    fireEvent.change(within(dialog).getByRole("spinbutton"),{target:{value:"5000"}});
    fireEvent.click(within(dialog).getByRole("button",{name:"Issue Advance"}));
    await waitFor(()=>expect(within(dialog).getByRole("button",{name:"Issue Advance"})).toBeEnabled());
    let finish!:(value:null)=>void;
    mocks.add.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));
    const button=within(dialog).getByRole("button",{name:"Issue Advance"});
    fireEvent.click(button);fireEvent.click(button);
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(mocks.add.mock.calls[0][1]).toBe(mocks.add.mock.calls[1][1]);
    await act(async()=>finish(null));
  });
  it("shows paid and deduction months separately with recovery balances",()=>{
    mocks.advances=[{id:"a1",teacherId:"t1",month:"2026-10",dateGiven:"2026-10-31",deductionMonth:"2026-11",amount:5000,recoveredAmount:2000,paymentMode:"cash",notes:"",proofImageUrl:""}];
    render(<MemoryRouter><TeacherAdvances/></MemoryRouter>);
    const row=screen.getByText("Iqbal").closest("tr")!;
    for(const value of ["2026-10","2026-11","Rs. 2,000","Rs. 3,000","Partial"]) expect(within(row).getByText(value)).toBeInTheDocument();
  });
});
