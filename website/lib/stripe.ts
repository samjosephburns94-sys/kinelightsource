import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { clerkClient } from "@clerk/nextjs/server";
import { getSetting } from "@/lib/settings";
import type { PlanId } from "@/lib/plans";

/**
 * Payments with no Stripe code in the site and no API key: a Stripe Payment Link takes the money, and Stripe tells
 * this site through a webhook, which it checks with the endpoint's signing secret. Each setting can come from an
 * environment variable or from Admin → Payments.
 */
export type PaymentSettings = {
  /** The Stripe Payment Link for each plan (blank until added in Admin → Payments). */
  links: Record<PlanId, string>;
  /** Any link at all — card payments are on. */
  link: string;
  portal: string;
  secret: string;
};

export async function paymentSettings(): Promise<PaymentSettings> {
  const env = {
    basic: process.env.NEXT_PUBLIC_SUBSCRIBE_URL_KINELIGHT, pro: process.env.NEXT_PUBLIC_SUBSCRIBE_URL_PRO || process.env.NEXT_PUBLIC_SUBSCRIBE_URL,
    portal: process.env.NEXT_PUBLIC_STRIPE_PORTAL_URL, secret: process.env.STRIPE_WEBHOOK_SECRET,
  };
  let saved: Record<string, string | null> = {};
  try {
    const [basic, pro, legacy, portal, secret, repricedBasic, repricedPro] = await Promise.all([
      getSetting("subscribe_url_kinelight"), getSetting("subscribe_url_kinelight_pro"), getSetting("subscribe_url"), getSetting("portal_url"), getSetting("stripe_webhook_secret"),
      getSetting("price_link_kinelight"), getSetting("price_link_kinelight_pro"),
    ]);
    saved = { basic, pro: pro || legacy, portal, secret, repricedBasic, repricedPro };
  } catch { /* no database yet */ }
  // A link made by a price change in Admin (lib/prices.ts) is the newest, so it wins over the env var.
  const links: Record<PlanId, string> = {
    "kinelight": saved.repricedBasic || env.basic || saved.basic || "",
    "kinelight-pro": saved.repricedPro || env.pro || saved.pro || "",
  };
  return { links, link: links["kinelight-pro"] || links.kinelight, portal: env.portal || saved.portal || "", secret: env.secret || saved.secret || "" };
}

/** Stripe's `Stripe-Signature` header: `t=…,v1=…` — an HMAC-SHA256 of `${t}.${body}` with the endpoint secret. */
export function verifyStripeSignature(body: string, header: string | null, secret: string, toleranceSec = 300) {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!t || !sigs.length || !/^\d+$/.test(t)) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(`${t}.${body}`).digest("hex"));
  return sigs.some((s) => { const got = Buffer.from(s); return got.length === want.length && timingSafeEqual(got, want); });
}

/** The Clerk account for an email address, if there is one. */
export async function userIdForEmail(email: string | null | undefined) {
  if (!email) return null;
  try {
    const client = await clerkClient();
    const { data } = await client.users.getUserList({ emailAddress: [email.toLowerCase()], limit: 1 });
    return data[0]?.id ?? null;
  } catch { return null; }
}

/** The id a Stripe object field holds, whether expanded or not. */
export const idOf = (v: unknown): string | null =>
  typeof v === "string" ? v : v && typeof v === "object" && "id" in v && typeof (v as { id: unknown }).id === "string" ? (v as { id: string }).id : null;
