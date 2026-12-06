import { requireUser } from "@/lib/auth";
import { allPlans, includedKeys, isLive, licenceForUser, machinesFor, type Licence } from "@/lib/licence";
import Link from "next/link";
import { AccountNav } from "@/components/account-nav";
import { CodeForm } from "@/components/code-form";
import { FeatureList, PlanPicker } from "@/components/plans";
import { DownloadCard } from "@/components/download-card";
import { downloadSettings } from "@/lib/downloads";
import { paymentSettings } from "@/lib/stripe";
import { money, planInfo } from "@/lib/plans";
import { SetupNotice } from "@/components/setup-notice";
import { ago, day, since } from "@/lib/format";
import { LiveRefresh } from "@/components/live-refresh";
import { ONLINE_MS, ROLE_HINT, ROLE_LABEL, ROLE_SHORT, otherRole, type Role } from "@/lib/roles";
import { removeMac, setMacRole } from "./actions";
import { applyLivePrices } from "@/lib/prices";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  await applyLivePrices(); // prices can be changed in Admin
  const u = await requireUser();
  let licence: Licence | null;
  let planName = "";
  try {
    licence = await licenceForUser(u.userId);
    if (licence) planName = (await allPlans()).find((p) => p.id === licence!.planId)?.name ?? licence.planId;
  } catch (e) {
    console.error(e);
    return <SetupNotice what="Your account" detail="Licences aren't connected yet. Check back soon." />;
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
      <AccountNav active="/account" plan={licence ? { name: planName, live: isLive(licence), planId: licence.planId } : null} />
      <div className="account-head mt-10">
        {u.imageUrl && <img src={u.imageUrl} alt="" width={64} height={64} />}
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight">{u.name ? `Hi ${u.name}` : "Your Kinelight"}</h1>
          <p className="mt-1 truncate text-muted">{[u.email, u.company].filter(Boolean).join(" · ")}</p>
        </div>
        <Link href="/profile" className="btn btn-sm ml-auto">Edit profile</Link>
      </div>
      {licence ? <LicenceView licence={licence} /> : <NoLicence />}
    </div>
  );
}

function NoLicence() {
  return (
    <div className="mt-10 space-y-6">
      <section id="plans" className="card p-8 sm:p-10">
        <h2 className="text-xl font-medium">Choose a plan</h2>
        <p className="mt-2 max-w-xl text-muted">Both include a main Mac and a backup Mac. Pay by card and your code appears on your Subscriptions page, already live — then download Kinelight and sign in.</p>
        <div className="mt-6"><PlanPicker /></div>
      </section>
      <section className="card p-8 sm:p-10">
        <h2 className="text-xl font-medium">Or enter an activation code</h2>
        <p className="mt-2 max-w-lg text-muted">
          It’s on the card in your APC mini box, or in your purchase email. It looks like
          <span className="font-mono text-fg"> KL-7Q4M-X2PD-9HRT</span>.
        </p>
        <div className="mt-6 max-w-xl"><CodeForm /></div>
      </section>
    </div>
  );
}

