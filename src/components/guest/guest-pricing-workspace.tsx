"use client";

import Link from "next/link";
import { useState } from "react";
import { Building2, Check, Crown, Sparkles, Zap } from "lucide-react";
import {
  BILLING,
  PLANNED_NOTE,
  PLAN_FEATURES,
  PLAN_LIMITS,
  PLAN_PRICES,
  type PlanId,
} from "@/lib/plans";
import BillingComingSoonModal from "@/app/dashboard/subscription/billing-coming-soon-modal";

const tiers: { id: PlanId; name: string; description: string; icon: typeof Zap }[] = [
  {
    id: "free",
    name: "Free",
    description: "Personal sandboxes and basic architecture planning.",
    icon: Zap,
  },
  {
    id: "plus",
    name: "Plus",
    description: "More AI requests and larger project teams.",
    icon: Sparkles,
  },
  {
    id: "pro",
    name: "Pro",
    description: "For active engineering teams with larger projects.",
    icon: Crown,
  },
  {
    id: "enterprise",
    name: "Enterprise",
    description: "Custom terms for large organizations.",
    icon: Building2,
  },
];

export default function GuestPricingWorkspace() {
  const [interval, setInterval] = useState<"monthly" | "annual">("monthly");
  const [selectedTier, setSelectedTier] = useState<PlanId | null>(null);

  return (
    <div className="space-y-8 pb-16">
      <header className="dash-enter max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-neutral-400 dark:text-neutral-500">
          Plans &amp; Quotas
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-900 dark:text-white sm:text-4xl">
          Pricing &amp; Account Tiers
        </h1>
        <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
          Start immediately in your browser, or create a free account to sync projects to the cloud
          and unlock AI generation.
        </p>
      </header>

      <p className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-600 dark:border-[#283548] dark:bg-[#1e2634] dark:text-neutral-300">
        {BILLING.note} Create a free account anytime to save your browser canvas to the cloud.
      </p>

      <div role="group" aria-label="Billing interval" className="flex justify-center gap-2">
        {(["monthly", "annual"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={interval === value}
            onClick={() => setInterval(value)}
            className={`cursor-pointer rounded-lg border px-4 py-2 text-xs font-medium ${interval === value ? "border-blue-600 bg-blue-600 text-white" : "border-neutral-200 text-neutral-600 dark:border-[#283548] dark:text-neutral-300"}`}
          >
            {value === "monthly" ? "Monthly" : "Annual · Save 20%"}
          </button>
        ))}
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {tiers.map((tier) => {
          const price = tier.id === "enterprise" ? null : PLAN_PRICES[tier.id];
          return (
            <article
              key={tier.id}
              className={`relative flex flex-col justify-between rounded-2xl bg-white p-6 shadow-xs dark:bg-[#161d27] ${tier.id === "plus" ? "border-2 border-blue-500 shadow-lg shadow-blue-500/10" : "border border-neutral-200 dark:border-[#283548]"}`}
            >
              {tier.id === "plus" && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-md bg-blue-600 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
                  Recommended
                </span>
              )}
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  {tier.name}
                </h3>
                <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  {tier.description}
                </p>
                <div className="mt-5 text-3xl font-extrabold tracking-tight text-neutral-900 dark:text-white">
                  {price?.[interval] || "Custom"}
                  <span className="ml-1 text-xs font-normal text-neutral-400">
                    {price ? "/ month" : "/ volume"}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                  {tier.id === "free"
                    ? "Free forever"
                    : !price
                      ? "Terms agreed individually"
                      : interval === "annual"
                        ? `Planned: ${price.annualTotal}/year`
                        : "Planned: billed monthly"}
                </p>
                <ul className="mt-6 space-y-3 text-xs text-neutral-600 dark:text-neutral-300">
                  {PLAN_FEATURES[tier.id].map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-8 border-t border-neutral-100 pt-4 dark:border-[#283548]">
                {tier.id === "free" ? (
                  <Link
                    href="/signup"
                    className="flex min-h-11 w-full items-center justify-center rounded-lg bg-neutral-900 px-3 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-neutral-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  >
                    Create free account
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSelectedTier(tier.id)}
                    className="min-h-11 w-full cursor-pointer rounded-lg border border-neutral-200 bg-white px-3 py-2.5 text-xs font-semibold text-neutral-900 transition-colors hover:bg-neutral-50 dark:border-[#283548] dark:bg-[#1e2634] dark:text-white dark:hover:bg-[#283548]"
                  >
                    {tier.id === "enterprise" ? "Contact us" : "Get notified"}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <p className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
        {PLANNED_NOTE}
      </p>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-neutral-900 dark:text-white">Plan limits</h2>
        <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-[#283548]">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Currently enforced plan limits</caption>
            <thead>
              <tr>
                <th scope="col" className="p-4">
                  Capability
                </th>
                {tiers.map((tier) => (
                  <th key={tier.id} scope="col" className="p-4">
                    {tier.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(["aiRequests", "members"] as const).map((limit) => (
                <tr key={limit} className="border-t border-neutral-200 dark:border-[#283548]">
                  <th scope="row" className="p-4 font-medium">
                    {limit === "aiRequests" ? "AI requests" : "Members per project"}
                  </th>
                  {tiers.map((tier) => (
                    <td key={tier.id} className="p-4">
                      {tier.id === "enterprise" ? "Unlimited" : PLAN_LIMITS[tier.id][limit]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <BillingComingSoonModal
        isOpen={selectedTier !== null}
        selectedPlan={selectedTier}
        onClose={() => setSelectedTier(null)}
      />
    </div>
  );
}
