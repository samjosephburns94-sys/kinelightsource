"use client";
import { useState } from "react";
import { MacShot } from "@/components/shots";
import type { Shot } from "@/lib/shots";

export type ShotTab = { label: string; caption: string; shot: Shot; title: string };

/** A tour of the real app: pick a page along the top, see it as it is. */
export function ShotTabs({ tabs }: { tabs: ShotTab[] }) {
  const [i, setI] = useState(0);
  const t = tabs[i];
  return (
    <div className="shot-tabs">
      <div className="st-tabs" role="tablist" aria-label="Kinelight pages">
        {tabs.map((x, k) => (
          <button key={x.label} type="button" role="tab" aria-selected={k === i} className="seg" aria-pressed={k === i} onClick={() => setI(k)}>{x.label}</button>
        ))}
      </div>
      <MacShot shot={t.shot} title={t.title} className="st-shot" />
      <p className="st-cap" aria-live="polite">{t.caption}</p>
      <div hidden>{tabs.map((x) => <link key={x.shot.src} rel="prefetch" href={x.shot.src} />)}</div>
    </div>
  );
}
