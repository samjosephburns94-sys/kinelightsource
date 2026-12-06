import { auth, currentUser } from "@clerk/nextjs/server";
import { activateCode, featureKeys } from "@/lib/licence";
import { handle, json } from "@/lib/http";

/** POST /api/licence/activate  { code }  — signed-in user (Clerk session cookie or Bearer session token). */
export const POST = handle(async (req: Request) => {
  const { userId } = await auth();
  if (!userId) return json({ error: "signed_out" }, 401);
  const body = (await req.json().catch(() => ({}))) as { code?: string };
  const user = await currentUser();
  const r = await activateCode(userId, user?.primaryEmailAddress?.emailAddress?.toLowerCase() ?? null, body.code ?? "");
  if (!r.ok) return json({ error: "activate_failed", message: r.error }, 400);
  return json({ licence: r.licence.id, plan: r.licence.planId, features: await featureKeys(r.licence) });
});
