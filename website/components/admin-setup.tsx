import Link from "next/link";
import { SignOutButton } from "@clerk/nextjs";

export type Check = { name: string; ok: boolean; hint: string };

/** Admin → Finish setting up: what's connected, and the steps to add the database. */
export function SetupCard({ list, tables, host }: { list: Check[]; tables: boolean; host: string | null }) {
  const dbOk = list[1]?.ok ?? false;
  return (
    <section className="card p-6 sm:p-8">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-medium">Finish setting up</h2>
        <span className="chip chip-warm">{dbOk ? "One step left" : "Database needed"}</span>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-muted">Accounts and sign-in already work. Codes, subscriptions, payments, linking Macs and the sign-in switch keep their records in a database.{dbOk && host ? <> Connected to <span className="font-mono text-fg">{host}</span>.</> : null}</p>
      <ul className="mt-5 grid gap-2.5 text-sm sm:grid-cols-2">
        {list.map((c) => (
          <li key={c.name} className="flex items-center gap-3">
            <span className={`chip ${c.ok ? "chip-ok" : "chip-bad"}`}>{c.ok ? "OK" : "Missing"}</span>
            {c.name}
          </li>
        ))}
        <li className="flex items-center gap-3">
          <span className={`chip ${tables ? "chip-ok" : "chip-bad"}`}>{tables ? "OK" : "Missing"}</span>
          Tables
        </li>
      </ul>
      {!dbOk ? (
        <ol className="setup-steps mt-7">
          <li><b>Add a database in Vercel.</b> Open the <b>kinelight</b> project → <b>Storage</b> → <b>Create Database</b> → <b>Neon</b> (Postgres), and connect it to kinelight for every environment. It adds <code>DATABASE_URL</code> by itself.</li>
          <li><b>Redeploy.</b> Deployments → the newest one → <b>⋯</b> → <b>Redeploy</b>. New settings only reach new deployments.</li>
          <li><b>Come back here</b> and press <b>Create tables &amp; starter data</b>.</li>
        </ol>
      ) : (
        <form action="/admin/setup" method="post" className="mt-6">
          <button className="btn btn-primary">{tables ? "Update tables & starter data" : "Create tables & starter data"}</button>
        </form>
      )}
    </section>
  );
}

/** Signed in, but not as an admin: say which account this is instead of a blank 404. */
export function NotAdmin({ emails }: { emails: { email: string; verified: boolean }[] }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-20 sm:px-6">
      <section className="card p-8">
        <p className="label">Admin</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">This account isn’t an admin</h1>
        <p className="mt-3 text-muted">Admin opens for the Kinelight owner’s email address. You’re signed in with:</p>
        <ul className="mt-4 space-y-2">
          {emails.length === 0 && <li className="text-sm text-dim">No email address on this account.</li>}
          {emails.map((e) => (
            <li key={e.email} className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-sm">{e.email}</span>
              <span className={`chip ${e.verified ? "chip-ok" : "chip-warm"}`}>{e.verified ? "Verified" : "Not verified"}</span>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm text-dim">If you’re the owner, sign in with your own email — or add it to this account on your Profile page and verify it.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <SignOutButton redirectUrl="/sign-in?redirect_url=%2Fadmin"><button className="btn btn-primary">Sign in with another account</button></SignOutButton>
          <Link href="/profile" className="btn">Profile</Link>
        </div>
      </section>
    </div>
  );
}

/** What happened when Create / Update tables was pressed (from /admin/setup). */
export function SetupResult({ setup, step, what, why }: { setup?: string; step?: string; what?: string; why?: string }) {
  if (setup === "ok") return <p role="status" className="rounded-2xl border border-[#1f4a30] p-4 text-sm"><span className="text-ok">Tables and starter data are ready.</span> Everything below is live.</p>;
  if (setup !== "failed") return null;
  return (
    <div role="alert" className="rounded-2xl border border-[#4a2424] p-5 text-sm">
      <p><span className="text-bad">Setting up the tables stopped at step {step}.</span> Nothing is lost — press the button again once it’s fixed; every step is safe to repeat.</p>
      {what && <p className="mt-3 text-dim">Step: <span className="font-mono text-muted">{what}…</span></p>}
      {why && <p className="mt-1 text-dim">Database said: <span className="font-mono text-fg">{why}</span></p>}
    </div>
  );
}
