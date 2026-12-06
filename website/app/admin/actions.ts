"use server";
import { revalidatePath, updateTag } from "next/cache";
import { and, eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { setSetting } from "@/lib/settings";
import { allPlans, grantLicence } from "@/lib/licence";
import { userIdForEmail } from "@/lib/stripe";

const { planFeatures, features, licences, licenceFeatures, activations, feedback } = schema;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function togglePlanFeature(form: FormData) {
  await requireAdmin();
  const planId = str(form, "plan"), featureKey = str(form, "feature");
  if (form.get("on") === "1") await db().insert(planFeatures).values({ planId, featureKey }).onConflictDoNothing();
  else await db().delete(planFeatures).where(and(eq(planFeatures.planId, planId), eq(planFeatures.featureKey, featureKey)));
  revalidatePath("/admin");
}

export async function addFeature(form: FormData) {
  await requireAdmin();
  const key = str(form, "key").toLowerCase().replace(/[^a-z0-9_]/g, "_");
  const name = str(form, "name");
  if (!key || !name) return;
  await db().insert(features).values({ key, name, description: str(form, "description"), paid: true, sort: 100 }).onConflictDoNothing();
  revalidatePath("/admin");
}

export async function updateLicence(form: FormData) {
  await requireAdmin();
  const id = str(form, "id");
  const expires = str(form, "expires");
  const status = str(form, "status");
  await db().update(licences).set({
    planId: str(form, "plan"),
    status: ["unused", "active", "revoked"].includes(status) ? status : "active",
    expiresAt: expires ? new Date(`${expires}T23:59:59Z`) : null,
    maxShow: Math.max(0, Math.min(10, Number(form.get("maxShow")) || 1)),
    maxEdit: Math.max(0, Math.min(10, Number(form.get("maxEdit")) || 1)),
    note: str(form, "note").slice(0, 500),
  }).where(eq(licences.id, id));
  revalidatePath(`/admin/licences/${id}`);
}

/** mode: '' = follow the plan, 'add' = give it, 'remove' = take it away. */
export async function setLicenceFeature(form: FormData) {
  await requireAdmin();
  const licenceId = str(form, "id"), featureKey = str(form, "feature"), mode = str(form, "mode");
  const where = and(eq(licenceFeatures.licenceId, licenceId), eq(licenceFeatures.featureKey, featureKey));
  if (mode === "add" || mode === "remove") {
    await db().insert(licenceFeatures).values({ licenceId, featureKey, mode })
      .onConflictDoUpdate({ target: [licenceFeatures.licenceId, licenceFeatures.featureKey], set: { mode } });
  } else await db().delete(licenceFeatures).where(where);
  revalidatePath(`/admin/licences/${licenceId}`);
}

export async function resetMac(form: FormData) {
  await requireAdmin();
  const id = str(form, "id");
  await db().update(activations).set({ revokedAt: new Date() }).where(eq(activations.id, id));
  revalidatePath(`/admin/licences/${str(form, "licence")}`);
}

export async function releaseLicence(form: FormData) {
  await requireAdmin();
  const id = str(form, "id");
  await db().update(activations).set({ revokedAt: new Date() }).where(eq(activations.licenceId, id));
  await db().update(licences).set({ ownerId: null, ownerEmail: null, status: "unused", activatedAt: null }).where(eq(licences.id, id));
  revalidatePath(`/admin/licences/${id}`);
}

export async function setFeedbackStatus(form: FormData) {
  await requireAdmin();
  await db().update(feedback).set({ status: str(form, "status") }).where(eq(feedback.id, Number(form.get("id"))));
  revalidatePath("/admin");
}

/** App rules: sign-in required or not (on by default), and whether the backup Mac may send light. */
export async function setAppPolicy(form: FormData) {
  await requireAdmin();
  await setSetting("require_sign_in", form.get("require") === "0" ? "0" : "1");
  await setSetting("backup_output", form.get("backup") === "0" ? "0" : "1");
  await setSetting("app_message", str(form, "message").slice(0, 300));
  revalidatePath("/admin");
}

/** Sign a Mac out: it locks at its next check-in (Kinelight checks in every minute while it's open). */
export async function signOutMac(form: FormData) {
  await requireAdmin();
  await db().update(activations).set({ revokedAt: new Date() }).where(eq(activations.id, str(form, "id")));
  revalidatePath("/admin");
}

/**
 * Payments: a Stripe Payment Link for each plan, the customer portal link (also where people change plan), and the
 * webhook signing secret (write-only — never shown again).
 */
export type PaymentsState = { ok: boolean; message: string } | undefined;
export async function setPayments(_prev: PaymentsState, form: FormData): Promise<PaymentsState> {
  await requireAdmin();
  const basic = str(form, "link_kinelight"), pro = str(form, "link_pro"), portal = str(form, "portal"), secret = str(form, "secret");
  const https = (u: string) => !u || /^https:\/\/[^\s]+$/.test(u);
  if (!https(basic) || !https(pro)) return { ok: false, message: "Payment links start with https:// (Stripe’s look like https://buy.stripe.com/…)." };
  if (basic && pro && basic === pro) return { ok: false, message: "The two plans need different payment links — one at each price." };
  if (!https(portal)) return { ok: false, message: "The customer portal link should start with https:// (Stripe’s look like https://billing.stripe.com/p/login/…)." };
  if (secret && !/^whsec_[A-Za-z0-9+/=_-]{10,}$/.test(secret)) return { ok: false, message: "That isn’t a webhook signing secret — it starts with whsec_. Copy it from the webhook endpoint in Stripe." };
  await setSetting("subscribe_url_kinelight", basic);
  await setSetting("subscribe_url_kinelight_pro", pro);
  await setSetting("subscribe_url", "");
  await setSetting("portal_url", portal);
  if (secret) await setSetting("stripe_webhook_secret", secret);
  else if (form.get("clearSecret") === "1") await setSetting("stripe_webhook_secret", "");
  revalidatePath("/admin");
  return { ok: true, message: "Saved." };
}

/** Admin → Downloads: the link to the Mac app (.dmg), its version, notes and what it needs. */
export type DownloadState = { ok: boolean; message: string } | undefined;
export async function setDownload(_prev: DownloadState, form: FormData): Promise<DownloadState> {
  await requireAdmin();
  const source = str(form, "source") === "link" ? "link" : "github";
  const url = str(form, "url");
  if (source === "link" && url && !/^https:\/\/[^\s]+$/.test(url)) return { ok: false, message: "The download link should start with https:// — Dropbox, Google Drive or any file host." };
  const vals: Record<string, string> = {
    download_source: source,
    download_notes: str(form, "notes").slice(0, 2000), download_macos: str(form, "macos").slice(0, 120), download_chip: str(form, "chip").slice(0, 120),
  };
  if (source === "link") Object.assign(vals, { download_url: url, download_version: str(form, "version").slice(0, 40), download_size: str(form, "size").slice(0, 40) });
  for (const [k, v] of Object.entries(vals)) await setSetting(k, v);
  for (const path of ["/admin", "/subscriptions", "/account", "/pricing"]) revalidatePath(path);
  if (source === "github") return { ok: true, message: "Saved — subscribers get the newest GitHub release." };
  return { ok: true, message: url ? "Saved — subscribers download from your link now." : "Saved. Add a link to switch the Download button on." };
}

/** Admin → Downloads → Check GitHub now: forget the cached release so a new one shows straight away. */
export async function refreshRelease(): Promise<DownloadState> {
  await requireAdmin();
  const { RELEASE_TAG } = await import("@/lib/github-release");
  updateTag(RELEASE_TAG);
  for (const path of ["/admin", "/subscriptions", "/account", "/pricing"]) revalidatePath(path);
  return { ok: true, message: "Checked GitHub." };
}

/** Admin → Requests: also send every request to a Google Sheet (Apps Script web app), Notion (via Zapier/Make) or any webhook. */
export async function setRequestsWebhook(form: FormData) {
  await requireAdmin();
  const url = str(form, "url");
  if (url && !/^https:\/\/[^\s]+$/.test(url)) return;
  await setSetting("requests_webhook", url);
  revalidatePath("/admin");
}

/** A subscription for nothing: made for an email address and shown on that person’s Subscriptions page. */
export type GiftState = { ok: true; code: string; email: string; owned: boolean } | { ok: false; message: string } | undefined;
export async function giveFreeSubscription(_prev: GiftState, form: FormData): Promise<GiftState> {
  const admin = await requireAdmin();
  const email = str(form, "email").toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, message: "Enter their email address." };
  const planId = str(form, "plan");
  if (!(await allPlans()).some((p) => p.id === planId)) return { ok: false, message: "Pick a plan." };
  const months = Math.max(0, Math.min(120, Math.floor(Number(form.get("months")) || 0)));
  const expiresAt = months ? new Date(Date.now() + months * 30.44 * 86400_000) : null;
  const userId = await userIdForEmail(email);
  const { code } = await grantLicence({
    userId, email, planId, expiresAt, batch: "Gift",
    note: (str(form, "note") || `Free subscription from ${admin.email ?? "admin"}`).slice(0, 500),
  });
  revalidatePath("/admin");
  return { ok: true, code, email, owned: !!userId };
}

