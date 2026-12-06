"use client";
import { useEffect, useState, type ReactNode } from "react";
import StageScene, { type StageState } from "@/components/stage-scene";

/** Looks the hero stage runs through on its own: real gobos from Kinelight's library, and the odd pyro hit. */
const SCENES: (Partial<StageState> & { pyro?: boolean })[] = [
  { look: "warm", fx: "fan", gobo: 0 },
  { look: "party", fx: "ballyhoo", gobo: 2 },
  { look: "cool", fx: "sweep", gobo: 5 },
  { look: "white", fx: "follow", gobo: -1 },
  { look: "warm", fx: "cross", gobo: 1, pyro: true },
  { look: "party", fx: "fan", gobo: 3 },
  { look: "cool", fx: "ballyhoo", gobo: 4, pyro: true },
];

export function HeroStage({ children }: { children: ReactNode }) {
  const [s, set] = useState<StageState>({ look: "warm", fx: "fan", gobo: 0, fire: 0 });
  useEffect(() => {
    let i = 0;
    const id = window.setInterval(() => {
      i = (i + 1) % SCENES.length;
      const { pyro, ...p } = SCENES[i];
      set((x) => ({ ...x, ...p, fire: pyro ? x.fire + 1 : x.fire }));
    }, 5200);
    return () => window.clearInterval(id);
  }, []);
  return (
    <section className="hero">
      <div className="hero-fallback" aria-hidden="true">
        <div className="beam" style={{ left: "6%", ["--a" as string]: "-18deg", ["--b" as string]: "6deg" }} />
        <div className="beam warm" style={{ left: "38%", ["--a" as string]: "10deg", ["--b" as string]: "-10deg", animationDuration: "11s" }} />
        <div className="beam" style={{ right: "4%", ["--a" as string]: "-4deg", ["--b" as string]: "18deg", animationDuration: "13s" }} />
      </div>
      <StageScene state={s} className="hero-canvas" />
      <div className="hero-shade" aria-hidden="true" />
      <div className="hero-inner"><div className="hero-copy">{children}</div></div>
    </section>
  );
}
