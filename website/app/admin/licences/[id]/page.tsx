import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { allFeatures, allPlans, featureKeys, machinesFor } from "@/lib/licence";
import { ago, day } from "@/lib/format";
import { CopyButton } from "@/components/copy-button";
import { releaseLicence, resetMac, setLicenceFeature, updateLicence } from "../../actions";


export default async function LicencePage({ params }: PageProps<"/admin/licences/[id]">) {
  await requireAdmin();
  const { id } = await params;
  const d = db();
  const [l] = await d.select().from(schema.licences).where(eq(schema.licences.id, id));
  if (!l) notFound();
  const [plans, features, overrides, macs, effective, planRows] = await Promise.all([
    allPlans(), allFeatures(),
    d.select().from(schema.licenceFeatures).where(eq(schema.licenceFeatures.licenceId, id)),
    machinesFor(id), featureKeys(l),
    d.select().from(schema.planFeatures).where(eq(schema.planFeatures.planId, l.planId)),
  ]);
  const inPlan = new Set(planRows.map((r) => r.featureKey));
  const mode = new Map(overrides.map((o) => [o.featureKey, o.mode]));
  const eff = new Set(effective);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-12 sm:px-6">
      <Link href="/admin" className="text-sm text-muted hover:text-fg">← All licences</Link>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <p className="label">Licence</p>
          <h1 className="mt-1 font-mono text-2xl">…{l.codeHint}</h1>
          <p className="mt-1 text-sm text-dim">{l.id} · batch {l.batch || "—"} · made {day(l.createdAt)}</p>
        </div>
        <div className="ml-auto text-right text-sm">
          <p>{l.ownerEmail ?? <span className="text-muted">Not activated</span>}</p>
          {l.activatedAt && <p className="text-dim">Activated {day(l.activatedAt)}</p>}
        </div>
      </div>

      {(l.codeDisplay || l.stripeSubscriptionId || l.stripeCustomerId) && (
        <section className="card grid gap-4 p-6 text-sm sm:grid-cols-3">
          {l.codeDisplay && <div><p className="label">Activation code</p><div className="mt-1.5 flex flex-wrap items-center gap-2"><span className="font-mono tracking-[0.1em]">{l.codeDisplay}</span><CopyButton text={l.codeDisplay} /></div><p className="mt-1 text-xs text-dim">Shown to the owner on their Subscriptions page.</p></div>}
          {l.stripeSubscriptionId && <div><p className="label">Stripe subscription</p><a className="mt-1.5 block break-all font-mono text-xs text-muted underline-offset-4 hover:underline" href={`https://dashboard.stripe.com/subscriptions/${l.stripeSubscriptionId}`} target="_blank" rel="noreferrer">{l.stripeSubscriptionId}</a></div>}
          {l.stripeCustomerId && <div><p className="label">Stripe customer</p><a className="mt-1.5 block break-all font-mono text-xs text-muted underline-offset-4 hover:underline" href={`https://dashboard.stripe.com/customers/${l.stripeCustomerId}`} target="_blank" rel="noreferrer">{l.stripeCustomerId}</a></div>}
        </section>
      )}

      <form action={updateLicence} className="card grid gap-4 p-6 sm:grid-cols-3">
        <input type="hidden" name="id" value={l.id} />
        <label className="space-y-1.5"><span className="label">Plan</span>
          <select name="plan" defaultValue={l.planId} className="input">{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
        <label className="space-y-1.5"><span className="label">Status</span>
          <select name="status" defaultValue={l.status} className="input">
            <option value="unused">Unused</option><option value="active">Active</option><option value="revoked">Switched off</option>
          </select>
        </label>
        <label className="space-y-1.5"><span className="label">Ends (blank = never)</span>
          <input name="expires" type="date" defaultValue={l.expiresAt?.toISOString().slice(0, 10) ?? ""} className="input" />
        </label>
        <label className="space-y-1.5"><span className="label">Main Macs</span>
          <input name="maxShow" type="number" min={0} max={10} defaultValue={l.maxShow} className="input" />
        </label>
        <label className="space-y-1.5"><span className="label">Backup Macs</span>
          <input name="maxEdit" type="number" min={0} max={10} defaultValue={l.maxEdit} className="input" />
        </label>
        <label className="space-y-1.5"><span className="label">Note</span>
          <input name="note" defaultValue={l.note} className="input" />
        </label>
        <div className="sm:col-span-3"><button className="btn btn-primary">Save</button></div>
      </form>

      <section className="card overflow-hidden">
        <div className="p-6 pb-2">
          <h2 className="font-medium">Features</h2>
          <p className="text-sm text-muted">Follow the plan, or switch a feature on or off for this licence only.</p>
        </div>
        <table className="t">
          <thead><tr><th>Feature</th><th>In plan</th><th>This licence</th><th>Result</th></tr></thead>
          <tbody>
            {features.map((f) => {
              const m = mode.get(f.key) ?? "";
              return (
                <tr key={f.key}>
                  <td>{f.name}</td>
                  <td className="text-muted">{inPlan.has(f.key) ? "Yes" : "No"}</td>
                  <td>
                    <form action={setLicenceFeature} className="flex gap-1">
                      <input type="hidden" name="id" value={l.id} />
                      <input type="hidden" name="feature" value={f.key} />
                      {[["", "Plan"], ["add", "On"], ["remove", "Off"]].map(([v, t]) => (
                        <button key={v} name="mode" value={v} className={`chip ${m === v ? "chip-on" : ""}`}>{t}</button>
                      ))}
                    </form>
                  </td>
                  <td>{eff.has(f.key) ? <span className="chip chip-ok">On</span> : <span className="chip">Off</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="card overflow-hidden">
        <h2 className="p-6 pb-2 font-medium">Macs</h2>
        <table className="t">
          <thead><tr><th>Name</th><th>Role</th><th>Linked</th><th>Last seen</th><th /></tr></thead>
          <tbody>
            {macs.length === 0 && <tr><td colSpan={5} className="text-muted">None linked.</td></tr>}
            {macs.map((m) => (
              <tr key={m.id}>
                <td>{m.name}<p className="font-mono text-xs text-dim">{m.machineId.slice(0, 18)}</p></td>
                <td>{m.role === "show" ? "Main Mac" : "Backup Mac"}</td>
                <td className="text-muted">{day(m.createdAt)}</td>
                <td className="text-muted">{ago(m.lastSeenAt)}</td>
                <td className="text-right">
                  <form action={resetMac}>
                    <input type="hidden" name="id" value={m.id} /><input type="hidden" name="licence" value={l.id} />
                    <button className="btn btn-sm btn-danger">Remove</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {l.ownerId && (
        <form action={releaseLicence} className="card flex flex-wrap items-center gap-4 p-6">
          <input type="hidden" name="id" value={l.id} />
          <div>
            <p className="font-medium">Release this code</p>
            <p className="text-sm text-muted">Unlinks the account and every Mac so the code can be used again.</p>
          </div>
          <button className="btn btn-danger ml-auto">Release</button>
        </form>
      )}
    </div>
  );
}
