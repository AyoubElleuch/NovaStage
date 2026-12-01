import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedProfile, isAdminRole, isProfileComplete } from "@/lib/auth/session";
import GuestWorkspaceShell from "@/components/guest/guest-workspace-shell";
import GuestPricingWorkspace from "@/components/guest/guest-pricing-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing — NovaStage",
  description: "Explore NovaStage plan limits, team capacities, and early beta pricing.",
};

export default async function PricingPage() {
  const session = await getAuthenticatedProfile();
  if (session?.user) {
    if (!isProfileComplete(session.profile)) {
      redirect("/onboarding");
    }
    const isAdmin = isAdminRole(session.roles) || isAdminRole(session.profile?.role);
    redirect(isAdmin ? "/admin" : "/dashboard/subscription");
  }

  return (
    <GuestWorkspaceShell>
      <GuestPricingWorkspace />
    </GuestWorkspaceShell>
  );
}
