import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTeacherLoans } from "@/store/useTeacherStore";
import type { TeacherLoan } from "@/types";

const mocks = vi.hoisted(() => ({ save: vi.fn(), existing: vi.fn(), order: vi.fn(), log: vi.fn(), from: vi.fn(), update: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@/lib/appLogger", () => ({ writeAppLog: mocks.log }));
const loan: Omit<TeacherLoan,"id"> = { teacherId:"t1", amount:10000, remaining:10000, dateIssued:"2026-11-04", notes:"Loan", status:"active",
  repaymentType:"manual", repaymentMonth:null, repaymentPercentage:null, repaymentAmount:null, deductionStartMonth:null,
  paymentMode:"online", proofImageUrl:"proof" };
beforeEach(() => {
  vi.clearAllMocks(); mocks.order.mockResolvedValue({data:[],error:null});
  mocks.existing.mockResolvedValue({data:null,error:null}); mocks.update.mockResolvedValue({error:null});
  mocks.save.mockImplementation(async row => ({data:row,error:null}));
  mocks.from.mockReturnValue({insert:(row:unknown)=>({select:()=>({single:()=>mocks.save(row)})}),
    select:()=>({order:mocks.order,eq:()=>({maybeSingle:mocks.existing})}),update:()=>({eq:mocks.update})});
});
afterEach(cleanup);
describe("teacher loan request identity and atomic failures",()=>{
  it("saves the loan only with its request ID, mode, proof and unchanged repayment plan",async()=>{
    const {result}=renderHook(useTeacherLoans); await waitFor(()=>expect(result.current.loading).toBe(false));
    await act(async()=>{ const saved=await result.current.addLoan(loan,"request-1"); expect(saved?.paymentMode).toBe("online"); });
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({id:"request-1",amount:10000,payment_mode:"online",proof_image_url:"proof",repayment_type:"manual"}));
    expect(mocks.from.mock.calls.every(([table])=>table==='teacher_loans')).toBe(true);
  });
  it("recognizes an exact ID replay, including numeric API strings, without logging another payment",async()=>{
    const {result}=renderHook(useTeacherLoans); await waitFor(()=>expect(result.current.loading).toBe(false));
    await act(()=>result.current.addLoan(loan,"same-id"));
    const saved=mocks.save.mock.calls[0][0];
    mocks.save.mockResolvedValueOnce({data:null,error:{code:"23505",message:"duplicate"}});
    mocks.existing.mockResolvedValueOnce({data:{...saved,amount:"10000",remaining:"10000"},error:null});
    await act(()=>result.current.addLoan(loan,"same-id"));
    expect(mocks.log).toHaveBeenCalledOnce();
  });
  it("propagates Cash Book failure without reporting or logging a successful loan",async()=>{
    const {result}=renderHook(useTeacherLoans); await waitFor(()=>expect(result.current.loading).toBe(false));
    mocks.save.mockResolvedValueOnce({data:null,error:{code:"P0001",message:"Cash Book posting failed"}});
    await expect(result.current.addLoan(loan,"request-1")).rejects.toMatchObject({message:"Cash Book posting failed"});
    expect(mocks.log).not.toHaveBeenCalled();
  });
  it("rejects conflicting request IDs and failed source corrections",async()=>{
    const {result}=renderHook(useTeacherLoans); await waitFor(()=>expect(result.current.loading).toBe(false));
    mocks.save.mockResolvedValueOnce({data:null,error:{code:"23505",message:"conflict"}});
    mocks.existing.mockResolvedValueOnce({data:{id:"same-id",amount:1},error:null});
    await expect(result.current.addLoan(loan,"same-id")).rejects.toMatchObject({code:"23505"});
    mocks.update.mockResolvedValueOnce({error:{message:"Linked update failed"}});
    await expect(result.current.updateLoan("id",{amount:5000})).rejects.toMatchObject({message:"Linked update failed"});
    expect(mocks.log).not.toHaveBeenCalled();
  });
});
