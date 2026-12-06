import Link from "next/link";
import { isAdmin, requireUser } from "@/lib/auth";
import { allPlans, includedKeys, isLive, planSummary, subscriptionsFor, type Subscription } from "@/lib/licence";
import { paymentSettings } from "@/lib/stripe";
import { downloadSettings } from "@/lib/downloads";
import { AccountNav } from "@/components/account-nav";
import { SubscriptionCard } from "@/components/subscription-card";
import { PaidRefresher } from "@/components/paid-refresher";
import { SetupNotice } from "@/components/setup-notice";
import { DownloadCard } from "@/components/download-card";
import { PlanPicker } from "@/components/plans";
import { since } from "@/lib/format";
import { freeForMe } from "./actions";
import { applyLivePrices } from "@/lib/prices";

export const metadata = { title: "Subscriptions" };

export default async function SubscriptionsPage({ searchParams }: PageProps<"/subscriptions">) {
  await applyLivePrices(); // prices can be changed in Admin
  const u = await requireUser();
  const sp = await searchParams;
  const paid = sp.paid === "1";
  const dl = typeof sp.download === "string" ? sp.download : "";
  let subs: Subscription[];
  let planName: (id: string) => string;
  let included: Record<string, string[]>;
  let plan: Awaited<ReturnType<typeof planSummary>>;
  try {
    const [rows, plans, summary] = await Promise.all([subscriptionsFor(u.userId, u.email), allPlans(), planSummary(u.userId)]);
    subs = rows;
    plan = summary;
    planName = (id) => plans.find((p) => p.id === id)?.name ?? id;
    included = Object.fromEntries(await Promise.all(rows.map(async (r) => [r.id, await includedKeys(r)] as const)));
  } catch (e) {
    console.error(e);
    return <SetupNotice what="Subscriptions" detail="Payments and codes are being switched on. Check back soon." />;
  }
  const [{ portal, link }, admin, download] = await Promise.all([paymentSettings(), isAdmin(), downloadSettings()]);
  const hasLive = subs.some((s) => !s.claimable && isLive(s));
  const fresh = subs.some((s) => s.batch === "Stripe" && since(s.createdAt) < 10 * 60_000);

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
      <AccountNav active="/subscriptions" plan={plan} />
      <p className="label mt-10">Account</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Subscriptions</h1>
      <p className="mt-1 text-muted">Your plan, what it switches on, your activation code and the download, all in one place.</p>

      {paid && (
        <div className={`mt-8 rounded-2xl border p-5 ${fresh ? "border-[#1f4a30]" : "border-line"}`}>
          {fresh
            ? <p><span className="text-ok">Payment received — you’re subscribed.</span> Your activation code is below and it’s already live on this account. Next: download Kinelight, open it and press Sign in.</p>
            : <><PaidRefresher /><p><span className="text-warm">Thanks — we’re just hearing back from Stripe.</span> Your code appears here within a few seconds; this page checks again by itself.</p></>}
        </div>
      )}
      {dl === "subscribe" && <p className="mt-8 rounded-2xl border border-line p-5 text-sm"><span className="text-warm">The download comes with a subscription.</span> Choose a plan below and the Download button appears straight away.</p>}
      {dl === "soon" && <p className="mt-8 rounded-2xl border border-line p-5 text-sm"><span className="text-warm">The Mac download is being put up.</span> Check back shortly — the button below switches on by itself.</p>}

      {(hasLive || subs.length > 0) && <div className="mt-10"><DownloadCard d={download} live={hasLive} /></div>}

      {subs.length === 0 ? (
        <section id="plans" className="card mt-10 p-8 sm:p-10">
          <h2 className="text-xl font-medium">Choose a plan</h2>
          <p className="mt-2 max-w-xl text-muted">Both include a main Mac and a backup Mac. Pay by card through Stripe and your code appears here straight away — then download Kinelight and sign in.</p>
          <div className="mt-6"><PlanPicker /></div>
          <p className="mt-5 text-sm text-muted">Been given a code? <Link href="/account" className="text-fg underline underline-offset-4">Enter it here</Link>.</p>
          {!link && <p className="mt-2 text-sm text-dim">Card payments are being switched on — until then “Subscribe” lets you ask for a subscription.</p>}
          {admin && <AdminFree />}
        </section>
      ) : (
        <div className="mt-6 space-y-6">
          {subs.map((s) => <SubscriptionCard key={s.id} s={s} planName={planName(s.planId)} portal={portal} included={included[s.id] ?? []} />)}
          {!hasLive && !subs.some((s) => s.claimable) && (
            <section id="plans" className="card p-8"><h2 className="text-lg font-medium">Start a new subscription</h2><div className="mt-5"><PlanPicker compact /></div></section>
          )}
        </div>
      )}
    </div>
  );
}

function AdminFree() {
  return (
    <form action={freeForMe} className="mt-8 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line-2 p-4">
      <p className="text-sm text-muted"><span className="chip chip-warm mr-2">Admin</span>Try everything without paying: add a free Kinelight Pro subscription to this account.</p>
      <button className="btn btn-sm ml-auto">Add free subscription</button>
    </form>
  );
}
