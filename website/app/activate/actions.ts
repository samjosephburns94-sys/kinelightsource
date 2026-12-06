"use server";
import { requireUser } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { money, planInfo } from "@/lib/plans";
import { applyLivePrices } from "@/lib/prices";

export type SubState = { ok?: boolean; error?: string } | undefined;

/** Until card billing is switched on, a subscription request lands in Admin → Requests with the person's email. */
export async function requestSubscription(_p: SubState, form: FormData): Promise<SubState> {
  await applyLivePrices();
  const u = await requireUser();
  const org = String(form.get("org") ?? "").trim().slice(0, 120);
  const plan = planInfo(String(form.get("plan") ?? "")) ?? planInfo("kinelight-pro")!;
  try {
    await db().insert(schema.feedback).values({
      userId: u.userId, email: u.email, kind: "subscribe",
      title: `Subscription request${org ? ` — ${org}` : ""}`,
      body: `${plan.name} (${money(plan.price)}/month) for ${u.email ?? u.userId}.`,
    });
  } catch { return { error: "Couldn’t send that right now. Try again in a minute." }; }
  return { ok: true };
}
