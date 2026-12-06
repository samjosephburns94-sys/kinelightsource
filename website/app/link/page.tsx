import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { isLive, licenceForUser, machinesFor } from "@/lib/licence";
import { CodeForm } from "@/components/code-form";
import { LinkChooser } from "@/components/link-button";
import { SetupNotice } from "@/components/setup-notice";
import { ago, since } from "@/lib/format";
import { ONLINE_MS, ROLE_LABEL, ROLE_NOUN, type Role } from "@/lib/roles";
import { PlanPicker } from "@/components/plans";
import { removeMac } from "@/app/account/actions";

export const metadata = { title: "Link this Mac" };

/**
 * Kinelight opens this page in the browser:
 *   /link?machine=<id>&name=<Mac name>&role=show|edit&callback=http://127.0.0.1:8787/licence/callback&state=<nonce>
 * You choose main or backup here (the app's choice comes ticked), then the device token goes back to the
 * callback (or is shown to copy).
 */
export default async function LinkPage({ searchParams }: PageProps<"/link">) {
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) ?? "";
  const machine = one("machine"), name = one("name") || "this Mac";
  const asked: Role = one("role") === "edit" ? "edit" : "show";

  const u = await requireUser();
  let licence;
  try { licence = await licenceForUser(u.userId); }
  catch { return <SetupNotice what="Linking" />; }

  if (!machine) {
    return (
      <Shell title="Open this from Kinelight">
        <p className="text-muted">In Kinelight, press <span className="text-fg">Sign in</span> on the sign-in screen (or Settings → Account). It brings you here with your Mac’s details.</p>
      </Shell>
    );
  }

  if (!licence || !isLive(licence)) {
    return (
      <Shell title="First, start your subscription">
        <p className="text-muted">{name} needs a live subscription to link. Choose a plan, or type in the code you were given.</p>
        <div className="mt-6"><PlanPicker compact /></div>
        <p className="mt-4 text-sm text-muted">Then come back to this tab — or <Link href="/subscriptions" target="_blank" className="text-fg underline underline-offset-4">see your subscriptions</Link>. Been given a code? Type it in:</p>
        <div className="mt-6"><CodeForm /></div>
      </Shell>
    );
  }

  const macs = await machinesFor(licence.id);
  const mine = macs.find((m) => m.machineId === machine) ?? null;
  const seen = (d: Date | null) => (since(d) < ONLINE_MS ? "online" : `seen ${ago(d)}`);
  const holders = {
    show: macs.filter((m) => m.role === "show" && m.machineId !== machine).map((m) => ({ id: m.id, name: m.name, seen: seen(m.lastSeenAt) })),
    edit: macs.filter((m) => m.role === "edit" && m.machineId !== machine).map((m) => ({ id: m.id, name: m.name, seen: seen(m.lastSeenAt) })),
  };
  const full = holders.show.length >= licence.maxShow && holders.edit.length >= licence.maxEdit;

  return (
    <Shell title={mine ? `${name} is linked` : `Link ${name}`}>
      <p className="text-muted">{mine ? `It’s your ${ROLE_NOUN[mine.role as Role]}. Link it again to change that or to fix the link.` : "Is it your main Mac or your backup? You can swap them any time, in Kinelight or on your account page."}</p>
      <div className="mt-7">
        <LinkChooser machine={machine} name={name} callback={one("callback")} state={one("state")} initial={(mine?.role as Role) ?? asked} current={(mine?.role as Role) ?? null}
          holders={holders} limits={{ show: licence.maxShow, edit: licence.maxEdit }} />
      </div>
      {full && (
        <div className="mt-8 rounded-xl border border-line p-5">
          <p className="text-sm">Linked now:</p>
          {[...holders.show.map((h) => ({ ...h, role: "show" as Role })), ...holders.edit.map((h) => ({ ...h, role: "edit" as Role }))].map((m) => (
            <div key={m.id} className="mt-3 flex items-center gap-3">
              <div><p>{m.name}</p><p className="text-xs text-dim">{ROLE_LABEL[m.role]} · {m.seen}</p></div>
              <form action={removeMac} className="ml-auto"><input type="hidden" name="id" value={m.id} /><button className="btn btn-sm btn-danger">Remove</button></form>
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-20">
      <div className="card p-8 sm:p-10">
        <p className="label">Kinelight on your Mac</p>
        <h1 className="mt-2 text-2xl font-semibold">{title}</h1>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}
