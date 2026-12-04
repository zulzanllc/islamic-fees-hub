import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import Students from "@/pages/Students";
import Teachers from "@/pages/Teachers";

const mocks=vi.hoisted(()=>({add:vi.fn(),update:vi.fn(),error:vi.fn(),success:vi.fn()}));
vi.mock("sonner",()=>({toast:{error:mocks.error,success:mocks.success,info:vi.fn()}}));
vi.mock("@/hooks/useAuth",()=>({useAuth:()=>({isAdmin:true,permissions:{canEditStudents:true,canEditFees:true,canEditTeachers:true}})}));
vi.mock("@/hooks/useClasses",()=>({useClasses:()=>({classNames:["Class A"]})}));
vi.mock("@/components/StudentCsvImport",()=>({default:()=>null}));
vi.mock("@/components/TeacherCsvImport",()=>({default:()=>null}));
vi.mock("@/store/useStore",()=>({
 useStudents:()=>({students:[{id:"old",name:"Ali Hassan",nameUniquenessEnforced:false,studentCode:"S1",guardianName:"",contact:"",classGrade:"Class A",enrollmentDate:"2026-01-01",monthlyFee:5000,status:"active"}],addStudent:mocks.add,updateStudent:mocks.update}),
 usePayments:()=>({payments:[]}),useFeeStructures:()=>({fees:[]}),
}));
vi.mock("@/store/useTeacherStore",()=>({useTeachers:()=>({teachers:[{id:"old",name:"Ali Hassan",nameUniquenessEnforced:false,joiningDate:"2026-01-01",monthlySalary:43000,perMinuteSalary:0,contact:"",cnic:"",status:"active"}],addTeacher:mocks.add,updateTeacher:mocks.update})}));
beforeEach(()=>{vi.clearAllMocks();mocks.add.mockResolvedValue(undefined);mocks.update.mockResolvedValue(undefined);HTMLElement.prototype.scrollIntoView=vi.fn();localStorage.clear();});
afterEach(cleanup);
function teacherForm(name:string){render(<MemoryRouter><Teachers/></MemoryRouter>);fireEvent.click(screen.getByRole("button",{name:"Add Teacher"}));const dialog=screen.getByRole("dialog");fireEvent.change(within(dialog).getByLabelText("Name"),{target:{value:name}});return dialog;}
function studentForm(name:string){
 render(<MemoryRouter><Students/></MemoryRouter>);fireEvent.click(screen.getByRole("button",{name:"Add Student"}));const dialog=screen.getByRole("dialog");
 fireEvent.change(within(dialog).getByLabelText("Full Name *"),{target:{value:name}});
 fireEvent.keyDown(within(dialog).getAllByRole("combobox")[0],{key:"Enter"});fireEvent.click(screen.getByRole("option",{name:"Class A"}));
 fireEvent.change(within(dialog).getAllByRole("spinbutton")[0],{target:{value:"5000"}});return dialog;
}
describe("future duplicate names in entry forms",()=>{
 it("keeps a duplicate teacher registration open and does not write",()=>{
  const dialog=teacherForm(" ALI   HASSAN ");fireEvent.click(within(dialog).getByRole("button",{name:"Add Teacher"}));
  expect(mocks.error).toHaveBeenCalledWith(expect.stringMatching(/already exists/));expect(mocks.add).not.toHaveBeenCalled();expect(dialog).toBeInTheDocument();
 });
 it("keeps a duplicate student registration open and does not write",()=>{
  const dialog=studentForm(" ALI   HASSAN ");fireEvent.click(within(dialog).getByRole("button",{name:"Add Student"}));
  expect(mocks.error).toHaveBeenCalledWith(expect.stringMatching(/already exists/));expect(mocks.add).not.toHaveBeenCalled();expect(dialog).toBeInTheDocument();
 });
 it("shows server conflicts without clearing a teacher's entered details or claiming success",async()=>{
  mocks.add.mockRejectedValueOnce(new Error("A teacher with this name already exists."));const dialog=teacherForm("New Teacher");
  fireEvent.click(within(dialog).getByRole("button",{name:"Add Teacher"}));await waitFor(()=>expect(mocks.error).toHaveBeenCalled());
  expect(mocks.success).not.toHaveBeenCalled();expect(within(dialog).getByLabelText("Name")).toHaveValue("New Teacher");
 });
 it("shows server conflicts without closing a student form",async()=>{
  mocks.add.mockRejectedValueOnce(new Error("A student with this name already exists."));const dialog=studentForm("New Student");
  fireEvent.click(within(dialog).getByRole("button",{name:"Add Student"}));await waitFor(()=>expect(mocks.error).toHaveBeenCalled());
  expect(within(dialog).getByLabelText("Full Name *")).toHaveValue("New Student");
 });
 it("leaves existing teacher edits exempt and waits for their actual save",async()=>{
  render(<MemoryRouter><Teachers/></MemoryRouter>);const row=screen.getByText("Ali Hassan").closest("tr")!;fireEvent.click(within(row).getAllByRole("button")[1]);
  const dialog=screen.getByRole("dialog");fireEvent.click(within(dialog).getByRole("button",{name:"Update Teacher"}));
  await waitFor(()=>expect(mocks.update).toHaveBeenCalledWith("old",expect.objectContaining({name:"Ali Hassan"})));
  await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
 });
});
