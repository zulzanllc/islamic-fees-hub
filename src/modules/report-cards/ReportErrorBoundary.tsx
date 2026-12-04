import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
export class ReportErrorBoundary extends Component<{
    children: ReactNode;
}, {
    failed: boolean;
}> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    render() {
        if (!this.state.failed)
            return this.props.children;
        return <section className="space-y-4">
        <h1 className="text-2xl font-bold">Report Cards</h1>
        <p role="alert">Report Cards could not be opened. Reload to try again.</p>
        <Button onClick={() => window.location.reload()}>Reload Report Cards</Button>
        </section>;
    }
}
