import Link from "next/link";
import { FaqList } from "@/components/mocks";
import { PlanPicker } from "@/components/plans";
import { Requirements } from "@/components/download-card";
import { downloadSettings } from "@/lib/downloads";
import { FAQ } from "@/lib/content";
import { FEATURES, PLANS, money, planInfo } from "@/lib/plans";
import { applyLivePrices } from "@/lib/prices";

export async function generateMetadata() {
  await applyLivePrices(); // prices can be changed in Admin
  return {
    title: "Pricing",
    description: `Kinelight is ${money(planInfo("kinelight")!.price)} a month for control and patching, or ${money(planInfo("kinelight-pro")!.price)} a month for Kinelight Pro: busk, shows, pyro, the iPad & phone remote, second screens, networking and tracking.`,
  };
}

const STEPS = [
  ["Subscribe", "Choose a plan and pay by card. Your activation code appears on your Subscriptions page, already live."],
  ["Download for Mac", "Download Kinelight from your account and put it on your main Mac (and your backup, if you have one)."],
  ["Sign in from the app", "Open Kinelight, press Sign in, choose main or backup. That’s it — it works offline from then on."],
];

export default async function PricingPage() {
  await applyLivePrices(); // prices can be changed in Admin
  const faqs = FAQ.find((g) => g.title.startsWith("Subscription"))?.items ?? [];
  const req = await downloadSettings();
  return (
    <>
      <section className="page-hero">
        <div className="grid-floor absolute inset-0 opacity-50" />
        <div className="beam warm" style={{ left: "44%", ["--a" as string]: "-10deg", ["--b" as string]: "10deg" }} />
        <div className="wrap relative text-center">
          <p className="kicker">Pricing</p>
          <h1>Two plans. Switch any time.</h1>
          <p className="lead mx-auto max-w-xl">Kinelight for control and patching. Kinelight Pro for everything else it does. Both include a main Mac and a backup Mac.</p>
        </div>
      </section>

      <section className="section pt-0" id="plans">
        <div className="wrap narrow-wide reveal"><PlanPicker /></div>
      </section>

      <section className="section">
        <div className="wrap narrow-wide">
          <header className="sec-head reveal"><p className="kicker">Compare</p><h2>What each plan switches on.</h2></header>
          <div className="card overflow-hidden reveal">
            <table className="t compare">
              <thead><tr><th>Feature</th>{PLANS.map((p) => <th key={p.id} className="text-center">{p.name}<span>{money(p.price)}/month</span></th>)}</tr></thead>
              <tbody>
                {FEATURES.map((f) => (
                  <tr key={f.key}>
                    <td><p>{f.name}</p><p className="text-sm text-dim">{f.description}</p></td>
                    {PLANS.map((p) => <td key={p.id} className="text-center">{p.features.includes(f.key) ? <span className="cmp-yes" aria-label="Included">✓</span> : <span className="cmp-no" aria-label="Not included">—</span>}</td>)}
                  </tr>
                ))}
                <tr><td><p>Main Mac + backup Mac</p><p className="text-sm text-dim">Swap them any time, in the app or on your account</p></td>{PLANS.map((p) => <td key={p.id} className="text-center"><span className="cmp-yes">✓</span></td>)}</tr>
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-center text-sm text-muted">Change plan whenever you like from your Subscriptions page — Kinelight unlocks or locks the extras on your Macs within half a minute, never in the middle of the lights.</p>
        </div>
      </section>

      <section className="section">
        <div className="wrap split">
          <div className="reveal">
            <p className="kicker">What you need</p>
            <h2>A Mac, your lights and a node.</h2>
            <p className="lead">Kinelight runs on the Mac — Windows isn’t available yet.</p>
            <Requirements d={req} />
          </div>
          <div className="reveal">
            <ol className="steps steps-col">
              {STEPS.map(([t, d], i) => <li key={t} style={{ ["--i" as string]: i }}><span>{i + 1}</span><h3>{t}</h3><p>{d}</p></li>)}
            </ol>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap narrow">
          <header className="sec-head reveal"><p className="kicker">Billing</p><h2>Subscription questions.</h2></header>
          <FaqList items={faqs} />
          <p className="mt-8 text-center"><Link href="/faq" className="btn">All questions</Link></p>
        </div>
      </section>
    </>
  );
}
