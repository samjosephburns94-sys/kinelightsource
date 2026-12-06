import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { isLive, subscriptionsFor } from "@/lib/licence";
import { downloadSettings } from "@/lib/downloads";

/** GET /download — the Mac app, for anyone with a live subscription. Everyone else goes to Subscriptions. */
export async function GET(req: Request) {
  const u = await requireUser();
  const [subs, d] = await Promise.all([subscriptionsFor(u.userId, u.email).catch(() => []), downloadSettings()]);
  const live = subs.some((s) => !s.claimable && isLive(s));
  if (!live) return NextResponse.redirect(new URL("/subscriptions?download=subscribe", req.url), 303);
  if (!d.url) return NextResponse.redirect(new URL("/subscriptions?download=soon", req.url), 303);
  return NextResponse.redirect(d.url, 303);
}
