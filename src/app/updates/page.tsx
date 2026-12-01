import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedProfile, isAdminRole, isProfileComplete } from "@/lib/auth/session";
import GuestWorkspaceShell from "@/components/guest/guest-workspace-shell";
import UpdatesPage from "@/app/dashboard/updates/page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Updates — NovaStage",
  description: "Product release notes and workspace changelog for NovaStage.",
};

export default async function PublicUpdatesPage() {
  const session = await getAuthenticatedProfile();
  if (session?.user) {
    if (!isProfileComplete(session.profile)) {
      redirect("/onboarding");
    }
    const isAdmin = isAdminRole(session.roles) || isAdminRole(session.profile?.role);
    redirect(isAdmin ? "/admin" : "/dashboard/updates");
  }

  return (
    <GuestWorkspaceShell>
      <UpdatesPage />
    </GuestWorkspaceShell>
  );
}
