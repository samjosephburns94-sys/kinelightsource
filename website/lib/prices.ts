import "server-only";
import { PLANS, type PlanId } from "@/lib/plans";
import { getSetting, setSetting } from "@/lib/settings";

/**
 * Plan prices set in Admin → Plans & features. lib/plans.ts holds the starting prices; a price saved in Admin
 * (site_settings `plan_pence_<id>`) replaces it everywhere the site shows or checks a price. Earlier prices are
 * kept (`plan_pence_past_<id>`) so payments from people still on an old price are matched to the right plan.
 */

const key = (id: PlanId) => `plan_pence_${id.replace(/-/g, "_")}`;
const pastKey = (id: PlanId) => `plan_pence_past_${id.replace(/-/g, "_")}`;
const START = Object.fromEntries(PLANS.map((p) => [p.id, p.pence])) as Record<PlanId, number>;

let loadedAt = 0;
let loading: Promise<void> | null = null;

/** Puts the saved prices into PLANS (read again at most every 15 s per server). Safe to call often. */
export async function applyLivePrices(force = false) {
  if (!force && Date.now() - loadedAt < 15_000) return;
  loading ??= (async () => {
    try {
      for (const p of PLANS) {
        const [now, past] = await Promise.all([getSetting(key(p.id)), getSetting(pastKey(p.id))]);
        const pence = now && /^\d+$/.test(now) ? Number(now) : START[p.id];
        p.pence = pence;
        p.price = pence / 100;
        p.past = (past ?? "").split(",").filter((x) => /^\d+$/.test(x)).map(Number).filter((x) => x !== pence);
        if (pence !== START[p.id] && !p.past.includes(START[p.id])) p.past.push(START[p.id]);
      }
      loadedAt = Date.now();
    } catch { /* no database yet: starting prices */ } finally { loading = null; }
  })();
  await loading;
}

/** Pounds as typed in Admin ("49.99", "£99", "99.5") → pence, or null if it isn't a sensible monthly price. */
export function parsePounds(input: string): number | null {
  const s = input.replace(/[£,\s]/g, "");
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(s)) return null;
  const pence = Math.round(Number(s) * 100);
  return pence >= 100 ? pence : null; // Stripe's minimum is 30p; anything under £1 is almost certainly a typo
}

// ── Stripe ──────────────────────────────────────────────────────────────
// Only used when a Stripe secret key is set (STRIPE_SECRET_KEY, or Admin → Payments). A restricted key needs:
// Products write, Prices write, Payment Links write, Customer portal write.

export async function stripeKey() {
  return process.env.STRIPE_SECRET_KEY || (await getSetting("stripe_api_key").catch(() => null)) || "";
}

type S = Record<string, unknown>;

