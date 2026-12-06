import "server-only";
import { and, asc, count, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { hashCode, hashToken, newActivationCode, newDeviceToken, newId, normaliseCode, signLicence } from "@/lib/crypto";
import { ROLE_LABEL, otherRole, type Role } from "@/lib/roles";
import { appPolicy } from "@/lib/policy";
import { paymentSettings } from "@/lib/stripe";
import { ensurePlans } from "@/lib/migrate";

const { licences, licenceFeatures, planFeatures, features, plans, activations, activationAttempts } = schema;

export const SHOW_OFFLINE_DAYS = 15;
export type { Role } from "@/lib/roles";
export type Licence = typeof licences.$inferSelect;
export type Activation = typeof activations.$inferSelect;

export function isLive(l: Pick<Licence, "status" | "expiresAt">) {
  return l.status === "active" && (!l.expiresAt || l.expiresAt.getTime() > Date.now());
}

/** plan features + added extras − removed ones (empty unless the licence is live). */
export async function featureKeys(l: Licence): Promise<string[]> {
  if (!isLive(l)) return [];
  return includedKeys(l);
}

/** What a licence's plan and overrides switch on, live or not (for showing what a plan includes). */
export async function includedKeys(l: Pick<Licence, "id" | "planId">): Promise<string[]> {
  await ensurePlans().catch(() => {});
  const d = db();
  const [fromPlan, overrides] = await Promise.all([
    d.select({ key: planFeatures.featureKey }).from(planFeatures).where(eq(planFeatures.planId, l.planId)),
    d.select().from(licenceFeatures).where(eq(licenceFeatures.licenceId, l.id)),
  ]);
  const set = new Set(fromPlan.map((r) => r.key));
  for (const o of overrides) {
    if (o.mode === "add") set.add(o.featureKey);
    else set.delete(o.featureKey);
  }
  return [...set].sort();
}

export async function allFeatures() {
  await ensurePlans().catch(() => {});
  return db().select().from(features).orderBy(asc(features.sort), asc(features.key));
}

export async function allPlans() {
  await ensurePlans().catch(() => {});
  return db().select().from(plans).orderBy(asc(plans.sort));
}

/** The user's licence: the live one if any, otherwise the most recent they've owned. */
/** Best first: live, then the bigger plan, then the one that lasts longest, then the newest. */
const PLAN_RANK: Record<string, number> = { "kinelight-pro": 2, kinelight: 1 };
const rank = (l: Licence) => [isLive(l) ? 1 : 0, PLAN_RANK[l.planId] ?? 0, l.expiresAt ? l.expiresAt.getTime() : Number.MAX_SAFE_INTEGER, l.activatedAt?.getTime() ?? 0];
const byBest = (a: Licence, b: Licence) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; };

/** The subscription that counts for someone: their best one (see byBest). */
export async function licenceForUser(userId: string): Promise<Licence | null> {
  const rows = await db().select().from(licences).where(eq(licences.ownerId, userId)).orderBy(desc(licences.activatedAt));
  return [...rows].sort(byBest)[0] ?? null;
}

/**
 * Macs follow the best subscription: when someone gets a better one (upgrades, renews with a new subscription, is
 * given Pro), their linked Macs move across to it, so the app picks up the new plan by itself.
 */
export async function adoptMacs(userId: string) {
  const d = db();
  const rows = await d.select().from(licences).where(eq(licences.ownerId, userId));
  const best = [...rows].sort(byBest)[0];
  if (!best || !isLive(best)) return;
  const others = rows.filter((r) => r.id !== best.id).map((r) => r.id);
  if (!others.length) return;
  const already = new Set((await d.select({ m: activations.machineId }).from(activations).where(eq(activations.licenceId, best.id))).map((r) => r.m));
  const moving = (await d.select().from(activations).where(and(inArray(activations.licenceId, others), isNull(activations.revokedAt)))).filter((a) => !already.has(a.machineId));
  for (const a of moving) await d.update(activations).set({ licenceId: best.id }).where(eq(activations.id, a.id));
}

export async function machinesFor(licenceId: string) {
  return db().select().from(activations)
    .where(and(eq(activations.licenceId, licenceId), isNull(activations.revokedAt)))
    .orderBy(asc(activations.role), asc(activations.createdAt));
}

// ── Activation codes ────────────────────────────────────────────────────

export type ActivateResult = { ok: true; licence: Licence } | { ok: false; error: string };

