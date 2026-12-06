// A level taken to another level over a time: Fade steps on a video's picture.
import { onTick } from './frames';

/**
 * Take a level from `from` to `to` over `secs` seconds, calling `set` with the level so far — at most 25 times a second,
 * and always with the last one. Time only counts while `paused()` is false, so the fade holds still with the show's
 * Pause. It runs from the app's own tick, so it keeps going while Kinelight's window is covered. `live()` going false
 * ends it there (another fade has taken over). `done` is called when it gets to `to`. Returns a function that stops it.
 */
export function rampLevel(o: { from: number; to: number; secs: number; set: (v: number) => void; paused?: () => boolean; live?: () => boolean; done?: () => void }): () => void {
  let gone = 0, last = performance.now(), put = o.from, putAt = 0, over = false, off: (() => void) | null = null;
  const stop = () => { over = true; off?.(); off = null; };
  const step = () => {
    if (over) return;
    if (o.live && !o.live()) { stop(); return; }
    const t = performance.now();
    if (!o.paused?.()) gone += t - last;
    last = t;
    const k = o.secs > 0 ? Math.min(1, gone / (o.secs * 1000)) : 1;
    const v = Math.round((o.from + (o.to - o.from) * k) * 1000) / 1000;
    if (v !== put && (k >= 1 || t - putAt >= 40)) { put = v; putAt = t; o.set(v); }
    if (k >= 1) { stop(); o.done?.(); }
  };
  off = onTick(step);
  step();
  return stop;
}
