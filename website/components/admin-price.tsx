"use client";
import { useActionState } from "react";
import { setPlanPrice, setStripeKey, type PriceState } from "@/app/admin/actions";

/** Admin → Plans & features: one plan's monthly price. */
export function PriceForm({ plan, name, price, stripe }: { plan: string; name: string; price: number; stripe: boolean }) {
  const [state, action, pending] = useActionState<PriceState, FormData>(setPlanPrice, undefined);
  return (
    <form action={action} className="mt-4 space-y-2" onSubmit={(e) => {
      const v = new FormData(e.currentTarget).get("price");
      if (!confirm(`Change ${name} to £${v}/month?${stripe ? " Stripe gets a new price and payment link straight away." : ""} New subscribers pay this; people already subscribed keep their current price.`)) e.preventDefault();
    }}>
      <input type="hidden" name="plan" value={plan} />
      <label className="block space-y-1.5">
        <span className="label">Monthly price</span>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">£</span>
            <input name="price" inputMode="decimal" defaultValue={Number.isInteger(price) ? String(price) : price.toFixed(2)} className="input pl-7 tabular-nums" aria-label={`${name} monthly price in pounds`} />
          </div>
          <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save price"}</button>
        </div>
      </label>
      {stripe ? <p className="text-xs text-dim">Changes Stripe too: a new price and payment link, and the old link switched off.</p>
        : <label className="flex items-center gap-2 text-xs text-dim"><input type="checkbox" name="siteOnly" value="1" /> Site only — I’ve already changed the price in Stripe myself</label>}
      {state && <p role="status" className={`text-sm ${state.ok ? "text-ok" : "text-bad"}`}>{state.message}</p>}
    </form>
  );
}

/** Admin → Plans & features: the Stripe key that lets price changes reach Stripe. */
export function StripeKeyForm({ isSet, fromEnv, mode, check }: { isSet: boolean; fromEnv: boolean; mode: "live" | "test" | null; check?: { ok: boolean; message: string } | null }) {
  const [state, action, pending] = useActionState<PriceState, FormData>(setStripeKey, undefined);
  return (
    <form action={action} className="card space-y-3 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-medium">Price changes in Stripe</h3>
        <span className={`chip ${isSet ? "chip-ok" : "chip-warm"}`}>{isSet ? `Connected${mode ? ` · ${mode}` : ""}` : "Site only"}</span>
      </div>
      <p className="text-sm text-muted">
        {isSet ? "Changing a price here also makes a new price and payment link in Stripe and switches the old link off."
          : "Without a key, a new price only changes what the site shows — Stripe keeps charging the old amount."}
        {" "}Make a <b>restricted key</b> in Stripe → Developers → API keys with write access to Products, Prices, Payment Links and Customer portal.
      </p>
      {check && <p className={`text-sm ${check.ok ? "text-ok" : "text-warm"}`}>{check.message}</p>}
      {fromEnv ? <p className="text-sm text-dim">Set in Vercel (STRIPE_SECRET_KEY).</p> : (
        <div className="flex flex-wrap gap-2">
          <input name="key" type="password" autoComplete="off" placeholder={isSet ? "Set — paste a new key to replace" : "rk_live_…"} className="input min-w-64 flex-1 font-mono text-sm" />
          <button className="btn" disabled={pending}>{pending ? "Checking…" : "Save key"}</button>
          {isSet && <button name="clear" value="1" className="btn btn-danger">Remove</button>}
        </div>
      )}
      {state && <p role="status" className={`text-sm ${state.ok ? "text-ok" : "text-bad"}`}>{state.message}</p>}
    </form>
  );
}
