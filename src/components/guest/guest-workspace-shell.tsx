import DashboardSidebar from "@/app/dashboard/dashboard-sidebar";
import DashboardContentFrame from "@/app/dashboard/dashboard-content-frame";
import { MobileNavProvider } from "@/lib/mobile-nav-context";

export default function GuestWorkspaceShell({ children }: { children: React.ReactNode }) {
  return (
    <MobileNavProvider>
      <div className="dashboard-v2 flex min-h-0 h-[calc(100dvh-var(--announcement-height))] overflow-hidden bg-[#fafafa] text-neutral-900 dark:bg-[#0f141c] dark:text-[#f1f5f9] antialiased">
        <DashboardSidebar isGuest />
        <DashboardContentFrame>{children}</DashboardContentFrame>
      </div>
    </MobileNavProvider>
  );
}
