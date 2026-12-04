import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentLoansTab from "@/modules/cashbook/student-loans/StudentLoansTab";
import CashBookPage from "@/modules/cashbook/CashBookPage";
import { loanStatus, studentBalances, type LoanData } from "@/modules/cashbook/student-loans/model";

const mocks=vi.hoisted(()=>({data:{} as LoanData,load:vi.fn(),issue:vi.fn(),repay:vi.fn(),cashRun:vi.fn(),cashSave:vi.fn(),cashLoad:vi.fn()}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({user:{id:"staff"},permissions:{canManageCashBook:true}})}));
vi.mock("@/modules/cashbook/student-loans/repository",()=>({loadStudentLoans:()=>mocks.load(),issueStudentLoan:(...args:unknown[])=>mocks.issue(...args),repayStudentLoan:(...args:unknown[])=>mocks.repay(...args)}));
vi.mock("@/modules/cashbook/repository",()=>({saveCashBookTransaction:mocks.cashSave,loadCashBook:mocks.cashLoad,addCashBookOption:vi.fn(),deleteCashBookRecord:vi.fn(),saveCashBookCustomer:vi.fn(),saveCashBookSettings:vi.fn()}));
vi.mock("@/modules/cashbook/useCashBook",()=>({useCashBook:()=>({allowed:true,isPending:false,isFetching:false,saving:false,run:mocks.cashRun,refetch:vi.fn(),data:{customers:[],categories:[],paymentModes:[],settings:{business_name:"School",currency:"PKR"},transactions:[{id:"cash",type:"cash_in",amount:5000,transaction_date:"2026-01-01",transaction_time:"09:00",customer_id:null,customer_name:"Cash entry",category:"Other",payment_mode:"Cash",remarks:"Original financial record"}]}})}));

