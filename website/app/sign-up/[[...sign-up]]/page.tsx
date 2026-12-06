import Link from "next/link";
import { SignUp } from "@clerk/nextjs";
import { SetupNotice } from "@/components/setup-notice";
import { clerkReady } from "@/lib/auth";

export const metadata = { title: "Create your account" };

export default function Page() {
  if (!clerkReady()) return <SetupNotice what="Sign-up" detail="Accounts open very soon." />;
  return (
    <div className="auth-page">
      <div className="auth-side">
        <div className="beam warm" style={{ left: "30%", ["--a" as string]: "-10deg", ["--b" as string]: "10deg" }} />
        <div className="relative">
          <p className="kicker">Create your account</p>
          <h1>Your show starts with an account.</h1>
          <p className="lead">Then activate your subscription or code, and sign in from the app.</p>
          <p className="mt-8 text-sm text-muted">Already have one? <Link href="/sign-in" className="text-fg underline-offset-4 hover:underline">Sign in</Link></p>
        </div>
      </div>
      <div className="auth-main">
        <SignUp path="/sign-up" routing="path" signInUrl="/sign-in" fallbackRedirectUrl="/activate" />
      </div>
    </div>
  );
}
