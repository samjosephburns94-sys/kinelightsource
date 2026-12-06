import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSetting, setSetting } from "@/lib/settings";
import { FEATURES, PLANS } from "@/lib/plans";

/**
 * Data changes that need no new tables, run once by themselves on the first request after a deploy (so there's
 * nothing to press). plans_v2: the two plans — Kinelight (control & patching) and Kinelight Pro (everything) —
 * with the new feature names and the busk and network switches.
 */
let once: Promise<void> | null = null;
export function ensurePlans() {
  return (once ??= run().catch((e) => { once = null; throw e; }));
}

async function run() {
  if (await getSetting("plans_v2")) return;
  const d = db();
  const { features, plans, planFeatures } = schema;
  for (const [i, f] of FEATURES.entries()) {
    await d.insert(features).values({ key: f.key, name: f.name, description: f.description, paid: f.key !== "core", sort: i })
      .onConflictDoUpdate({ target: features.key, set: { name: f.name, description: f.description, paid: f.key !== "core", sort: i } });
  }
  for (const [i, p] of PLANS.entries()) {
    await d.insert(plans).values({ id: p.id, name: p.name, description: p.tagline, sort: i })
      .onConflictDoUpdate({ target: plans.id, set: { name: p.name, description: p.tagline, sort: i } });
    await d.delete(planFeatures).where(eq(planFeatures.planId, p.id));
    await d.insert(planFeatures).values(p.features.map((featureKey) => ({ planId: p.id, featureKey }))).onConflictDoNothing();
  }
  await setSetting("plans_v2", "1");
}
