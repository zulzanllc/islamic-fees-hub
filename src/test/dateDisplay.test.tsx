import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateInput } from "@/components/DateInput";
import { formatPortalDate, formatPortalDateTime } from "@/lib/formatDate";
import { getDashboardDateRange } from "@/lib/dashboardDateRange";

afterEach(cleanup);
describe("consistent portal date displays", () => {
  it("formats ISO, numeric and already formatted dates without modifying their calendar day", () => {
    for (const value of ["2026-11-28", "28-11-2026", "28-Nov-2026"]) expect(formatPortalDate(value)).toBe("28-Nov-2026");
    expect(formatPortalDate("2026-01-01")).toBe("01-Jan-2026");
    expect(formatPortalDate("2024-02-29")).toBe("29-Feb-2024");
  });
  it("handles missing and invalid dates without displaying an incorrect date", () => {
    for (const value of [null, undefined, "", "2026-02-30", "2026-02-29", "invalid"]) expect(formatPortalDate(value, "Not recorded")).toBe("Not recorded");
  });
  it("uses Pakistan time for timestamps, including UTC day boundaries and three-letter September", () => {
    expect(formatPortalDate("2026-11-27T23:30:00Z")).toBe("28-Nov-2026");
    expect(formatPortalDateTime("2026-11-27T23:30:15Z", undefined, true)).toBe("28-Nov-2026, 04:30:15 PKT");
    expect(formatPortalDate("2026-09-03T01:00:00Z")).toBe("03-Sep-2026");
  });
  it("formats dashboard labels while preserving ISO boundaries and range ordering", () => {
    const range = getDashboardDateRange({ mode:"custom", year:"2026", month:"2026-11", startDate:"2026-11-28", endDate:"2026-11-30" });
    expect(range).toMatchObject({ startDate:"2026-11-28", endDate:"2026-11-30", label:"28-Nov-2026 to 30-Nov-2026" });
  });
  it("shows named dates in an entry/filter field while sending ISO values to the existing handlers", () => {
    const changed=vi.fn();
    function Example() { const [value,setValue]=useState("2026-11-28"); return <DateInput aria-label="Payment Date" value={value} onValueChange={iso=>{changed(iso);setValue(iso);}} />; }
    render(<Example/>);
    const input=screen.getByLabelText("Payment Date");
    expect(input).toHaveAttribute("type","date"); expect(input).toHaveValue("2026-11-28");
    expect(screen.getByText("28-Nov-2026")).toBeInTheDocument();
    fireEvent.change(input,{target:{value:"2026-12-03"}});
    expect(changed).toHaveBeenLastCalledWith("2026-12-03");
    expect(screen.getByText("03-Dec-2026")).toBeInTheDocument();
    fireEvent.change(input,{target:{value:""}});
    expect(changed).toHaveBeenLastCalledWith(""); expect(screen.getByText("dd-MMM-yyyy")).toBeInTheDocument();
  });
  it("preserves native required/min/max restrictions and disabled field behavior", () => {
    render(<DateInput aria-label="Refund Date" value="2026-11-28" min="2026-11-01" max="2026-12-03" required disabled />);
    const input=screen.getByLabelText("Refund Date");
    expect(input).toBeRequired(); expect(input).toBeDisabled();
    expect(input).toHaveAttribute("min","2026-11-01");expect(input).toHaveAttribute("max","2026-12-03");
  });
  it("updates the visible label for an uncontrolled field without changing the native event", () => {
    const changed=vi.fn();render(<DateInput aria-label="Date" defaultValue="2026-11-28" onChange={e=>changed(e.target.value)}/>);
    fireEvent.change(screen.getByLabelText("Date"),{target:{value:"2026-12-03"}});
    expect(changed).toHaveBeenCalledWith("2026-12-03");expect(screen.getByText("03-Dec-2026")).toBeInTheDocument();
  });
});
