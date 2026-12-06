"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { licenceForUser, linkMachine, type Role } from "@/lib/licence";

export type LinkState =
  | { token: string; callback: string | null; state: string | null; moved: { name: string; role: Role } | null }
  | { error: string }
  | undefined;

export async function linkThisMac(_prev: LinkState, form: FormData): Promise<LinkState> {
  const u = await requireUser();
  const machine = String(form.get("machine") ?? "").slice(0, 128);
  const name = String(form.get("name") ?? "Mac");
  const role: Role = form.get("role") === "edit" ? "edit" : "show";
  const callback = safeCallback(String(form.get("callback") ?? ""));
  const state = String(form.get("state") ?? "").slice(0, 200) || null;
  if (!machine) return { error: "Open this page from Kinelight on your Mac." };
  const l = await licenceForUser(u.userId);
  if (!l) return { error: "Start your subscription first." };
  const r = await linkMachine(l, machine, name, role);
  revalidatePath("/account");
  if (!r.ok) return { error: r.error };
  return { token: r.token, callback, state, moved: r.moved ? { name: r.moved.name, role: r.moved.role } : null };
}

/** Only hand tokens back to the Kinelight app on this Mac. */
function safeCallback(cb: string): string | null {
  if (!cb) return null;
  try {
    const u = new URL(cb);
    if (u.protocol === "kinelight:") return u.toString();
    if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost") && u.port) return u.toString();
  } catch {}
  return null;
}
