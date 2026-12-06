import { activationForToken, appAccount, licenceFile, setMachineRole } from "@/lib/licence";
import { bearer, handle, json } from "@/lib/http";

/**
 * POST /api/licence/role   Authorization: Bearer <device token>   { role: "show" | "edit" }
 * Kinelight → Settings → Account → This Mac: Main / Backup. If the other Mac has that role, the two swap.
 * Answers like /api/licence/refresh, with the new signed file, so the change shows straight away on both sides.
 */
export const POST = handle(async (req: Request) => {
  const token = bearer(req);
  if (!token) return json({ error: "no_token" }, 401);
  const a = await activationForToken(token);
  if (!a || a.revokedAt) return json({ error: "This Mac isn’t linked any more — sign in again." }, 401);
  const body = (await req.json().catch(() => ({}))) as { role?: unknown };
  const role = body.role === "show" || body.role === "edit" ? body.role : null;
  if (!role) return json({ error: "role must be show or edit" }, 400);
  const r = await setMachineRole(a.licenceId, a.id, role);
  if (!r.ok) return json({ error: r.error }, 409);
  const fresh = (await activationForToken(token)) ?? a;
  const { status, file, policy } = await licenceFile(fresh);
  const account = await appAccount(fresh).catch(() => null);
  return json({ status, licence: file, account, policy: { requireSignIn: policy.requireSignIn, message: policy.message }, moved: r.moved });
});
