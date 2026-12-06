"use server";
import { requireUser } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { forwardRequest } from "@/lib/requests";

export type FbState = { ok?: boolean; error?: string } | undefined;

export async function sendFeedback(_p: FbState, form: FormData): Promise<FbState> {
  const u = await requireUser();
  const title = String(form.get("title") ?? "").trim().slice(0, 200);
  if (!title) return { error: "Give it a short title." };
  const kind = form.get("kind") === "problem" ? "problem" : "feature";
  const body = String(form.get("body") ?? "").slice(0, 10000);
  try {
    await db().insert(schema.feedback).values({ userId: u.userId, email: u.email, title, kind, body });
  } catch { return { error: "Couldn't send that right now. Try again soon." }; }
  await forwardRequest({ kind, title, body, email: u.email });
  return { ok: true };
}
