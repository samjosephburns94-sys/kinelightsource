import Link from "next/link";
import { isLive, type Subscription } from "@/lib/licence";
import { CopyButton } from "@/components/copy-button";
import { FeatureList } from "@/components/plans";
import { day } from "@/lib/format";
import { money, planInfo } from "@/lib/plans";
import { claim } from "@/app/subscriptions/actions";

function state(s: Subscription) {
  if (s.claimable) return { label: "Waiting to be added", tone: "chip-warm" };
  if (s.status === "revoked") return { label: "Switched off", tone: "chip-bad" };
  if (isLive(s)) return { label: "Active", tone: "chip-ok" };
  return { label: "Ended", tone: "chip-bad" };
}

/** One subscription: plan, what it switches on, the activation code, dates, and changing or upgrading the plan. */
export function SubscriptionCard({ s, planName, portal, included }: { s: Subscription; planName: string; portal: string; included: string[] }) {
  const st = state(s);
  const live = isLive(s);
  const code = s.codeDisplay ?? `KL-…-${s.codeHint}`;
  const stripe = s.batch === "Stripe";
  const source = stripe ? "Card (Stripe)" : s.batch === "Gift" ? "Free — from Kinelight" : "Activation code";
  const basic = s.planId !== "kinelight-pro";
  const pro = planInfo("kinelight-pro")!;
  const upgradeHref = stripe && portal ? portal : "/subscribe?plan=kinelight-pro";
  return (
    <section className="card p-8">
      <div className="flex flex-wrap items-start gap-4">
        <div>
          <p className="label">Plan</p>
          <h2 className="mt-1 text-2xl font-medium">{planName}</h2>
          {planInfo(s.planId) && <p className="mt-0.5 text-sm text-muted">{money(planInfo(s.planId)!.price)}/month{stripe ? "" : " value"} · {planInfo(s.planId)!.tagline}</p>}
        </div>
        <span className={`chip ml-auto ${st.tone}`}>{st.label}</span>
      </div>

      <div className="mt-6 rounded-xl border border-line bg-bg p-4">
        <p className="label">Activation code</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className="font-mono text-lg tracking-[0.12em]">{code}</span>
          {s.codeDisplay && <CopyButton text={s.codeDisplay} />}
        </div>
        <p className="mt-2 text-sm text-dim">{s.claimable ? "Made for your email before you had an account — add it to start using it." : live ? "Already live on this account. You don’t need to type it anywhere: just sign in from the app." : "This code has ended."}</p>
      </div>

      <div className="mt-6 grid gap-4 text-sm sm:grid-cols-4">
        <Fact k="Started" v={s.activatedAt ? day(s.activatedAt) : "—"} />
        <Fact k={s.claimable ? "Ends" : live ? (stripe ? "Renews" : "Ends") : "Ended"} v={s.expiresAt ? day(s.expiresAt) : "No end date"} />
        <Fact k="Paid by" v={source} />
        <Fact k="Macs linked" v={`${s.macs} of ${s.maxShow + s.maxEdit}`} />
      </div>

      <div className="mt-7">
        <p className="label mb-3">{live ? "Switched on in the app" : "What this plan includes"}</p>
        <FeatureList on={included} dim={!live}
          upgrade={live && basic ? (
            <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-[#5a4320] p-4">
              <p className="text-sm"><span className="text-warm">Want the rest?</span> {pro.name} switches everything on for {money(pro.price)}/month.{stripe && !portal ? " (Cancel this one after you subscribe, so you’re not paying twice.)" : ""}</p>
              <a href={upgradeHref} target={upgradeHref.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="btn btn-sm btn-primary sm:ml-auto">Upgrade to {pro.name}</a>
            </div>
          ) : null} />
      </div>

      <div className="mt-7 flex flex-wrap gap-3">
        {s.claimable && <form action={claim}><input type="hidden" name="id" value={s.id} /><button className="btn btn-primary">Add to my account</button></form>}
        {!s.claimable && live && <Link href="/account" className="btn">Your Macs</Link>}
        {stripe && portal && <a href={portal} className="btn" target="_blank" rel="noreferrer">Change plan</a>}
        {stripe && portal && <a href={portal} className="btn" target="_blank" rel="noreferrer">Billing &amp; receipts</a>}
        {!live && !s.claimable && <a href={`/subscribe?plan=${s.planId}`} className="btn btn-primary">Subscribe again</a>}
      </div>
    </section>
  );
}

function Fact({ k, v }: { k: string; v: React.ReactNode }) {
  return <div><p className="text-dim">{k}</p><p className="mt-0.5">{v}</p></div>;
}
