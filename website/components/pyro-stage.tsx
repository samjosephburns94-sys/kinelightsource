"use client";
import { useEffect, useState } from "react";
import StageScene, { type StageState } from "@/components/stage-scene";

const DEMO: (number[] | undefined)[] = [[0, 3], [1, 2], undefined, [0], [3], [1, 2]];

/** The pyro page's 3D stage: gerbs downstage firing through a little cue list of their own. */
export function PyroStage() {
  const [s, set] = useState<StageState>({ look: "warm", fx: "cross", gobo: 1, fire: 0, dim: 0.5 });
  useEffect(() => {
    let i = 0;
    const id = window.setInterval(() => {
      const w = DEMO[i++ % DEMO.length];
      set((x) => ({ ...x, fire: x.fire + 1, fireAt: w, look: i % 3 === 0 ? "party" : "warm", fx: i % 2 ? "cross" : "sweep" }));
    }, 3200);
    return () => window.clearInterval(id);
  }, []);
  return <div className="pyro-stage"><StageScene state={s} mode="pyro" className="pyro-canvas" /></div>;
}
