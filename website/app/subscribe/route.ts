import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { paymentSettings } from "@/lib/stripe";
import { isPlanId, type PlanId } from "@/lib/plans";

/**
 * GET /subscribe?plan=kinelight|kinelight-pro — sends a signed-in person to that plan's Stripe Payment Link, tagged
 * with their account (client_reference_id) and their email filled in. The plan they get is worked out from what
 * Stripe says they paid, never from this link. No link for that plan yet → the Activate page.
 */
export async function GET(req: Request) {
  const u = await requireUser();
  const asked = new URL(req.url).searchParams.get("plan");
  const plan: PlanId = isPlanId(asked) ? asked : "kinelight-pro";
  const { links } = await paymentSettings();
  const link = links[plan];
  if (!link) return NextResponse.redirect(new URL(`/activate?plan=${plan}`, req.url), 303);
  const to = new URL(link);
  to.searchParams.set("client_reference_id", u.userId);
  if (u.email) to.searchParams.set("prefilled_email", u.email);
  return NextResponse.redirect(to.toString(), 303);
}