const studentId="00000000-0000-4000-8000-000000000001";
const loanId="11111111-0000-4000-8000-000000000001";
function open(integrated=false){
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  render(<QueryClientProvider client={client}><TooltipProvider>{integrated?<CashBookPage/>:<StudentLoansTab/>}</TooltipProvider></QueryClientProvider>);
}
async function chooseStudent(){
  await screen.findByText("Student Loan Register");
  fireEvent.click(screen.getByRole("combobox",{name:"Student"}));
  const input=screen.getByPlaceholderText("Search student name, code or class…");
  fireEvent.change(input,{target:{value:"S1"}});
  fireEvent.click(screen.getByRole("option",{name:/S1/}));
}
function enterAmount(value:string){fireEvent.change(screen.getByLabelText("Amount (Rs.)"),{target:{value}});}
beforeEach(()=>{
  vi.clearAllMocks();vi.stubGlobal("ResizeObserver",class{observe(){}unobserve(){}disconnect(){}});HTMLElement.prototype.scrollIntoView=vi.fn();
  mocks.data={students:[{id:studentId,name:"Ali",student_code:"S1",class_name:"Class A",status:"active"},{id:"second",name:"احمد",student_code:"S2",class_name:"Class B",status:"inactive"}],loans:[{id:loanId,student_id:studentId,student_reference:studentId,student_name:"Ali",student_code:"S1",class_name:"Class A",amount:1000.30,issued_on:"2026-01-01",notes:"Loan for books",recorded_by:"staff",created_at:"2026-01-01T09:00:00Z"}],repayments:[{id:"first-repayment",loan_id:loanId,amount:400.10,paid_on:"2026-01-02",notes:"First repayment",recorded_by:"staff",created_at:"2026-01-02T09:00:00Z"}]};
  mocks.load.mockImplementation(async()=>structuredClone(mocks.data));
  mocks.issue.mockImplementation(async(input,id)=>{mocks.data.loans.push({...mocks.data.loans[0],id,amount:input.amount,issued_on:input.date,notes:input.notes,created_at:new Date().toISOString()});});
  mocks.repay.mockImplementation(async(input,id)=>{mocks.data.repayments.push({id,loan_id:input.loanId,amount:input.amount,paid_on:input.date,notes:input.notes,recorded_by:"staff",created_at:new Date().toISOString()});});
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

describe("Independent student loan UI",()=>{
  it("loads all students including inactive students and searches names or codes",async()=>{
    open();await screen.findByText("Student Loan Register");
    expect(screen.getByText("احمد")).toBeInTheDocument();
    expect(screen.getByText("Outstanding Loans").parentElement).toHaveTextContent("600.2");
    fireEvent.click(screen.getByRole("combobox",{name:"Student"}));
    const input=screen.getByPlaceholderText("Search student name, code or class…");
    await waitFor(()=>expect(input).toHaveFocus());
    fireEvent.change(input,{target:{value:"احمد"}});
    expect(screen.queryByRole("option",{name:/S1/})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option",{name:/S2/}));
    expect(screen.getByText("This student has no recorded loans.")).toBeInTheDocument();
  });
  it("saves a loan and retries a failed save with the same request ID",async()=>{
    mocks.issue.mockRejectedValueOnce(new Error("Connection interrupted"));
    open();await chooseStudent();
    fireEvent.click(screen.getByRole("button",{name:"Issue Student Loan"}));enterAmount("500");
    fireEvent.click(screen.getByRole("button",{name:"Save Loan"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Connection interrupted");
    fireEvent.click(screen.getByRole("button",{name:"Save Loan"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.issue).toHaveBeenCalledTimes(2);
    expect(mocks.issue.mock.calls[0][1]).toBe(mocks.issue.mock.calls[1][1]);
    expect(mocks.issue.mock.calls[1][0]).toMatchObject({studentId,amount:500});
    await waitFor(()=>expect(screen.getByText("Outstanding Loans").parentElement).toHaveTextContent("1,100.2"));
  });
  it("records partial and full repayment and retains the complete student history",async()=>{
    open();await chooseStudent();
    fireEvent.click(screen.getByRole("button",{name:"Record repayment for LN-11111111"}));enterAmount("100");
    fireEvent.click(screen.getByRole("button",{name:"Save Repayment"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(()=>expect(screen.getByText("Outstanding Loans").parentElement).toHaveTextContent("500.2"));
    fireEvent.click(screen.getByRole("button",{name:"Record repayment for LN-11111111"}));enterAmount("500.20");
    fireEvent.click(screen.getByRole("button",{name:"Save Repayment"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Record repayment for LN-11111111"})).toBeDisabled());
    expect(screen.getAllByText("Fully repaid")).toHaveLength(2);
    expect(screen.getAllByText("Repayment")).toHaveLength(3);
    expect(mocks.repay.mock.calls[0][0].loanId).toBe(loanId);
  });
  it("blocks overpayment before sending a write",async()=>{
    open();await chooseStudent();
    fireEvent.click(screen.getByRole("button",{name:"Record repayment for LN-11111111"}));enterAmount("1000");
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent("exceeds");expect(mocks.repay).not.toHaveBeenCalled();
  });
  it("blocks duplicate submits and closing during an uncertain save",async()=>{
    let finish!:()=>void;mocks.issue.mockReturnValueOnce(new Promise<void>(resolve=>{finish=resolve;}));
    open();await chooseStudent();fireEvent.click(screen.getByRole("button",{name:"Issue Student Loan"}));enterAmount("100");
    fireEvent.click(screen.getByRole("button",{name:"Save Loan"}));fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    expect(mocks.issue).toHaveBeenCalledOnce();expect(screen.getByRole("button",{name:"Cancel"})).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"),{key:"Escape"});expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async()=>finish());
  });
  it("keeps Cash Book totals and transaction operations separate when issuing a student loan",async()=>{
    open(true);
    expect(await screen.findByText("Original financial record")).toBeInTheDocument();
    const cashIn=screen.getByRole("heading",{name:"Cash In"}).closest("div[class*=rounded]")!.textContent;
    fireEvent.mouseDown(screen.getByRole("tab",{name:"Loans"}),{button:0,ctrlKey:false});
    await chooseStudent();
    expect(screen.queryByRole("heading",{name:"Cash In"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Issue Student Loan"}));enterAmount("50");
    fireEvent.click(screen.getByRole("button",{name:"Save Loan"}));await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.mouseDown(screen.getByRole("tab",{name:"Entries"}),{button:0,ctrlKey:false});
    expect(screen.getByRole("heading",{name:"Cash In"}).closest("div[class*=rounded]")).toHaveTextContent(cashIn!);
    expect(screen.getByText("Original financial record")).toBeInTheDocument();
    expect(mocks.cashRun).not.toHaveBeenCalled();expect(mocks.cashSave).not.toHaveBeenCalled();expect(mocks.cashLoad).not.toHaveBeenCalled();
  });
});

describe('Student loan calculations',()=>{
  it('preserves cents when combined loan totals exceed JavaScript safe integer limits',()=>{
    const loans=Array.from({length:100},(_,index)=>({...mocks.data.loans[0],id:`large-${index}`,amount:999999999999.99}));
    const [balance]=studentBalances({...mocks.data,students:[],loans,repayments:[]});
    expect(balance.borrowed).toBe(9999999999999900n);
    expect(balance.outstanding).toBe(balance.borrowed);
  });
  it('keeps balances cent-accurate and retains archived student histories',()=>{
    const balances=studentBalances({...mocks.data,students:[]});
    expect(balances[0]).toMatchObject({borrowed:100030n,repaid:40010n,outstanding:60020n,available:false});
    expect(loanStatus(100030n,40010n)).toBe('Partially repaid');
    expect(loanStatus(100030n,100030n)).toBe('Fully repaid');
    expect(loanStatus(100030n,0n)).toBe('Not repaid');
  });
});