async function stripe(apiKey: string, method: "GET" | "POST", path: string, params: [string, string][] = []): Promise<S> {
  const body = new URLSearchParams(params).toString();
  const url = `https://api.stripe.com/v1/${path}${method === "GET" && body ? `?${body}` : ""}`;
  const r = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${apiKey}`, ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: method === "POST" ? body : undefined,
    cache: "no-store",
  });
  const j = (await r.json()) as S & { error?: { message?: string } };
  if (!r.ok) throw new Error(j.error?.message ?? `Stripe said ${r.status}`);
  return j;
}

const list = (v: unknown) => ((v as { data?: S[] })?.data ?? []) as S[];
const meta = (o: S) => ((o.metadata ?? {}) as Record<string, string>);

export type RepriceResult = { ok: true; message: string; link?: string } | { ok: false; message: string };

/**
 * Change a plan's monthly price. Saves it on the site and, with a Stripe key, in Stripe: a new monthly Price on the
 * plan's product (taking over the `<plan>-monthly` lookup key), a new Payment Link (the old one is switched off),
 * the customer portal's plan-switching list, and the old Price archived. Existing subscribers keep their price.
 */
export async function repricePlan(id: PlanId, pence: number, origin: string, siteOnly = false): Promise<RepriceResult> {
  await applyLivePrices(true);
  const plan = PLANS.find((p) => p.id === id)!;
  const before = plan.pence;
  const apiKey = await stripeKey();
  // Never show one price and charge another: without a Stripe key, only change the site when asked to.
  if (!apiKey && !siteOnly) return { ok: false, message: "Stripe isn’t connected, so Stripe would keep charging the old price. Add a Stripe key below first — or tick “Site only” if you’ve already changed the price in Stripe yourself." };
  let link: string | undefined;
  let stripeNote = "";

  if (apiKey) {
    try {
      // The plan's current Stripe price: by lookup key, else by metadata.
      let current = list(await stripe(apiKey, "GET", "prices", [["lookup_keys[]", `${id}-monthly`], ["active", "true"], ["limit", "1"]]))[0];
      if (!current) current = list(await stripe(apiKey, "GET", "prices/search", [["query", `active:'true' AND metadata['kinelight_plan']:'${id}'`], ["limit", "1"]]))[0];
      if (!current) return { ok: false, message: `Couldn’t find ${plan.name}’s price in Stripe (lookup key ${id}-monthly). Nothing was changed.` };
      const product = String(current.product);
      if (current.unit_amount === pence) {
        stripeNote = " Stripe already charges that.";
      } else {
        const fresh = await stripe(apiKey, "POST", "prices", [
          ["product", product], ["currency", String(current.currency ?? "gbp")], ["unit_amount", String(pence)], ["recurring[interval]", "month"],
          ["lookup_key", `${id}-monthly`], ["transfer_lookup_key", "true"], ["metadata[kinelight_plan]", id], ["nickname", `${plan.name} monthly`],
        ]);
        const priceId = String(fresh.id);
        await stripe(apiKey, "POST", `products/${product}`, [["default_price", priceId]]);

        // New payment link; switch off this plan's old ones.
        const newLink = await stripe(apiKey, "POST", "payment_links", [
          ["line_items[0][price]", priceId], ["line_items[0][quantity]", "1"],
          ["after_completion[type]", "redirect"], ["after_completion[redirect][url]", `${origin}/subscriptions?paid=1`],
          ["allow_promotion_codes", "true"], ["metadata[kinelight_plan]", id],
        ]);
        link = String(newLink.url);
        // Any other live link for this plan — tagged with it, or selling the old price — is switched off.
        const links = list(await stripe(apiKey, "GET", "payment_links", [["active", "true"], ["limit", "100"], ["expand[]", "data.line_items"]]));
        const sellsOld = (l: S) => list(l.line_items).some((li) => { const pr = li.price as S | string | undefined; return (typeof pr === "string" ? pr : pr?.id) === current.id; });
        for (const l of links) if (l.id !== newLink.id && (meta(l).kinelight_plan === id || sellsOld(l))) await stripe(apiKey, "POST", `payment_links/${l.id}`, [["active", "false"]]);

        // Customer portals that let people switch to this product: offer the new price instead of the old one.
        for (const c of list(await stripe(apiKey, "GET", "billing_portal/configurations", [["active", "true"], ["limit", "100"]]))) {
          const upd = ((c.features as S)?.subscription_update ?? {}) as { enabled?: boolean; products?: { product: string; prices: string[] }[] };
          if (!upd.enabled || !upd.products?.some((p) => p.product === product)) continue;
          const params: [string, string][] = [];
          upd.products.forEach((p, i) => {
            params.push([`features[subscription_update][products][${i}][product]`, p.product]);
            const prices = p.product === product ? [priceId] : p.prices;
            for (const pr of prices) params.push([`features[subscription_update][products][${i}][prices][]`, pr]);
          });
          await stripe(apiKey, "POST", `billing_portal/configurations/${c.id}`, params);
        }

        // Old price: kept for existing subscribers, but no longer offered.
        await stripe(apiKey, "POST", `prices/${current.id}`, [["active", "false"]]).catch(() => {});
        stripeNote = " Stripe updated: new price and payment link, old link switched off. Existing subscribers keep their current price.";
      }
    } catch (e) {
      return { ok: false, message: `Stripe didn’t accept the change: ${(e as Error).message}. The site’s price wasn’t changed.` };
    }
  }

  // Save on the site (and remember the old price so old subscribers still match their plan).
  const past = new Set([...(plan.past ?? []), before].filter((x) => x !== pence));
  await setSetting(pastKey(id), [...past].join(","));
  await setSetting(key(id), String(pence));
  if (link) await setSetting(`price_link_${id.replace(/-/g, "_")}`, link);
  await applyLivePrices(true);

  const shown = `£${(pence / 100).toFixed(pence % 100 ? 2 : 0)}`;
  if (!apiKey) {
    return { ok: true, message: `${plan.name} now shows ${shown}/month on the site. Stripe still charges the old price — add a Stripe key in Admin → Payments so price changes reach Stripe, or change the price and payment link in Stripe yourself.` };
  }
  return { ok: true, message: `${plan.name} is now ${shown}/month.${stripeNote}`, link };
}

/** For Admin: is the key working, and can it find each plan's monthly price in Stripe? */
export async function stripePriceCheck(apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    const found: string[] = [], missing: string[] = [];
    for (const p of PLANS) {
      const pr = list(await stripe(apiKey, "GET", "prices", [["lookup_keys[]", `${p.id}-monthly`], ["active", "true"], ["limit", "1"]]))[0];
      if (pr) found.push(`${p.name} £${(Number(pr.unit_amount) / 100).toFixed(Number(pr.unit_amount) % 100 ? 2 : 0)}`);
      else missing.push(`${p.name} (lookup key ${p.id}-monthly)`);
    }
    if (missing.length) return { ok: false, message: `Connected, but Stripe has no active price for ${missing.join(" and ")} — add that lookup key to the plan’s monthly price in Stripe.` };
    return { ok: true, message: `Connected — Stripe charges ${found.join(" and ")} a month.` };
  } catch (e) {
    return { ok: false, message: `Stripe didn’t accept the key: ${(e as Error).message}` };
  }
}
