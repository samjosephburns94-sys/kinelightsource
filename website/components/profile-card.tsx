"use client";
import { useUser } from "@clerk/nextjs";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";

export type ClerkUser = NonNullable<ReturnType<typeof useUser>["user"]>;
const ROLES = ["Lighting designer", "Lighting operator", "Production manager", "Dance school or teacher", "Venue technician", "Events company", "Something else"];

function errText(e: unknown) {
  const c = e as { errors?: { longMessage?: string; message?: string }[]; message?: string };
  return c?.errors?.[0]?.longMessage || c?.errors?.[0]?.message || c?.message || "That didn’t save. Try again.";
}

/** The Kinelight profile: a photo, a name and a few details. Saved to the account (Clerk). */
export function ProfileCard() {
  const { isLoaded, user } = useUser();
  if (!isLoaded) return <div className="card p-8 text-muted">Loading your profile…</div>;
  if (!user) return null;
  return <ProfileForm key={user.id} user={user} />;
}

export function ProfileForm({ user }: { user: ClerkUser }) {
  const meta = (user.unsafeMetadata ?? {}) as Record<string, unknown>;
  const m = (k: string) => (typeof meta[k] === "string" ? (meta[k] as string) : "");
  const [f, setF] = useState({
    firstName: user.firstName ?? m("firstName"), lastName: user.lastName ?? m("lastName"),
    company: m("company"), role: m("role"), phone: m("phone"), city: m("city"),
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const field = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const first = f.firstName.trim(), last = f.lastName.trim();
    const extra: Record<string, string> = { company: f.company.trim(), role: f.role, phone: f.phone.trim(), city: f.city.trim() };
    try {
      try { await user.update({ firstName: first, lastName: last }); }
      catch { Object.assign(extra, { firstName: first, lastName: last }); } // name fields switched off in Clerk: keep the name with the details
      if (typeof user.updateMetadata === "function") await user.updateMetadata({ unsafeMetadata: extra });
      else await user.update({ unsafeMetadata: { ...meta, ...extra } });
      await user.reload();
      setMsg({ ok: true, text: "Saved." });
    } catch (err) { setMsg({ ok: false, text: errText(err) }); } finally { setBusy(false); }
  };

  const photo = async (file: File | null) => {
    if (file && file.size > 10 * 1024 * 1024) { setMsg({ ok: false, text: "That photo is over 10 MB — pick a smaller one." }); return; }
    setBusy(true); setMsg(null);
    try {
      await user.setProfileImage({ file });
      await user.reload();
      setMsg({ ok: true, text: file ? "Photo updated." : "Photo removed." });
    } catch (err) { setMsg({ ok: false, text: errText(err) }); } finally { setBusy(false); if (picker.current) picker.current.value = ""; }
  };

  return (
    <form onSubmit={save} className="card profile-card p-6 sm:p-8">
      <div className="pc-photo">
        <img src={user.imageUrl} alt="Your profile photo" width={112} height={112} />
        <div className="flex flex-col gap-2">
          <input ref={picker} id="pc-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => void photo(e.target.files?.[0] ?? null)} />
          <label htmlFor="pc-file" className="btn btn-sm">{user.hasImage ? "Change photo" : "Add a photo"}</label>
          {user.hasImage && <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => void photo(null)}>Remove</button>}
          <p className="text-xs text-dim">JPG, PNG or WebP, up to 10 MB.</p>
        </div>
      </div>
      <div className="pc-fields">
        <label className="block space-y-1.5"><span className="label">First name</span><input id="pc-first" className="input" value={f.firstName} onChange={field("firstName")} autoComplete="given-name" /></label>
        <label className="block space-y-1.5"><span className="label">Last name</span><input id="pc-last" className="input" value={f.lastName} onChange={field("lastName")} autoComplete="family-name" /></label>
        <label className="block space-y-1.5"><span className="label">Company or school</span><input id="pc-company" className="input" value={f.company} onChange={field("company")} autoComplete="organization" /></label>
        <label className="block space-y-1.5"><span className="label">What you do</span>
          <select id="pc-role" className="input" value={f.role} onChange={field("role")}><option value="">Choose…</option>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
        </label>
        <label className="block space-y-1.5"><span className="label">Phone</span><input id="pc-phone" className="input" type="tel" value={f.phone} onChange={field("phone")} autoComplete="tel" /></label>
        <label className="block space-y-1.5"><span className="label">Town or city</span><input id="pc-city" className="input" value={f.city} onChange={field("city")} autoComplete="address-level2" /></label>
        <div className="pc-save">
          <button className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
          {msg && <p role="status" className={`text-sm ${msg.ok ? "text-ok" : "text-bad"}`}>{msg.text}</p>}
        </div>
      </div>
    </form>
  );
}
