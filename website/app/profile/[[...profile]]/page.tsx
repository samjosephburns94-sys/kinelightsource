import { UserProfile } from "@clerk/nextjs";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { includedKeys, licenceForUser, planSummary } from "@/lib/licence";
import { FeatureList } from "@/components/plans";
import { AccountNav } from "@/components/account-nav";
import { ProfileCard } from "@/components/profile-card";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const u = await requireUser();
  let plan: Awaited<ReturnType<typeof planSummary>> = null, keys: string[] = [];
  try {
    plan = await planSummary(u.userId);
    const l = plan ? await licenceForUser(u.userId) : null;
    if (l) keys = await includedKeys(l);
  } catch { /* account pages still work while the database is being set up */ }
  return (
    <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
      <AccountNav active="/profile" plan={plan} />
      <p className="label mt-10">Account</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Profile</h1>
      <p className="mt-1 text-muted">Your photo and details, and how you sign in.</p>
      <div className="mt-10"><ProfileCard /></div>
      {plan && (
        <section className="card mt-10 p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-medium">Your plan: {plan.name}</h2>
            <Link href="/subscriptions" className="btn btn-sm sm:ml-auto">Manage subscription</Link>
          </div>
          <div className="mt-5"><FeatureList on={keys} dim={!plan.live} /></div>
        </section>
      )}
      <section className="mt-14">
        <h2 className="text-lg font-medium">Sign-in &amp; security</h2>
        <p className="mt-1 text-sm text-muted">Email addresses, password, Google, and the devices you’re signed in on.</p>
        <div className="profile-clerk mt-6">
          <UserProfile path="/profile" routing="path" appearance={{ elements: { profileSection__profile: { display: "none" } } }} />
        </div>
      </section>
    </div>
  );
}
