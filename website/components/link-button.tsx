"use client";
import { useActionState, useEffect, useState } from "react";
import { linkThisMac, type LinkState } from "@/app/link/actions";
import { ROLE_HINT, ROLE_LABEL, ROLE_NOUN, otherRole, type Role } from "@/lib/roles";

type Holder = { id: string; name: string; seen: string };

/**
 * /link: choose whether this Mac is the main or the backup, see which Mac has each role now, and link.
 * If the chosen role is taken and the other is free, the Mac in it moves across.
 */
export function LinkChooser(props: {
  machine: string; name: string; callback: string; state: string; initial: Role; current: Role | null;
  holders: Record<Role, Holder[]>; limits: Record<Role, number>;
}) {
  const [role, setRole] = useState<Role>(props.initial);
  const [res, action, pending] = useActionState<LinkState, FormData>(linkThisMac, undefined);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (res && "token" in res && res.callback) {
      const u = new URL(res.callback);
      u.searchParams.set("token", res.token);
      if (res.state) u.searchParams.set("state", res.state);
      window.location.href = u.toString();
    }
  }, [res]);

  if (res && "token" in res) {
    const moved = res.moved ? <p className="text-sm text-muted">{res.moved.name} is now your {ROLE_NOUN[res.moved.role]}.</p> : null;
    if (res.callback) return <div className="space-y-2"><p className="text-ok">Linked as your {ROLE_NOUN[role]} — going back to Kinelight…</p>{moved}</div>;
    return (
      <div className="space-y-3">
        <p className="text-ok">Linked. Paste this into Kinelight → Settings → Account:</p>
        <div className="flex gap-2">
          <input readOnly value={res.token} className="input font-mono text-xs" onFocus={(e) => e.target.select()} />
          <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(res.token).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>
        </div>
        {moved}
        <p className="text-xs text-dim">Keep it private — it lets this Mac use your subscription.</p>
      </div>
    );
  }

  const taken = props.holders[role].length >= props.limits[role];
  const otherFree = props.holders[otherRole(role)].length < props.limits[otherRole(role)];
  return (
    <form action={action} className="space-y-5">
      {(["machine", "name", "callback", "state"] as const).map((k) => <input key={k} type="hidden" name={k} value={props[k]} />)}
      <input type="hidden" name="role" value={role} />
      <div className="role-pick" role="radiogroup" aria-label="Main or backup">
        {(["show", "edit"] as const).map((r) => (
          <button key={r} type="button" role="radio" aria-checked={role === r} className={role === r ? "on" : ""} onClick={() => setRole(r)}>
            <b>{ROLE_LABEL[r]}{props.current === r ? " · this Mac now" : ""}</b>
            <span>{ROLE_HINT[r]}</span>
            <small>{props.holders[r].length ? `Now: ${props.holders[r].map((h) => `${h.name} (${h.seen})`).join(", ")}` : "Free"}</small>
          </button>
        ))}
      </div>
      {taken && otherFree && <p className="text-sm text-muted">{props.holders[role].map((h) => h.name).join(", ")} will become your {ROLE_NOUN[otherRole(role)]}.</p>}
      {taken && !otherFree && <p className="text-sm text-warm">Both of your Macs are linked. Remove one below to link this Mac.</p>}
      <button className="btn btn-primary h-12 px-7" disabled={pending || (taken && !otherFree)}>{pending ? "Linking…" : `Link as ${ROLE_LABEL[role]}`}</button>
      {res && "error" in res && <p role="alert" className="text-sm text-bad">{res.error}</p>}
    </form>
  );
}