const MAX_FAILS_PER_HOUR = 8;

export async function activateCode(userId: string, email: string | null, input: string): Promise<ActivateResult> {
  const d = db();
  const hourAgo = new Date(Date.now() - 3600_000);
  const [{ fails }] = await d.select({ fails: count() }).from(activationAttempts)
    .where(and(eq(activationAttempts.userId, userId), eq(activationAttempts.ok, false), gt(activationAttempts.at, hourAgo)));
  if (fails >= MAX_FAILS_PER_HOUR) return { ok: false, error: "Too many tries. Wait an hour and try again." };

  const code = normaliseCode(input);
  const fail = async (error: string) => {
    await d.insert(activationAttempts).values({ userId, ok: false });
    return { ok: false as const, error };
  };
  if (!code) return fail("That doesn't look like a Kinelight code. It's 12 letters and numbers, like KL-7Q4M-X2PD-9HRT.");

  const [lic] = await d.select().from(licences).where(eq(licences.codeHash, await hashCode(code)));
  if (!lic) return fail("We couldn't find that code. Check it against the card.");
  if (lic.status === "revoked") return fail("That code has been switched off. Get in touch and we'll sort it out.");
  if (lic.ownerId && lic.ownerId !== userId) return fail("That code is already used by another account.");
  if (lic.ownerId === userId) return { ok: true, licence: lic };

  // Claim it — guarded so two people can't claim the same code at once.
  const [claimed] = await d.update(licences)
    .set({ ownerId: userId, ownerEmail: email, status: "active", activatedAt: new Date() })
    .where(and(eq(licences.id, lic.id), isNull(licences.ownerId)))
    .returning();
  if (!claimed) return fail("That code is already used by another account.");
  await d.insert(activationAttempts).values({ userId, ok: true });
  await adoptMacs(userId).catch(() => {});
  return { ok: true, licence: claimed };
}

// ── Macs (one main Mac, one backup Mac by default) ─────────────────────

export type Moved = { id: string; name: string; role: Role } | null;
export type LinkResult =
  | { ok: true; token: string; activation: Activation; moved: Moved }
  | { ok: false; error: string; full?: Activation[] };

const liveMacs = (licenceId: string) =>
  db().select().from(activations).where(and(eq(activations.licenceId, licenceId), isNull(activations.revokedAt)));
const leastRecent = (list: Activation[]) =>
  [...list].sort((a, b) => (a.lastSeenAt?.getTime() ?? 0) - (b.lastSeenAt?.getTime() ?? 0))[0];
const limitOf = (l: Pick<Licence, "maxShow" | "maxEdit">, r: Role) => (r === "show" ? l.maxShow : l.maxEdit);

/**
 * Links a Mac as main or backup. If that role is taken and the other one is free, the Mac already in it moves
 * across (main ⇄ backup) so the new Mac can have it; if both are taken, one has to be removed first.
 */
export async function linkMachine(l: Licence, machineId: string, name: string, role: Role): Promise<LinkResult> {
  if (!isLive(l)) return { ok: false, error: "This subscription isn't active." };
  const d = db();
  const others = (await liveMacs(l.id)).filter((a) => a.machineId !== machineId);
  const holders = others.filter((a) => a.role === role);
  const other = otherRole(role);
  let move: Activation | undefined;
  if (holders.length >= limitOf(l, role)) {
    if (others.filter((a) => a.role === other).length < limitOf(l, other)) move = leastRecent(holders);
    else return { ok: false, error: `This subscription already has its ${ROLE_LABEL.show} and ${ROLE_LABEL.edit}. Remove one to link this Mac.`, full: others };
  }
  const token = newDeviceToken();
  const values = {
    id: newId("mac"), licenceId: l.id, machineId, name: name.slice(0, 60) || "Mac", role,
    tokenHash: hashToken(token), createdAt: new Date(), lastSeenAt: new Date(), revokedAt: null,
  };
  const activation = await d.transaction(async (tx) => {
    if (move) await tx.update(activations).set({ role: other }).where(eq(activations.id, move.id));
    const [row] = await tx.insert(activations).values(values)
      .onConflictDoUpdate({
        target: [activations.licenceId, activations.machineId],
        set: { name: values.name, role, tokenHash: values.tokenHash, lastSeenAt: values.lastSeenAt, revokedAt: null },
      })
      .returning();
    return row;
  });
  return { ok: true, token, activation, moved: move ? { id: move.id, name: move.name, role: other } : null };
}

