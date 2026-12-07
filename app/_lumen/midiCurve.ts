// Recorded MIDI fader moves (midiRec.ts): the curve between their points.
/** The level of a recorded fader event `dt` seconds after its start (straight lines between the points). */
export function curveAt(pts: [number, number][], dt: number) {
  if (!pts.length) return 0;
  if (dt <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [t1, v1] = pts[i];
    if (dt <= t1) { const [t0, v0] = pts[i - 1]; return t1 > t0 ? v0 + ((v1 - v0) * (dt - t0)) / (t1 - t0) : v1; }
  }
  return pts.at(-1)![1];
}


/** Fewer points, same shape: drop each point that sits on the line between its neighbours (within `tol`). */
export function simplify(pts: [number, number][], tol = 0.02): [number, number][] {
  if (pts.length <= 2) return pts;
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [t0, v0] = out.at(-1)!, [t1, v1] = pts[i], [t2, v2] = pts[i + 1];
    const mid = t2 > t0 ? v0 + ((v2 - v0) * (t1 - t0)) / (t2 - t0) : v1;
    if (Math.abs(mid - v1) > tol) out.push(pts[i]);
  }
  out.push(pts.at(-1)!);
  return out;
}

