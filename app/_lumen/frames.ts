// Steady timing whatever the window is doing. Screen frames (requestAnimationFrame) stop when Kinelight's window is
// covered, on another Space or behind a full-screen app, and a background tab's timers are slowed to once a second —
// so show playback, tracking and beat detection would stall. A tiny worker ticks instead (workers aren't slowed).

type Tick = (now: number) => void;
const ticks = new Set<Tick>();
let worker: Worker | null = null;

function ensureWorker() {
  if (worker || typeof window === 'undefined') return;
  try {
    const src = 'let t=null;onmessage=(e)=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data)}';
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = () => { const now = performance.now(); for (const f of [...ticks]) f(now); };
    worker.postMessage(25);
  } catch { worker = null; }
}

/** About 40 times a second from the worker, while anyone is listening. Returns stop. */
export function onTick(f: Tick) {
  ticks.add(f); ensureWorker();
  if (!worker) { const t = setInterval(() => f(performance.now()), 25); return () => { clearInterval(t); ticks.delete(f); }; }
  return () => { ticks.delete(f); if (!ticks.size && worker) { worker.terminate(); worker = null; } };
}

/**
 * Run `fn` on every screen frame — and, whenever screen frames stop for more than a moment, from the worker's tick
 * instead (so it never pauses). Returns stop.
 */
export function everyFrame(fn: Tick) {
  let raf = 0, last = performance.now(), stopped = false;
  const frame = (now: number) => { if (stopped) return; last = performance.now(); raf = requestAnimationFrame(frame); fn(now); };
  raf = requestAnimationFrame(frame);
  const off = onTick((now) => { if (!stopped && now - last > 120) fn(now); });
  return () => { stopped = true; cancelAnimationFrame(raf); off(); };
}
