"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin, requireUser } from "@/lib/auth";
import { claimLicence, grantLicence } from "@/lib/licence";

/** Adds a subscription bought with this person's email before they had an account. */
export async function claim(form: FormData) {
  const u = await requireUser();
  await claimLicence(u.userId, u.email, String(form.get("id") ?? ""));
  revalidatePath("/subscriptions");
  revalidatePath("/account");
}

/** Admins only: a free subscription on their own account, to run through everything without paying. */
export async function freeForMe() {
  const u = await requireAdmin();
  await grantLicence({ userId: u.userId, email: u.email, planId: "kinelight-pro", batch: "Gift", note: "Admin’s own free subscription", expiresAt: null });
  revalidatePath("/subscriptions");
  revalidatePath("/account");
}
