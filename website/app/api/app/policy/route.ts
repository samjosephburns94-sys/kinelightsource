import { appPolicy } from "@/lib/policy";
import { json } from "@/lib/http";

/**
 * GET /api/app/policy — read by every Kinelight Mac while it's open (every 30 s), signed in or not.
 * Linked Macs get the same answer inside /api/licence/refresh.
 */
export async function GET() {
  const { requireSignIn, message } = await appPolicy();
  return json({ v: 1, requireSignIn, message, time: new Date().toISOString() });
}
