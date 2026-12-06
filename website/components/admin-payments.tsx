"use client";
import { useActionState, useState } from "react";
import { giveFreeSubscription, refreshRelease, setDownload, setPayments, type DownloadState, type GiftState, type PaymentsState } from "@/app/admin/actions";
import { CopyButton } from "@/components/copy-button";

type Plan = { id: string; name: string };

/** Admin → Payments: a payment link per plan, and where Stripe tells the site people paid. */
export function PaymentsForm({ links, portal, secretSet, secretFromEnv, webhookUrl, prices }: {
  links: Record<string, string>; portal: string; secretSet: boolean; secretFromEnv: boolean; webhookUrl: string; prices: { id: string; name: string; label: string }[];
}) {
  const [state, action, pending] = useActionState<PaymentsState, FormData>(setPayments, undefined);
  const both = !!links["kinelight"] && !!links["kinelight-pro"];
  const on = (both || links["kinelight-pro"] || links["kinelight"]) && secretSet;
  return (
    <form action={action} className="card space-y-4 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-medium">Payments</h2>
        <span className={`chip ${on ? "chip-ok" : "chip-warm"}`}>{on ? (both ? "Taking payments for both plans" : "Taking payments for one plan") : !secretSet ? "Add the webhook secret" : "Add the payment links"}</span>
      </div>
      <p className="text-sm text-muted">Make one Stripe Payment Link per plan, at the prices on the website. Stripe tells this site when someone pays; the amount decides the plan, and their activation code appears on their Subscriptions page — already live.</p>
      {prices.map((p) => (
        <label key={p.id} className="block space-y-1.5"><span className="label">{p.name} — {p.label}/month payment link</span>
          <input name={p.id === "kinelight" ? "link_kinelight" : "link_pro"} defaultValue={links[p.id] ?? ""} placeholder="https://buy.stripe.com/…" className="input font-mono text-sm" inputMode="url" />
        </label>
      ))}
      <label className="block space-y-1.5"><span className="label">Customer portal link — billing and changing plan</span>
        <input name="portal" defaultValue={portal} placeholder="https://billing.stripe.com/p/login/…" className="input font-mono text-sm" inputMode="url" />
      </label>
      <label className="block space-y-1.5"><span className="label">Webhook signing secret</span>
        <input name="secret" type="password" autoComplete="off" disabled={secretFromEnv} placeholder={secretFromEnv ? "Set in Vercel" : secretSet ? "Set — paste a new one to replace" : "whsec_…"} className="input font-mono text-sm" />
      </label>
      <div className="rounded-xl border border-line bg-bg p-4 text-sm">
        <p className="label">Set up in Stripe</p>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-dim">
          <li>Product catalogue: one product per plan, monthly, at {prices.map((p) => `${p.label} (${p.name})`).join(" and ")}.</li>
          <li>A Payment Link for each. After payment → redirect to <span className="font-mono text-muted">{webhookUrl.replace("/api/stripe/webhook", "/subscriptions?paid=1")}</span></li>
          <li>Settings → Billing → Customer portal: turn on “Customers can switch plans” with both products, then copy the portal link here.</li>
          <li>Developers → Webhooks → add this endpoint:</li>
        </ol>
        <div className="mt-2 flex flex-wrap items-center gap-2"><code className="break-all font-mono text-xs">{webhookUrl}</code><CopyButton text={webhookUrl} /></div>
        <p className="mt-2 text-dim">Events: checkout.session.completed, checkout.session.async_payment_succeeded, invoice.paid, invoice.payment_failed, customer.subscription.updated, customer.subscription.deleted, charge.refunded, charge.dispute.created</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save payments"}</button>
        {secretSet && !secretFromEnv && <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" name="clearSecret" value="1" /> Remove the secret</label>}
        {state && <p role="status" className={`text-sm ${state.ok ? "text-ok" : "text-bad"}`}>{state.message}</p>}
      </div>
    </form>
  );
}

/** Admin → Downloads: the Mac app's download link, version and requirements. */
type DownloadProps = {
  url: string; version: string; notes: string; macos: string; chip: string; size: string;
  source: "github" | "link"; repo: string; page: string; fileName: string; published: string; problem: "" | "none" | "nofile" | "unreachable";
};

/** Admin → Downloads: the newest GitHub release (default) or a link of your own, plus the requirements shown with it. */
export function DownloadForm({ d, link, newRelease }: { d: DownloadProps; link: { url: string; version: string; size: string }; newRelease: string }) {
  const [state, action, pending] = useActionState<DownloadState, FormData>(setDownload, undefined);
  const [check, checkAction, checking] = useActionState<DownloadState, FormData>(refreshRelease, undefined);
  const [source, setSource] = useState(d.source);
  const gh = source === "github";
  const live = d.source === "github" ? !!d.fileName : !!d.url;
  const when = d.published ? new Date(d.published).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <div className="space-y-4">
      <form action={action} className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-medium">Download for Mac</h2>
          <span className={`chip ${live ? "chip-ok" : "chip-warm"}`}>{live ? `Live${d.version ? ` — ${d.version}` : ""}` : "No download yet"}</span>
        </div>
        <div className="role-pick" role="radiogroup" aria-label="Where the download comes from">
          <label className={gh ? "on" : ""}><input type="radio" name="source" value="github" checked={gh} onChange={() => setSource("github")} />
            <b>Newest GitHub release</b><span>From {d.repo} — publish a release and it’s offered here automatically</span></label>
          <label className={!gh ? "on" : ""}><input type="radio" name="source" value="link" checked={!gh} onChange={() => setSource("link")} />
            <b>My own link</b><span>A .dmg on Dropbox, Google Drive or any file host</span></label>
        </div>
        {gh ? (
          <div className="rounded-xl border border-line p-4 text-sm">
            {d.source === "github" && d.fileName ? (
              <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[8rem_1fr]">
                <dt className="text-dim">Release</dt><dd>{d.version || "—"}</dd>
                <dt className="text-dim">File</dt><dd className="font-mono text-xs leading-6">{d.fileName}{d.size ? ` · ${d.size}` : ""}</dd>
                {when && <><dt className="text-dim">Published</dt><dd>{when}</dd></>}
              </dl>
            ) : (
              <p className="text-warm">{d.problem === "none" ? "No release on GitHub yet." : d.problem === "nofile" ? "The newest release has no .dmg attached — add one on GitHub." : d.problem === "unreachable" ? "GitHub didn’t answer just now — people are sent to the releases page meanwhile." : "Save to switch to GitHub releases."}</p>
            )}
            <p className="mt-3 text-dim">New version: on GitHub press <b className="text-fg">Draft a new release</b>, attach the .dmg and publish — it appears here within 5 minutes (or press Check GitHub now).</p>
          </div>
        ) : (
          <>
            <label className="block space-y-1.5"><span className="label">Download link (.dmg)</span>
              <input name="url" defaultValue={link.url} placeholder="https://…/Kinelight-0.1.0-arm64.dmg" className="input font-mono text-sm" inputMode="url" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5"><span className="label">Version</span><input name="version" defaultValue={link.version} placeholder="0.1.0" className="input" /></label>
              <label className="block space-y-1.5"><span className="label">File size</span><input name="size" defaultValue={link.size} placeholder="311 MB" className="input" /></label>
            </div>
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5"><span className="label">macOS</span><input name="macos" defaultValue={d.macos} className="input" /></label>
          <label className="block space-y-1.5"><span className="label">Mac</span><input name="chip" defaultValue={d.chip} className="input" /></label>
        </div>
        <label className="block space-y-1.5"><span className="label">What’s new {gh ? "(if the release has no notes)" : "(optional)"}</span>
          <textarea name="notes" defaultValue={d.source === "link" ? d.notes : ""} rows={3} maxLength={2000} className="input min-h-24 py-2" placeholder="One line per change" />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
          {d.url && <a href={d.url} target="_blank" rel="noreferrer" className="btn btn-sm">Test the download</a>}
          {state && <p role="status" className={`text-sm ${state.ok ? "text-ok" : "text-bad"}`}>{state.message}</p>}
        </div>
      </form>
      {gh && (
        <form action={checkAction} className="flex flex-wrap items-center gap-2">
          <button className="btn btn-sm" disabled={checking}>{checking ? "Checking…" : "Check GitHub now"}</button>
          {d.page && <a href={d.page} target="_blank" rel="noreferrer" className="btn btn-sm">Release page</a>}
          <a href={newRelease} target="_blank" rel="noreferrer" className="btn btn-sm">Publish a new version</a>
          {check && <span role="status" className="text-sm text-ok">{check.message}</span>}
        </form>
      )}
    </div>
  );
}

/** Admin → Give a free subscription: by email; shows the code once. */
export function GiftForm({ plans, defaultPlan }: { plans: Plan[]; defaultPlan: string }) {
  const [state, action, pending] = useActionState<GiftState, FormData>(giveFreeSubscription, undefined);
  return (
    <form action={action} className="card space-y-4 p-6">
      <h2 className="font-medium">Give a free subscription</h2>
      <p className="text-sm text-muted">No payment. It appears on their Subscriptions page — straight away if they have an account, or as soon as they sign up with this email. Use your own email to try the whole process for free.</p>
      <label className="block space-y-1.5"><span className="label">Their email</span>
        <input name="email" type="email" required placeholder="name@school.org" className="input" />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5"><span className="label">Plan</span>
          <select name="plan" defaultValue={defaultPlan} className="input">{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
        <label className="block space-y-1.5"><span className="label">Months</span>
          <input name="months" type="number" min={0} max={120} defaultValue={12} className="input" title="0 = no end date" />
        </label>
      </div>
      <label className="block space-y-1.5"><span className="label">Note (optional)</span>
        <input name="note" maxLength={500} placeholder="e.g. Demo for Stagecraft Academy" className="input" />
      </label>
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? "Making…" : "Give subscription"}</button>
      {state && !state.ok && <p role="alert" className="text-sm text-bad">{state.message}</p>}
      {state?.ok && (
        <div role="status" className="rounded-xl border border-[#1f4a30] p-4 text-sm">
          <p className="text-ok">{state.owned ? `Added to ${state.email}’s account.` : `Made for ${state.email}.`}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2"><span className="font-mono tracking-[0.12em] text-fg">{state.code}</span><CopyButton text={state.code} /></div>
          <p className="mt-2 text-dim">{state.owned ? "It’s on their Subscriptions page now." : "It waits on their Subscriptions page until they sign up with this email — or send them the code."}</p>
        </div>
      )}
    </form>
  );
}
