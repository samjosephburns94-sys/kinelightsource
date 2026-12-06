"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { activateCode, licenceForUser, removeMachine, setMachineRole } from "@/lib/licence";

export type CodeState = { error?: string; ok?: boolean } | undefined;

export async function submitCode(_prev: CodeState, form: FormData): Promise<CodeState> {
  const u = await requireUser();
  try {
    const r = await activateCode(u.userId, u.email, String(form.get("code") ?? ""));
    if (!r.ok) return { error: r.error };
  } catch (e) {
    console.error(e);
    return { error: "Activation isn't available right now. Try again in a minute." };
  }
  revalidatePath("/account");
  revalidatePath("/activate");
  revalidatePath("/link");
  return { ok: true };
}

export async function removeMac(form: FormData) {
  const u = await requireUser();
  const l = await licenceForUser(u.userId);
  if (!l) return;
  await removeMachine(l.id, String(form.get("id")));
  revalidatePath("/account");
  revalidatePath("/link");
}

/** Your Macs → Make main / Make backup. If the other Mac has that role, the two swap. */
export async function setMacRole(form: FormData) {
  const u = await requireUser();
  const l = await licenceForUser(u.userId);
  if (!l) return;
  await setMachineRole(l.id, String(form.get("id")), form.get("role") === "edit" ? "edit" : "show");
  revalidatePath("/account");
  revalidatePath("/link");
}
