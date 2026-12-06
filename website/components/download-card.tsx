import type { DownloadInfo } from "@/lib/downloads";

/** Download for Mac — on Subscriptions and Account once someone has a live subscription. */
export function DownloadCard({ d, live }: { d: DownloadInfo; live: boolean }) {
  const released = d.published ? new Date(d.published).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
  // Release notes as a few plain lines (GitHub notes are Markdown; headings, the checksum and install steps are skipped).
  const notes = d.notes.split(/\n+/).map((n) => n.replace(/^\s*(?:[-*+]|\d+\.)\s+/, "").replace(/[*_`]/g, "").trim())
    .filter((n) => n && !n.startsWith("#") && !/sha-?256|^download:/i.test(n)).slice(0, 4);
  return (
    <section className="card download-card p-6 sm:p-8">
      <div className="flex flex-wrap items-start gap-5">
        <div className="dl-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="#11140f" /><path d="M5.8 13.2a.7.7 0 0 1-.55-1.14l7-7.2a.35.35 0 0 1 .6.32l-1.35 4.25a.7.7 0 0 0 .66.95h4.94a.7.7 0 0 1 .55 1.14l-7 7.2a.35.35 0 0 1-.6-.32l1.35-4.25a.7.7 0 0 0-.66-.95z" fill="#a3e635" /></svg>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-medium">Kinelight for Mac{d.version ? ` ${d.version}` : ""}</h2>
          <p className="mt-1 text-sm text-muted">Mac only for now. {d.chip} · {d.macos}{d.size ? ` · ${d.size}` : ""}.</p>
          {(released || d.page) && (
            <p className="mt-1 text-xs text-dim">
              {released && <>Released {released}</>}{released && d.page ? " · " : ""}
              {d.page && <a href={d.page} target="_blank" rel="noreferrer" className="underline-offset-4 hover:text-fg hover:underline">Release notes</a>}
            </p>
          )}
          {notes.length > 0 && <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-dim">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
        </div>
        <div className="flex flex-col items-stretch gap-2">
          {live && d.url ? <a href="/download" className="btn btn-primary h-12 px-7">Download for Mac</a>
            : live ? <span className="btn h-12 px-7" aria-disabled="true">Download coming soon</span>
            : <a href="#plans" className="btn h-12 px-7">Subscribe to download</a>}
          <span className="text-center text-xs text-dim">Then open it and press Sign in.</span>
        </div>
      </div>
    </section>
  );
}

/** What Kinelight needs, for the pricing page and FAQ. */
export function Requirements({ d }: { d: Pick<DownloadInfo, "chip" | "macos"> }) {
  return (
    <ul className="ticks">
      <li>{d.chip}</li>
      <li>{d.macos}</li>
      <li>Your lights, and an Art-Net or sACN node (or a DMX interface that speaks either)</li>
      <li>Internet to sign in — then it runs offline, checking in at least every 15 days</li>
      <li>Optional: an iPad or iPhone for the remote (Kinelight Pro), any extra screen</li>
    </ul>
  );
}
