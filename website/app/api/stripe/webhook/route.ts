import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { handle, json } from "@/lib/http";
import { grantLicence } from "@/lib/licence";
import { planForAmount, planInfo } from "@/lib/plans";
import { idOf, paymentSettings, userIdForEmail, verifyStripeSignature } from "@/lib/stripe";
import { applyLivePrices } from "@/lib/prices";

/**
 * POST /api/stripe/webhook — Stripe tells the site about payments. Set it up in Stripe → Developers → Webhooks with:
 * checkout.session.completed, checkout.session.async_payment_succeeded, invoice.paid, invoice.payment_failed,
 * customer.subscription.updated, customer.subscription.deleted, charge.refunded, charge.dispute.created,
 * radar.early_fraud_warning.created. Paid → a code is made for the person and shows on their Subscriptions page.
 */
type O = { [k: string]: unknown };
const obj = (v: unknown): O => (v && typeof v === "object" ? (v as O) : {});
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const DAY = 86400_000;
const { licences, stripeEvents, feedback } = schema;

export const POST = handle(async (req: Request) => {
  await applyLivePrices(); // match payments against the prices set in Admin
  const body = await req.text();
  const { secret } = await paymentSettings();
  if (!secret) return json({ error: "not_configured", message: "Add the webhook signing secret in Admin → Payments" }, 503);
  if (!verifyStripeSignature(body, req.headers.get("stripe-signature"), secret)) return json({ error: "bad_signature" }, 400);

  const event = JSON.parse(body) as { id: string; type: string; data?: { object?: unknown; previous_attributes?: unknown } };
  const d = db();
  if ((await d.select({ id: stripeEvents.id }).from(stripeEvents).where(eq(stripeEvents.id, event.id))).length) return json({ received: true, duplicate: true });
  const o = obj(event.data?.object);

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await paid(o);
      break;
    case "invoice.paid":
      await renewed(o);
      break;
    case "customer.subscription.updated":
      await changed(o, obj(event.data?.previous_attributes));
      break;
    case "customer.subscription.deleted":
      await setEnd(str(o.id), num(o.ended_at) ? new Date(num(o.ended_at)! * 1000) : new Date());
      break;
    case "invoice.payment_failed":
    case "charge.refunded":
    case "charge.dispute.created":
    case "radar.early_fraud_warning.created":
      await tellAdmin(event.type, o);
      break;
  }
  await d.insert(stripeEvents).values({ id: event.id, type: event.type }).onConflictDoNothing();
  return json({ received: true });
});

/**
 * A finished checkout: make the person's code (once per subscription), live for the first month. The plan comes
 * from the amount Stripe charged before discounts (£49.99 → Kinelight, £99 → Kinelight Pro), never from the link.
 */
async function paid(session: O) {
  const status = str(session.payment_status);
  if (status !== "paid" && status !== "no_payment_required") return; // slower payment methods arrive as async_payment_succeeded
  const subId = idOf(session.subscription) ?? str(session.id);
  if (!subId) return;
  const d = db();
  if ((await d.select({ id: licences.id }).from(licences).where(eq(licences.stripeSubscriptionId, subId))).length) return;
  const email = str(obj(session.customer_details).email) ?? str(session.customer_email);
  const { plan, exact } = planForAmount(num(session.amount_subtotal) ?? num(session.amount_total));
  if (!exact) await tellAdmin("checkout.amount_unmatched", { ...session, customer_email: email, amount: num(session.amount_subtotal) ?? num(session.amount_total) }, `Made it ${planInfo(plan)?.name ?? plan} — check the price in Stripe matches a plan on the website.`);
  const ref = str(session.client_reference_id);
  const userId = ref && ref.startsWith("user_") ? ref : await userIdForEmail(email);
  await grantLicence({
    userId, email, planId: plan, batch: "Stripe", note: `Stripe checkout ${str(session.id) ?? ""}`.trim(),
    expiresAt: new Date(Date.now() + 35 * DAY), // the first invoice.paid sets the real renewal date
    stripeCustomerId: idOf(session.customer), stripeSubscriptionId: subId,
  });
}

/** Each paid invoice moves the end date to the end of the period it paid for, plus three days' grace. */
async function renewed(invoice: O) {
  const subId = idOf(invoice.subscription) ?? idOf(obj(obj(invoice.parent).subscription_details).subscription);
  if (!subId) return;
  const lines = (obj(invoice.lines).data as unknown[] | undefined) ?? [];
  const ends = lines.map((l) => num(obj(obj(l).period).end)).filter((n): n is number => n != null);
  const end = ends.length ? Math.max(...ends) : num(invoice.period_end);
  if (!end) return;
  await db().update(licences).set({ expiresAt: new Date(end * 1000 + 3 * DAY) })
    .where(and(eq(licences.stripeSubscriptionId, subId), ne(licences.status, "revoked")));
}

/**
 * Cancelled at the end of the period → ends then; cancelled outright or unpaid → ends now; a cancellation taken
 * back → runs to the end of the period again, with the usual three days' grace.
 */
async function changed(sub: O, prev: O) {
  const status = str(sub.status);
  if (status === "canceled" || status === "unpaid" || status === "incomplete_expired") return setEnd(str(sub.id), new Date());
  const cancelAt = num(sub.cancel_at);
  const items = (obj(sub.items).data as unknown[] | undefined) ?? [];
  const periodEnd = num(sub.current_period_end) ?? num(obj(items[0]).current_period_end);
  // Switched plan in the customer portal → the new plan, from the price's amount (exact matches only).
  const price = obj(obj(items[0]).price);
  const amount = num(price.unit_amount) ?? num(obj(sub.plan).amount);
  const switched = amount != null ? planForAmount(amount) : null;
  if (switched?.exact && str(sub.id)) await db().update(licences).set({ planId: switched.plan }).where(and(eq(licences.stripeSubscriptionId, str(sub.id)!), ne(licences.status, "revoked")));
  if (cancelAt) return setEnd(str(sub.id), new Date(cancelAt * 1000));
  if (sub.cancel_at_period_end === true && periodEnd) return setEnd(str(sub.id), new Date(periodEnd * 1000));
  const resumed = prev.cancel_at_period_end === true || num(prev.cancel_at) != null;
  if (resumed && periodEnd && (status === "active" || status === "trialing")) return setEnd(str(sub.id), new Date(periodEnd * 1000 + 3 * DAY));
}

async function setEnd(subId: string | null, at: Date) {
  if (!subId) return;
  await db().update(licences).set({ expiresAt: at }).where(and(eq(licences.stripeSubscriptionId, subId), ne(licences.status, "revoked")));
}

/** Refunds, disputes, fraud warnings and failed payments go to Admin → Requests so someone can act on them. */
async function tellAdmin(type: string, o: O, note = "Check the subscription in Stripe and switch the licence off in Admin if needed.") {
  const email = str(obj(o.billing_details).email) ?? str(o.customer_email) ?? str(o.receipt_email);
  const amount = num(o.amount) ?? num(o.amount_due);
  const body = [`Stripe ${type}`, `Customer: ${idOf(o.customer) ?? "?"}`, email ? `Email: ${email}` : "", amount != null ? `Amount: ${(amount / 100).toFixed(2)} ${str(o.currency)?.toUpperCase() ?? ""}` : "", `Object: ${str(o.id) ?? "?"}`, note].filter(Boolean).join("\n");
  await db().insert(feedback).values({ kind: "problem", title: `Payment: ${type.replace(/[._]/g, " ")}`, email, body });
}
