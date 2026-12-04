import { lazy, Suspense } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CashBookErrorBoundary } from "@/modules/cashbook/CashBookErrorBoundary";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Cash Book route error recovery", () => {
  it("keeps a failed dynamic import inside the Cash Book route and provides reload recovery", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reload = vi.fn();
    const FailedModule = lazy(async () => { throw new TypeError("Failed to fetch dynamically imported module"); });
    render(<div><nav>Portal navigation</nav><CashBookErrorBoundary onReload={reload}>
      <Suspense fallback={<p>Loading Cash Book...</p>}><FailedModule /></Suspense>
    </CashBookErrorBoundary></div>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Cash Book could not be opened");
    expect(screen.getByText("Portal navigation")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload Cash Book" }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it("renders healthy Cash Book content normally", () => {
    render(<CashBookErrorBoundary><p>Cash Book entries</p></CashBookErrorBoundary>);
    expect(screen.getByText("Cash Book entries")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("contains render failures without removing the surrounding portal", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    function FailedScreen() { throw new Error("Unexpected screen error"); return null; }
    render(<div><nav>Portal navigation</nav><CashBookErrorBoundary><FailedScreen /></CashBookErrorBoundary></div>);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Portal navigation")).toBeInTheDocument();
  });
});