async function LicenceView({ licence }: { licence: Licence }) {
  const [keys, plans, macs, download, pay] = await Promise.all([
    includedKeys(licence), allPlans(), machinesFor(licence.id), downloadSettings(), paymentSettings(),
  ]);
  const plan = plans.find((p) => p.id === licence.planId);
  const live = isLive(licence);
  const pro = planInfo("kinelight-pro")!;
  const upgradeHref = licence.batch === "Stripe" && pay.portal ? pay.portal : "/subscribe?plan=kinelight-pro";
  const slots: { role: Role; max: number }[] = [{ role: "show", max: licence.maxShow }, { role: "edit", max: licence.maxEdit }];

  return (
    <div className="mt-10 space-y-6">
      <section className="card p-8">
        <div className="flex flex-wrap items-start gap-4">
          <div>
            <p className="label">Plan</p>
            <h2 className="mt-1 text-2xl font-medium">{plan?.name ?? licence.planId}</h2>
          </div>
          <span className={`chip ml-auto ${live ? "chip-ok" : "chip-bad"}`}>
            {live ? "Active" : licence.status === "revoked" ? "Switched off" : "Expired"}
          </span>
        </div>
        <div className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
          <Info k="Code" v={<Link href="/subscriptions" className="font-mono underline-offset-4 hover:underline">{licence.codeDisplay ?? `KL-…-${licence.codeHint}`}</Link>} />
          <Info k="Activated" v={day(licence.activatedAt)} />
          <Info k="Renews / ends" v={licence.expiresAt ? day(licence.expiresAt) : "No end date"} />
        </div>
      </section>

      <section className="card p-8">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-medium">{live ? "Switched on in the app" : "What your plan includes"}</h2>
          <Link href="/subscriptions" className="text-sm text-muted underline-offset-4 hover:text-fg hover:underline sm:ml-auto">Manage subscription</Link>
        </div>
        <div className="mt-5">
          <FeatureList on={keys} dim={!live}
            upgrade={live && licence.planId !== "kinelight-pro" ? (
              <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-[#5a4320] p-4">
                <p className="text-sm"><span className="text-warm">Locked in the app.</span> {pro.name} switches everything on for {money(pro.price)}/month — your Macs pick it up within half a minute.</p>
                <a href={upgradeHref} target={upgradeHref.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="btn btn-sm btn-primary sm:ml-auto">Upgrade to {pro.name}</a>
              </div>
            ) : null} />
        </div>
      </section>

      <DownloadCard d={download} live={live} />

      <section className="card p-8">
        <LiveRefresh every={5000} />
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-medium">Your Macs</h2>
          <span className="chip chip-ok"><span className="live-dot" />Live</span>
        </div>
        <p className="mt-1 text-sm text-muted">
          To add a Mac, open Kinelight on it and sign in. Swap main and backup here or in Kinelight → Settings → Account — the change reaches the Macs within half a minute.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {slots.map((s) => {
            const here = macs.filter((m) => m.role === s.role);
            const to = otherRole(s.role);
            return (
              <div key={s.role} className="rounded-xl border border-line p-5">
                <p className="font-medium">{ROLE_LABEL[s.role]}</p>
                <p className="mt-1 text-sm text-dim">{ROLE_HINT[s.role]}</p>
                <div className="mt-4 space-y-3">
                  {here.length === 0 && <p className="text-sm text-muted">Not linked yet</p>}
                  {here.map((m) => {
                    const online = since(m.lastSeenAt) < ONLINE_MS;
                    return (
                      <div key={m.id} className="flex flex-wrap items-center gap-3">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${online ? "bg-ok" : "bg-line-2"}`} aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="truncate">{m.name}</p>
                          <p className="text-xs text-dim">{online ? "Online now" : `Last seen ${ago(m.lastSeenAt)}`}</p>
                        </div>
                        <div className="ml-auto flex gap-2">
                          <form action={setMacRole}>
                            <input type="hidden" name="id" value={m.id} /><input type="hidden" name="role" value={to} />
                            <button className="btn btn-sm">Make {ROLE_SHORT[to].toLowerCase()}</button>
                          </form>
                          <form action={removeMac}>
                            <input type="hidden" name="id" value={m.id} />
                            <button className="btn btn-sm btn-danger">Remove</button>
                          </form>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {s.max > 1 && <p className="mt-3 text-xs text-dim">Up to {s.max}</p>}
              </div>
            );
          })}
        </div>
      </section>

      <section className="card p-8">
        <h2 className="text-lg font-medium">Have another code?</h2>
        <p className="mt-1 text-sm text-muted">An upgrade or replacement code goes here.</p>
        <div className="mt-4 max-w-lg"><CodeForm compact /></div>
      </section>
    </div>
  );
}

function Info({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <p className="text-dim">{k}</p>
      <p className="mt-0.5">{v}</p>
    </div>
  );
}
