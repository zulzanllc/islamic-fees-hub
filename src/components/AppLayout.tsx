import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";

export function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full overflow-hidden">
        <AppSidebar />
        <main className="min-w-0 flex-1 flex flex-col">
          <header className="h-14 flex items-center border-b border-border px-4 bg-card shrink-0">
            <SidebarTrigger />
            <span className="ml-3 text-sm font-medium text-muted-foreground">
              Admin Panel
            </span>
          </header>
          <div className="min-w-0 flex-1 overflow-auto p-4 sm:p-6">{children}</div>
        </main>
      </div>
    </SidebarProvider>
  );
}
