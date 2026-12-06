import "server-only";
import { cache } from "react";
import { auth, currentUser } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { isAdminUser } from "@/lib/admins";

export const clerkReady = () => !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && !!process.env.CLERK_SECRET_KEY;

/** The signed-in Clerk user, fetched once per request however many places ask. */
const me = cache(() => currentUser());

export async function requireUser() {
  await connection(); // always per-request, never prerendered
  if (!clerkReady()) redirect("/?setup=clerk");
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  const user = await me();
  const email = user?.primaryEmailAddress?.emailAddress?.toLowerCase() ?? null;
  const meta = (user?.unsafeMetadata ?? {}) as Record<string, unknown>;
  const name = user?.firstName ?? (typeof meta.firstName === "string" && meta.firstName ? meta.firstName : null);
  return { userId, email, name, imageUrl: user?.imageUrl ?? null, company: typeof meta.company === "string" ? meta.company : null };
}

/** The signed-in person's admin status, with their addresses (for the "no admin access" page). */
export async function adminCheck() {
  const u = await requireUser();
  const user = await me();
  return {
    user: u,
    ok: isAdminUser(user),
    emails: (user?.emailAddresses ?? []).map((e) => ({ email: e.emailAddress, verified: e.verification?.status === "verified" })),
  };
}

export async function requireAdmin() {
  const a = await adminCheck();
  if (!a.ok) notFound();
  return a.user;
}

export async function isAdmin() {
  if (!clerkReady()) return false;
  const { userId } = await auth();
  if (!userId) return false;
  return isAdminUser(await me());
}
