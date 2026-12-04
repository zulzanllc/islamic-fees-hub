import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import TeacherDashboard from "@/pages/TeacherDashboard";

vi.mock("@/hooks/useTeacherSecurity", () => ({ useTeacherSecurity: () => ({ schedule: null, loading: false, refresh: async () => {} }) }));

const mocks=vi.hoisted(()=>({enabled:false}));
vi.mock("@/store/useTeacherStore",()=>({
  useTeachers:()=>({teachers:[]}), useTeacherSalaries:()=>({salaries:[]}), useTeacherLoans:()=>({loans:[]}),
  useTeacherShortHours:()=>({shortHours:[]}),
  useTeacherSalarySettings:()=>({settings:{annualIncrementPercentage:10,advanceRecoveryEnabled:mocks.enabled}}),
}));
vi.mock("@/store/useTeacherAdvances",()=>({useTeacherAdvances:()=>({advances:[]})}));
vi.mock("@/components/ui/chart",()=>({ChartContainer:()=>null,ChartTooltip:()=>null,ChartTooltipContent:()=>null}));
afterEach(cleanup);
describe("teacher dashboard advance entry point",()=>{
  it.each([false,true])("uses the protected Advance Salary screen with recovery enabled=%s",enabled=>{
    mocks.enabled=enabled;
    render(<MemoryRouter><TeacherDashboard /></MemoryRouter>);
    expect(screen.getByRole("link",{name:"Issue Advance Salary"})).toHaveAttribute("href","/teacher-advances");
    expect(screen.getByText("Teacher Dashboard")).toBeInTheDocument();
  });
});