/** Makes a linked Mac the main or the backup. If that role is taken, the two Macs swap. */
export async function setMachineRole(licenceId: string, activationId: string, role: Role): Promise<{ ok: true; moved: Moved } | { ok: false; error: string }> {
  const d = db();
  const [l] = await d.select().from(licences).where(eq(licences.id, licenceId));
  if (!l) return { ok: false, error: "That subscription wasn't found." };
  const macs = await liveMacs(licenceId);
  const me = macs.find((a) => a.id === activationId);
  if (!me) return { ok: false, error: "That Mac isn't linked any more." };
  if (me.role === role) return { ok: true, moved: null };
  const holders = macs.filter((a) => a.id !== me.id && a.role === role);
  const swap = holders.length >= limitOf(l, role) ? leastRecent(holders) : undefined;
  await d.transaction(async (tx) => {
    if (swap) await tx.update(activations).set({ role: me.role as Role }).where(eq(activations.id, swap.id));
    await tx.update(activations).set({ role }).where(eq(activations.id, me.id));
  });
  return { ok: true, moved: swap ? { id: swap.id, name: swap.name, role: me.role as Role } : null };
}

export async function removeMachine(licenceId: string, activationId: string) {
  await db().update(activations).set({ revokedAt: new Date() })
    .where(and(eq(activations.id, activationId), eq(activations.licenceId, licenceId)));
}

// ── Licence file ────────────────────────────────────────────────────────

export async function activationForToken(token: string) {
  const [row] = await db().select().from(activations).where(eq(activations.tokenHash, hashToken(token)));
  return row ?? null;
}

/**
 * Signed licence file for one Mac. A Mac that can send light (the main Mac, and the backup unless Admin switches
 * that off) must refresh within 15 days or its paid extras lock — core show control keeps working.
 */
export async function licenceFile(a: Activation) {
  const d = db();
  const [rows, policy] = await Promise.all([d.select().from(licences).where(eq(licences.id, a.licenceId)), appPolicy()]);
  let l = rows[0];
  if (l && l.ownerId && !isLive(l) && !a.revokedAt) {
    await adoptMacs(l.ownerId).catch(() => {});
    const [moved] = await d.select().from(activations).where(eq(activations.id, a.id));
    if (moved && moved.licenceId !== a.licenceId) { a = moved; [l] = await d.select().from(licences).where(eq(licences.id, a.licenceId)); }
  }
  const live = !!l && isLive(l) && !a.revokedAt;
  const keys = live ? await featureKeys(l) : [];
  const issued = new Date();
  const output = a.role === "show" || policy.backupOutput;
  const refreshBy = output ? new Date(issued.getTime() + SHOW_OFFLINE_DAYS * 86400_000) : null;
  await d.update(activations).set({ lastSeenAt: issued }).where(eq(activations.id, a.id));
  return {
    policy,
    status: !l ? "missing" : a.revokedAt ? "removed" : live ? "active" : l.status === "revoked" ? "revoked" : "expired",
    file: await signLicence({
      v: 1,
      licence: a.licenceId,
      plan: l?.planId ?? null,
      user: l?.ownerEmail ?? null,
      machine: a.machineId,
      machineName: a.name,
      role: a.role,
      output,
      status: live ? "active" : "locked",
      features: keys,
      issued: issued.toISOString(),
      refreshBy: refreshBy?.toISOString() ?? null,
      expires: l?.expiresAt?.toISOString() ?? null,
    }),
  };
}

/** What the app shows under Settings → Account: the subscription and both Macs. Display only — never trusted for access. */
export async function appAccount(a: Activation) {
  const d = db();
  const [l] = await d.select().from(licences).where(eq(licences.id, a.licenceId));
  if (!l) return null;
  const [planRows, macs, pay] = await Promise.all([
    allPlans(),
    d.select().from(activations).where(and(eq(activations.licenceId, l.id), isNull(activations.revokedAt))).orderBy(asc(activations.createdAt)),
    paymentSettings().catch(() => ({ portal: "" })),
  ]);
  return {
    plan: planRows.find((p) => p.id === l.planId)?.name ?? l.planId,
    status: l.status === "revoked" ? "off" : isLive(l) ? "active" : "ended",
    renews: l.batch === "Stripe",
    ends: l.expiresAt?.toISOString() ?? null,
    started: l.activatedAt?.toISOString() ?? null,
    paidBy: l.batch === "Stripe" ? "Card (Stripe)" : l.batch === "Gift" ? "Free — from Kinelight" : "Activation code",
    code: l.codeDisplay ?? `KL-…-${l.codeHint}`,
    portal: l.batch === "Stripe" && pay.portal ? pay.portal : null,
    slots: { show: l.maxShow, edit: l.maxEdit },
    macs: macs.map((m) => ({ id: m.id, name: m.name, role: m.role as Role, thisMac: m.id === a.id, lastSeen: m.lastSeenAt?.toISOString() ?? null })),
  };
}

