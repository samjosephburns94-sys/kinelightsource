import Link from "next/link";
import { PlanChip } from "@/components/plans";

const TABS = [["/account", "Overview"], ["/subscriptions", "Subscriptions"], ["/profile", "Profile"]] as const;

/** The account pages' tabs, with the plan you're on at the end so it's always in view. */
export function AccountNav({ active, plan }: { active: "/account" | "/subscriptions" | "/profile"; plan?: { name: string; live: boolean; planId: string } | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <nav className="account-nav" aria-label="Your account">
        {TABS.map(([href, label]) => <Link key={href} href={href} aria-current={active === href ? "page" : undefined}>{label}</Link>)}
      </nav>
      {plan ? <Link href="/subscriptions" className="sm:ml-auto"><PlanChip {...plan} /></Link> : <Link href="/pricing" className="chip sm:ml-auto">No plan yet</Link>}
    </div>
  );
}
