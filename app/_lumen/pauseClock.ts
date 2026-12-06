/**
 * Show timers that Pause can hold: follows, waits and cue delays. While paused nothing counts down; carrying on
 * restarts each one with exactly the time it had left.
 */
type T = { fn: () => void; left: number; due: number; h: ReturnType<typeof setTimeout> | null };
const timers = new Map<number, T>();
let nextId = 1;
let frozen = false;

function arm(id: number, t: T) {
  t.due = Date.now() + t.left;
  t.h = setTimeout(() => { timers.delete(id); t.fn(); }, Math.max(0, t.left));
}

/** Like setTimeout, but held by Pause. */
export function later(fn: () => void, ms: number): number {
  const id = nextId++;
  const t: T = { fn, left: Math.max(0, ms), due: 0, h: null };
  timers.set(id, t);
  if (!frozen) arm(id, t);
  return id;
}
export function cancel(id: number | null | undefined) {
  if (id == null) return;
  const t = timers.get(id); if (!t) return;
  if (t.h) clearTimeout(t.h);
  timers.delete(id);
}
export function freezeTimers() {
  if (frozen) return; frozen = true;
  const now = Date.now();
  for (const t of timers.values()) { if (t.h) clearTimeout(t.h); t.h = null; t.left = Math.max(0, t.due - now); }
}
export function thawTimers() {
  if (!frozen) return; frozen = false;
  for (const [id, t] of timers) arm(id, t);
}
export const timersFrozen = () => frozen;