// ── Admin helpers ───────────────────────────────────────────────────────

export async function stats() {
  const [r] = await db().select({
    total: count(),
    active: sql<number>`count(*) filter (where ${licences.status} = 'active')`.mapWith(Number),
    unused: sql<number>`count(*) filter (where ${licences.status} = 'unused')`.mapWith(Number),
  }).from(licences);
  const [m] = await db().select({ macs: count() }).from(activations).where(isNull(activations.revokedAt));
  return { ...r, macs: m.macs };
}

// ── Subscriptions: codes made for one person (Stripe payments, gifts) ──────

/**
 * Makes a code for one person and keeps it so they can see it on their Subscriptions page. With a `userId` the
 * licence is theirs and live straight away; with only an email it waits for whoever signs up with that address.
 */
export async function grantLicence(o: {
  userId?: string | null; email?: string | null; planId: string; expiresAt?: Date | null; batch: string; note?: string;
  stripeCustomerId?: string | null; stripeSubscriptionId?: string | null;
}) {
  const code = newActivationCode();
  const owned = !!o.userId;
  const [lic] = await db().insert(licences).values({
    id: newId("lic"), codeHash: await hashCode(code), codeHint: code.slice(-4), codeDisplay: code,
    batch: o.batch, planId: o.planId, expiresAt: o.expiresAt ?? null, note: o.note ?? "",
    ownerId: o.userId ?? null, ownerEmail: o.email?.toLowerCase() ?? null,
    status: owned ? "active" : "unused", activatedAt: owned ? new Date() : null,
    stripeCustomerId: o.stripeCustomerId ?? null, stripeSubscriptionId: o.stripeSubscriptionId ?? null,
  }).returning();
  if (o.userId) await adoptMacs(o.userId).catch(() => {});
  return { licence: lic, code };
}

export type Subscription = Licence & { claimable: boolean; macs: number };

/** Everything on a person's Subscriptions page: their licences, plus any bought for their email before they signed up. */
export async function subscriptionsFor(userId: string, email: string | null): Promise<Subscription[]> {
  const d = db();
  const mine = eq(licences.ownerId, userId);
  const waiting = email ? and(isNull(licences.ownerId), eq(licences.status, "unused"), sql`lower(${licences.ownerEmail}) = ${email.toLowerCase()}`) : undefined;
  const rows = await d.select().from(licences).where(waiting ? or(mine, waiting) : mine).orderBy(desc(licences.createdAt));
  if (!rows.length) return [];
  const counts = await d.select({ id: activations.licenceId, n: count() }).from(activations)
    .where(and(inArray(activations.licenceId, rows.map((r) => r.id)), isNull(activations.revokedAt))).groupBy(activations.licenceId);
  const byId = new Map(counts.map((c) => [c.id, c.n]));
  return rows.map((r) => ({ ...r, claimable: !r.ownerId, macs: byId.get(r.id) ?? 0 }));
}

/** Adds a subscription bought with this person's email (before they had an account) to their account. */
export async function claimLicence(userId: string, email: string | null, id: string) {
  if (!email) return false;
  const [row] = await db().update(licences)
    .set({ ownerId: userId, ownerEmail: email.toLowerCase(), status: "active", activatedAt: new Date() })
    .where(and(eq(licences.id, id), isNull(licences.ownerId), eq(licences.status, "unused"), sql`lower(${licences.ownerEmail}) = ${email.toLowerCase()}`))
    .returning();
  if (row) await adoptMacs(userId).catch(() => {});
  return !!row;
}

/** "Kinelight Pro · Active" for the header menu and the account pages. */
export async function planSummary(userId: string) {
  const l = await licenceForUser(userId);
  if (!l) return null;
  const plans = await allPlans();
  return { planId: l.planId, name: plans.find((p) => p.id === l.planId)?.name ?? l.planId, live: isLive(l) };
}
