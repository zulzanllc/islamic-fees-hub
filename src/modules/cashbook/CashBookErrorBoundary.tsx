import { Component, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

export class CashBookErrorBoundary extends Component<{
  children: ReactNode;
  onReload?: () => void;
}, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="space-y-4">
      <h1 className="text-2xl font-bold text-foreground">Cash Book</h1>
      <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
        Cash Book could not be opened. Reload the page to try again.
      </div>
      <Button variant="outline" onClick={this.props.onReload ?? (() => window.location.reload())}>
        <RefreshCw className="mr-2 h-4 w-4" />Reload Cash Book
      </Button>
    </section>;
  }
}