/** Admin → Plans & features → price: changes a plan's monthly price on the site and, with a Stripe key, in Stripe. */
export type PriceState = { ok: boolean; message: string } | undefined;
export async function setPlanPrice(_prev: PriceState, form: FormData): Promise<PriceState> {
  await requireAdmin();
  const { isPlanId } = await import("@/lib/plans");
  const { parsePounds, repricePlan } = await import("@/lib/prices");
  const id = str(form, "plan");
  if (!isPlanId(id)) return { ok: false, message: "Pick a plan." };
  const pence = parsePounds(str(form, "price"));
  if (pence == null) return { ok: false, message: "Type a monthly price in pounds, like 49.99 or 99." };
  const h = await (await import("next/headers")).headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "kinelight.brnzy.co.uk";
  const origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
  const r = await repricePlan(id, pence, origin, form.get("siteOnly") === "1");
  for (const p of ["/admin", "/pricing", "/", "/features", "/pyro", "/activate", "/account", "/subscriptions"]) revalidatePath(p);
  return r;
}

/** The Stripe secret (restricted) key used only for price changes. Write-only: never shown again. */
export async function setStripeKey(_prev: PriceState, form: FormData): Promise<PriceState> {
  await requireAdmin();
  const k = str(form, "key");
  if (form.get("clear") === "1") { await setSetting("stripe_api_key", ""); revalidatePath("/admin"); return { ok: true, message: "Stripe key removed." }; }
  if (!/^(rk|sk)_(live|test)_[A-Za-z0-9]{20,}$/.test(k)) return { ok: false, message: "That isn’t a Stripe secret key — it starts with rk_live_ (restricted, best) or sk_live_." };
  const r = await fetch("https://api.stripe.com/v1/prices?limit=1", { headers: { authorization: `Bearer ${k}` }, cache: "no-store" });
  if (!r.ok) return { ok: false, message: `Stripe didn’t accept that key (${r.status}). Check it has Prices, Products, Payment Links and Customer portal write access.` };
  await setSetting("stripe_api_key", k);
  revalidatePath("/admin");
  const { stripePriceCheck } = await import("@/lib/prices");
  const c = await stripePriceCheck(k);
  return { ok: c.ok, message: `Saved${k.includes("_test_") ? " (test mode)" : ""}. ${c.message}` };
}
