"use client";
import { useActionState } from "react";
import { requestSubscription, type SubState } from "@/app/activate/actions";
import { money } from "@/lib/plans";

export function SubscribeForm({ plans }: { plans: { id: string; name: string; price: number }[] }) {
  const [state, action, pending] = useActionState<SubState, FormData>(requestSubscription, undefined);
  if (state?.ok) return <p className="rounded-xl border border-line p-4 text-sm"><span className="text-ok">Request sent.</span> We’ll email you to set up billing and send your activation code.</p>;
  return (
    <form action={action} className="space-y-3">
      <select name="plan" defaultValue="kinelight-pro" className="input" aria-label="Plan">
        {plans.map((p) => <option key={p.id} value={p.id}>{p.name} — {money(p.price)}/month</option>)}
      </select>
      <input name="org" placeholder="School, company or show (optional)" className="input" maxLength={120} />
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? "Sending…" : "Start my subscription"}</button>
      {state?.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
    </form>
  );
}
