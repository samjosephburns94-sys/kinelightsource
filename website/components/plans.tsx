import { FEATURES, PLANS, money, type PlanId } from "@/lib/plans";

/** The two plans side by side, each with its own Subscribe button (through /subscribe?plan=…). */
export function PlanPicker({ compact = false, current, cta = "Subscribe" }: { compact?: boolean; current?: string | null; cta?: string }) {
  return (
    <div className={`plan-pick ${compact ? "compact" : ""}`}>
      {PLANS.map((p) => {
        const pro = p.id === "kinelight-pro";
        return (
          <div key={p.id} className={`pp-card ${pro ? "pro" : ""}`}>
            <div className="flex items-center gap-2"><p className="label">{p.name}</p>{pro && <span className="chip chip-warm">Everything</span>}</div>
            <p className="pp-price">{money(p.price)}<small>/month</small></p>
            <p className="text-sm text-muted">{p.tagline}</p>
            <ul className="pp-list">{p.highlights.slice(0, compact ? 4 : undefined).map((h) => <li key={h}>{h}</li>)}</ul>
            {current === p.id
              ? <span className="btn w-full" aria-disabled="true">Your plan</span>
              : <a href={`/subscribe?plan=${p.id}`} className={`btn w-full ${pro ? "btn-primary" : ""}`}>{cta} — {money(p.price)}/month</a>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Everything Kinelight can do, ticked where this plan has it and locked where it doesn't — so it's always clear
 * what's switched on in the app.
 */
export function FeatureList({ on, upgrade, dim = false }: { on: string[]; upgrade?: React.ReactNode; dim?: boolean }) {
  const set = new Set(on);
  const locked = FEATURES.filter((f) => f.key !== "core" && !set.has(f.key));
  return (
    <div>
      <ul className={`feature-list ${dim ? "dim" : ""}`}>
        {FEATURES.map((f) => {
          const has = f.key === "core" || set.has(f.key);
          return (
            <li key={f.key} className={has ? "on" : "off"}>
              <span className="fl-mark" aria-hidden="true">{has ? "✓" : "🔒"}</span>
              <div><p>{f.name}{!has && <em>Kinelight Pro</em>}</p><small>{f.description}</small></div>
            </li>
          );
        })}
      </ul>
      {locked.length > 0 && upgrade}
    </div>
  );
}

/** A small "Kinelight Pro · Active" chip for the account pages and menus. */
export function PlanChip({ name, live, planId }: { name: string; live: boolean; planId?: PlanId | string }) {
  return <span className={`chip ${live ? (planId === "kinelight-pro" ? "chip-warm" : "chip-ok") : "chip-bad"}`}>{name} · {live ? "Active" : "Not active"}</span>;
}
