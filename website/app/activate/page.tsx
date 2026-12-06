import Link from "next/link";
import { connection } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { SignUp } from "@clerk/nextjs";
import { clerkReady } from "@/lib/auth";
import { isLive, licenceForUser } from "@/lib/licence";
import { CodeForm } from "@/components/code-form";
import { SubscribeForm } from "@/components/subscribe-form";
import { PlanPicker } from "@/components/plans";
import { PLANS, cheapest, money } from "@/lib/plans";
import { paymentSettings } from "@/lib/stripe";
import { applyLivePrices } from "@/lib/prices";

export const metadata = { title: "Activate", description: "Make your Kinelight account, activate your subscription or code, and sign in from the app." };

type Step = "account" | "activate" | "app";

export default async function ActivatePage() {
  await applyLivePrices(); // prices can be changed in Admin
  await connection();
  const ready = clerkReady();
  const userId = ready ? (await auth()).userId : null;
  let live = false, dbDown = false;
  if (userId) {
    try { const l = await licenceForUser(userId); live = !!l && isLive(l); } catch { dbDown = true; }
  }
  const step: Step = !userId ? "account" : live ? "app" : "activate";
  const { link } = step === "activate" ? await paymentSettings() : { link: "" };

  return (
    <div className="auth-page">
      <div className="auth-side">
        <div className="beam" style={{ left: "18%", ["--a" as string]: "-12deg", ["--b" as string]: "10deg" }} />
        <div className="beam warm" style={{ left: "52%", ["--a" as string]: "8deg", ["--b" as string]: "-10deg", animationDuration: "12s" }} />
        <div className="relative">
          <p className="kicker">Activate Kinelight</p>
          <h1>Three steps to the stage.</h1>
          <ol className="act-steps">
            {([["account", "Make your account", "A username, your email and a password — it takes a minute."],
              ["activate", "Activate", `Choose a plan (from ${money(cheapest.price)}/month), or type in the code you were given.`],
              ["app", "Download & sign in", "Download Kinelight for Mac from your account, open it and press Sign in."]] as const).map(([k, t, d], i) => (
              <li key={k} data-state={k === step ? "now" : order(k) < order(step) ? "done" : "next"}>
                <span>{order(k) < order(step) ? "✓" : i + 1}</span>
                <div><b>{t}</b><p>{d}</p></div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="auth-main">
        {!ready ? (
          <div className="auth-card">
            <p className="chip chip-warm">Almost ready</p>
            <h2>Accounts open very soon</h2>
            <p className="text-muted">Sign-up is being switched on. In the meantime you can look round every feature and the FAQ.</p>
            <div className="hero-cta"><Link href="/features" className="btn btn-primary">See the features</Link><Link href="/faq" className="btn">FAQ</Link></div>
          </div>
        ) : step === "account" ? (
          <SignUp routing="hash" forceRedirectUrl="/activate" signInUrl="/sign-in?redirect_url=%2Factivate" />
        ) : step === "activate" ? (
          <div className="w-full max-w-2xl space-y-5">
            {dbDown && <p className="chip chip-warm">Activation is being switched on — try again shortly</p>}
            <div className="auth-card">
              <h2>Choose a plan</h2>
              <p className="text-muted">Both include a main Mac and a backup Mac. Your activation code appears on your Subscriptions page straight after paying — already live.</p>
              {link ? <PlanPicker compact /> : <SubscribeForm plans={PLANS.map(({ id, name, price }) => ({ id, name, price }))} />}
            </div>
            <div className="auth-card">
              <h2>I have an activation code</h2>
              <p className="text-muted">It looks like <span className="font-mono text-fg">KL-7Q4M-X2PD-9HRT</span>.</p>
              <CodeForm />
            </div>
          </div>
        ) : (
          <div className="auth-card max-w-lg">
            <p className="chip chip-ok">Active</p>
            <h2>You’re in. Now sign in from the app.</h2>
            <ol className="list-decimal space-y-2 pl-5 text-muted">
              <li><Link href="/subscriptions" className="text-fg underline underline-offset-4">Download Kinelight for Mac</Link> from your Subscriptions page.</li>
              <li>Open it — it waits, faded, for you to sign in.</li>
              <li>Press <span className="text-fg">Sign in</span>, then choose whether it’s your main or backup Mac.</li>
            </ol>
            <div className="hero-cta"><Link href="/subscriptions" className="btn btn-primary">Your subscription</Link><Link href="/account" className="btn">Your Macs</Link></div>
          </div>
        )}
      </div>
    </div>
  );
}

function order(s: Step) { return s === "account" ? 0 : s === "activate" ? 1 : 2; }
