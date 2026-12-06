import Link from "next/link";
import { connection } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { clerkReady, isAdmin } from "@/lib/auth";
import { planSummary } from "@/lib/licence";
import { Logo } from "@/components/logo";
import { UserMenu } from "@/components/user-menu";

const NAV = [["/features", "Features"], ["/features#looks", "Gobos"], ["/pyro", "Pyro"], ["/features#remote", "Remote"], ["/pricing", "Pricing"], ["/faq", "FAQ"]] as const;

export async function SiteHeader() {
  await connection();
  const ready = clerkReady();
  const userId = ready ? (await auth()).userId : null;
  const admin = userId ? await isAdmin() : false;
  const plan = userId ? await planSummary(userId).catch(() => null) : null;
  const planLabel = plan ? `${plan.name} — ${plan.live ? "active" : "not active"}` : "No plan yet — choose one";

  return (
    <header className="site-header">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <Logo className="h-7 w-7" />
          Kinelight
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-muted lg:flex" aria-label="Main">
          {NAV.map(([href, label]) => <Link key={href} href={href} className="hover:text-fg">{label}</Link>)}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {admin && <Link href="/admin" className="hidden text-sm text-muted hover:text-fg sm:inline">Admin</Link>}
          {userId ? (
            <>
              <Link href="/subscriptions" className="hidden text-sm text-muted hover:text-fg md:inline">Subscriptions</Link>
              <Link href="/account" className="btn btn-sm">Account</Link>
              <UserMenu admin={admin} planLabel={planLabel} />
            </>
          ) : (
            <>
              <Link href="/sign-in" className="text-sm text-muted hover:text-fg">Sign in</Link>
              <Link href="/activate" className="btn btn-sm btn-primary">Activate</Link>
            </>
          )}
          <details className="menu lg:hidden">
            <summary aria-label="Menu"><span /><span /></summary>
            <nav aria-label="Mobile">
              {NAV.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
              {userId ? <><Link href="/account">Your account</Link><Link href="/subscriptions">Subscriptions</Link><Link href="/profile">Profile</Link>{admin && <Link href="/admin">Admin</Link>}</> : <Link href="/sign-in">Sign in</Link>}
              {!userId && <Link href="/activate" className="menu-cta">Activate</Link>}
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
