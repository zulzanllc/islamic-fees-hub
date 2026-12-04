import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanPersonName, personNameKey, validatePersonName, validateNewPersonBatch, personWriteError } from "@/lib/personNames";
import { useStudents } from "@/store/useStore";
import { useTeachers } from "@/store/useTeacherStore";

const mocks=vi.hoisted(()=>({from:vi.fn(),order:vi.fn(),insert:vi.fn(),single:vi.fn(),update:vi.fn(),eq:vi.fn(),log:vi.fn()}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:(...args:any[])=>mocks.from(...args)}}));
vi.mock("@/lib/appLogger",()=>({writeAppLog:(...args:any[])=>mocks.log(...args)}));
const legacy={id:"old",name:"Ali Hassan",name_uniqueness_enforced:false,status:"active",monthly_fee:5000,monthly_salary:43000,created_at:"2026-01-01",class_grade:"Class A",enrollment_date:"2026-01-01",joining_date:"2026-01-01"};
const student={name:"New Student",guardianName:"Guardian",contact:"",classGrade:"Class A",enrollmentDate:"2026-12-03",monthlyFee:5000,status:"active" as const};
const teacher={name:"New Teacher",contact:"",cnic:"",joiningDate:"2026-12-03",monthlySalary:43000,perMinuteSalary:0,status:"active" as const};
beforeEach(()=>{
 vi.clearAllMocks();mocks.order.mockResolvedValue({data:[legacy],error:null});mocks.single.mockResolvedValue({data:{...legacy,id:"new"},error:null});mocks.eq.mockResolvedValue({error:null});
 mocks.insert.mockReturnValue({select:()=>({single:mocks.single}),then:(resolve:any)=>Promise.resolve({error:null}).then(resolve)});
 mocks.update.mockReturnValue({eq:mocks.eq});mocks.from.mockReturnValue({select:()=>({order:mocks.order}),insert:mocks.insert,update:mocks.update});
});
afterEach(cleanup);
describe("future person name validation",()=>{
 it("matches case and whitespace while preserving spelling and canonical Unicode",()=>{
  expect(cleanPersonName("  Ali\u00a0  Hassan ")).toBe("Ali Hassan");expect(personNameKey("ALI\t HASSAN")).toBe("ali hassan");
  expect(personNameKey("Jose\u0301")).toBe(personNameKey("José"));expect(personNameKey("اقبال\u00a0صاحب")).toBe(personNameKey("اقبال صاحب"));
 });
 it("checks new records against legacy names but leaves legacy edits exempt",()=>{
  const old={id:"old",name:"Ali Hassan",nameUniquenessEnforced:false};
  expect(validatePersonName(" ali hassan ",[old],"student")?.message).toMatch(/already exists/);
  expect(validatePersonName("Ali Hassan",[{name:"Ali Hassan"}],"student")?.message).toMatch(/already exists/);
  expect(validatePersonName("Ali Hassan",[old,{id:"other",name:"Ali Hassan"}],"student","old")).toBeNull();
 });
 it("blocks future record renames to duplicates and permits their unchanged names",()=>{
  const people=[{id:"new",name:"New Teacher",nameUniquenessEnforced:true},{id:"old",name:"Ali Hassan"}];
  expect(validatePersonName("Ali Hassan",people,"teacher","new")?.message).toMatch(/already exists/);
  expect(validatePersonName(" NEW  TEACHER ",people,"teacher","new")).toBeNull();
 });
 it("rejects intra-file and existing-name import duplicates without fuzzy matching different names",()=>{
  expect(validateNewPersonBatch([{name:"Ali"},{name:" ali "}],[],"student")?.message).toMatch(/already exists/);
  expect(validateNewPersonBatch([{name:"Ali"}],[{name:"ALI"}],"teacher")?.message).toMatch(/already exists/);
  expect(validateNewPersonBatch([{name:"Ali Hassan"},{name:"Ali Hussain"}],[],"student")).toBeNull();
 });
 it("does not misreport other unique constraints as duplicate names",()=>{
  expect(personWriteError({code:"23505",message:"duplicate student code"},"student").message).toBe("duplicate student code");
 });
});
describe("student and teacher name write paths",()=>{
 it.each(["student","teacher"] as const)("rejects a duplicate %s before any write or success log",async(group)=>{
  const {result}=renderHook(()=>group==="student"?useStudents():useTeachers());
  await waitFor(()=>expect(result.current.loading).toBe(false));
  if(group==="student")await expect((result.current as ReturnType<typeof useStudents>).addStudent({...student,name:" ALI HASSAN "})).rejects.toThrow(/already exists/);
  else await expect((result.current as ReturnType<typeof useTeachers>).addTeacher({...teacher,name:" ALI HASSAN "})).rejects.toThrow(/already exists/);
  expect(mocks.insert).not.toHaveBeenCalled();expect(mocks.log).not.toHaveBeenCalled();
 });
 it("allows a legacy student edit, including an already shared name",async()=>{
  const {result}=renderHook(useStudents);await waitFor(()=>expect(result.current.loading).toBe(false));
  await act(()=>result.current.updateStudent("old",{name:"Ali Hassan",monthlyFee:6000}));
  expect(mocks.update).toHaveBeenCalledWith({name:"Ali Hassan",monthly_fee:6000});
 });
 it("checks protected future renames in the store",async()=>{
  mocks.order.mockResolvedValue({data:[legacy,{...legacy,id:"new",name:"Future Student",name_uniqueness_enforced:true}],error:null});
  const {result}=renderHook(useStudents);await waitFor(()=>expect(result.current.loading).toBe(false));
  await expect(result.current.updateStudent("new",{name:"Ali Hassan"})).rejects.toThrow(/already exists/);expect(mocks.update).not.toHaveBeenCalled();
 });
 it("propagates a server-side registration conflict without logging success",async()=>{
  mocks.single.mockResolvedValue({data:null,error:{code:"23505",message:"A student with this name already exists."}});
  const {result}=renderHook(useStudents);await waitFor(()=>expect(result.current.loading).toBe(false));
  await expect(result.current.addStudent(student)).rejects.toThrow(/already exists/);expect(mocks.log).not.toHaveBeenCalled();
 });
 it.each(["student","teacher"] as const)("rejects duplicate names inside a %s CSV batch without inserting rows",async(group)=>{
  const {result}=renderHook(()=>group==="student"?useStudents():useTeachers());await waitFor(()=>expect(result.current.loading).toBe(false));
  let error:any;
  if(group==="student")error=await (result.current as ReturnType<typeof useStudents>).bulkAddStudents([student,{...student,name:" new  student "}]);
  else error=await (result.current as ReturnType<typeof useTeachers>).bulkAddTeachers([teacher,{...teacher,name:" new  teacher "}]);
  expect(error.message).toMatch(/already exists/);expect(mocks.insert).not.toHaveBeenCalled();
 });
 it("reports update failures without writing a success audit",async()=>{
  mocks.eq.mockResolvedValue({error:{message:"Permission denied"}});
  const {result}=renderHook(useTeachers);await waitFor(()=>expect(result.current.loading).toBe(false));
  await expect(result.current.updateTeacher("old",{contact:"123"})).rejects.toThrow(/Permission denied/);expect(mocks.log).not.toHaveBeenCalled();
 });
});
