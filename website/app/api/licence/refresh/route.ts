import { activationForToken, appAccount, licenceFile } from "@/lib/licence";
import { bearer, handle, json } from "@/lib/http";

/**
 * POST /api/licence/refresh   Authorization: Bearer <device token>
 * Called by Kinelight on launch and every 30 s while it's open. Always returns a signed file when the token is
 * known — a removed or revoked Mac gets a "locked" file, so the app can trust the change — plus, for display,
 * the subscription and both Macs (`account`) and the website's rules for the app (`policy`).
 */
export const POST = handle(async (req: Request) => {
  const token = bearer(req);
  if (!token) return json({ error: "no_token" }, 401);
  const a = await activationForToken(token);
  if (!a) return json({ error: "unknown_token" }, 401);
  const { status, file, policy } = await licenceFile(a);
  const account = await appAccount(a).catch(() => null);
  return json({ status, licence: file, account, policy: { requireSignIn: policy.requireSignIn, message: policy.message } });
});
