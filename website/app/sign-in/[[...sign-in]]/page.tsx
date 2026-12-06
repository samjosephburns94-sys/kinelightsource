import Link from "next/link";
import { SignIn } from "@clerk/nextjs";
import { SetupNotice } from "@/components/setup-notice";
import { clerkReady } from "@/lib/auth";

export const metadata = { title: "Sign in" };

export default function Page() {
  if (!clerkReady()) return <SetupNotice what="Sign-in" detail="Accounts open very soon." />;
  return (
    <div className="auth-page">
      <div className="auth-side">
        <div className="beam" style={{ left: "20%", ["--a" as string]: "-12deg", ["--b" as string]: "12deg" }} />
        <div className="beam warm" style={{ left: "55%", ["--a" as string]: "10deg", ["--b" as string]: "-8deg", animationDuration: "12s" }} />
        <div className="relative">
          <p className="kicker">Sign in</p>
          <h1>Welcome back to the stage.</h1>
          <p className="lead">See your plan, swap your main and backup Macs, and link Kinelight on a new Mac.</p>
          <p className="mt-8 text-sm text-muted">New to Kinelight? <Link href="/activate" className="text-fg underline-offset-4 hover:underline">Activate</Link></p>
        </div>
      </div>
      <div className="auth-main">
        <SignIn path="/sign-in" routing="path" signUpUrl="/sign-up" fallbackRedirectUrl="/account" />
      </div>
    </div>
  );
}
