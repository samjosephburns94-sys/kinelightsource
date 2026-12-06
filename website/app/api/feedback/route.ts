import { auth, currentUser } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { activationForToken } from "@/lib/licence";
import { bearer, handle, json } from "@/lib/http";
import { forwardRequest } from "@/lib/requests";

/**
 * POST /api/feedback { kind, title, body, appVersion } — from Kinelight → Account (device token) or the website.
 * Saved for Admin → Requests and, if set up, sent on to a Google Sheet / Notion webhook.
 */
export const POST = handle(async (req: Request) => {
  const b = (await req.json().catch(() => ({}))) as Record<string, string>;
  const title = (b.title ?? "").trim().slice(0, 200);
  if (!title) return json({ error: "title_required" }, 400);
  let userId: string | null = null, email: string | null = null, mac: string | null = null;
  const token = bearer(req);
  if (token?.startsWith("klt_")) {
    const a = await activationForToken(token);
    if (!a) return json({ error: "unknown_token" }, 401);
    userId = `device:${a.id}`;
    mac = a.name;
    const [l] = await db().select({ email: schema.licences.ownerEmail }).from(schema.licences).where(eq(schema.licences.id, a.licenceId));
    email = l?.email ?? null;
  } else {
    userId = (await auth()).userId;
    if (!userId) return json({ error: "signed_out" }, 401);
    email = (await currentUser())?.primaryEmailAddress?.emailAddress ?? null;
  }
  const kind = b.kind === "problem" ? "problem" : "feature";
  const body = (b.body ?? "").slice(0, 10000);
  const appVersion = b.appVersion?.slice(0, 40) ?? null;
  await db().insert(schema.feedback).values({ userId, email, title, kind, body: mac ? `${body}${body ? "\n\n" : ""}— from ${mac}` : body, appVersion });
  await forwardRequest({ kind, title, body, email, mac, appVersion });
  return json({ ok: true });
});
