// The video wall's level, live.
//
// The show keeps where the wall is going (videoWall.brightness). A fade takes the picture there over a time, and it
// runs here — not by rewriting the show 25 times a second, which redraws the whole app (and rebuilds the 3D stage)
// each time and made fades stutter. The screen output's veil runs the fade as one smooth move; the 3D wall and the
// previews ask `now`. House lights have always worked this way (the show holds the target, the engine does the fade).
import { onTick } from './frames';
import type { ShowState } from './types';

type Opts = {
  /** Hold still while this is true (the show's Pause; a video that hasn't started yet). */
  paused?: () => boolean;
  /** Going false ends the fade where it has got to (see `cut`). */
  live?: () => boolean;
  /** It got there. */
  done?: () => void;
  /** It was ended part-way by `live`, at this level: the show should be told, so the level stays there. */
  cut?: (at: number) => void;
};
type Fade = Opts & { from: number; to: number; ms: number; gone: number; last: number; held: boolean; off: () => void };

class WallFade {
  private f: Fade | null = null;
  /** A level this fader has been put at (a video starting at its own level, a fade cut short): what it reads as until the show's own value catches up. */
  private rest: number | null = null;
  /** Levels this fader has itself just asked the show to take — so the show catching up isn't mistaken for a hand on the wall's fader. */
  private asked: { v: number; t: number }[] = [];
  private listeners = new Set<() => void>();
  private told = 0;
  /** Goes up whenever a fade starts, is held, carries on or ends — the moments the output's veil has to be set going again. */
  phase = 0;
  /** Goes up a dozen times a second while a fade runs (and with `phase`), for anything that shows the level. */
  stamp = 0;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private tell(phase: boolean) { if (phase) this.phase++; this.stamp++; this.told = performance.now(); for (const fn of [...this.listeners]) fn(); }
  private ask(v: number) { const t = performance.now(); this.asked = [...this.asked.filter((a) => t - a.t < 1000).slice(-3), { v, t }]; }

  /** The fade that's running: where it's going, how long it has left (seconds), and whether it is being held. */
  get running(): { to: number; left: number; held: boolean } | null { const f = this.f; return f ? { to: f.to, left: Math.max(0, f.ms - this.gone(f)) / 1000, held: f.held } : null; }
  /** How much of a fade's time has run, to this very moment (not just to the last look at it) — so the level is even at any frame rate. */
  private gone(f: Fade) { return f.held ? f.gone : Math.min(f.ms, f.gone + Math.max(0, performance.now() - f.last)); }
  /** The wall's level right now: part-way through a fade — or `target`, the show's own value, when none is running. */
  now(target: number): number {
    const f = this.f; if (!f) return this.rest ?? target;
    const k = f.ms > 0 ? Math.min(1, this.gone(f) / f.ms) : 1;
    return f.from + (f.to - f.from) * k;
  }

  /**
   * Take the level from `from` to `to` over `secs`. A fade already running gives way (without its `done` or `cut`).
   * Whoever calls this tells the show that `to` is where the wall is going (see `wallTo`).
   */
  start(from: number, to: number, secs: number, o: Opts = {}) {
    const was = this.f; this.f = null; was?.off(); this.rest = null; this.ask(to);
    if (!(secs > 0) || Math.abs(to - from) < 0.001) { this.rest = to; this.tell(true); o.done?.(); return; }
    const f: Fade = { ...o, from, to, ms: secs * 1000, gone: 0, last: performance.now(), held: !!o.paused?.(), off: () => {} };
    this.f = f;
    f.off = onTick(() => this.step(f));
    this.tell(true);
  }
  private step(f: Fade) {
    if (this.f !== f) return;
    // (Ended in its last moments, it counts as having got there: a fade to nothing mustn't leave a sliver of picture.)
    if (f.live && !f.live()) { const at = f.ms > 0 && this.gone(f) / f.ms > 0.97 ? f.to : this.now(f.to); this.f = null; f.off(); if (f.cut) { this.rest = at; this.ask(at); } this.tell(true); f.cut?.(at); return; }
    const t = performance.now(), hold = !!f.paused?.();
    if (!f.held) f.gone += t - f.last;   // (the time since the last look counts by how that look left it, so `now` in between agrees)
    f.last = t;
    if (f.gone >= f.ms) { this.f = null; f.off(); this.tell(true); f.done?.(); return; }
    if (hold !== f.held) { f.held = hold; this.tell(true); }
    else if (!hold && t - this.told >= 80) this.tell(false);
  }
  /** Put the level straight somewhere (a video starting at its own level). It reads as that at once; the caller tells the show. */
  put(level: number) { const f = this.f; this.f = null; f?.off(); this.rest = level; this.ask(level); this.tell(true); }
  /** End any fade where it is, quietly. The level is then whatever the show says. */
  stop() { const f = this.f; if (!f && this.rest == null) return; this.f = null; f?.off(); this.rest = null; this.asked = []; this.tell(true); }
  /**
   * The show's own value for the wall changed (or was confirmed). If it is one this fader asked for, the show is just
   * catching up. If it isn't — and it isn't where a running fade is going — the level has been moved by hand (the
   * wall's fader, an undo, another show opened): the fade gives way and the level is the show's.
   */
  follow(target: number) {
    const f = this.f, same = (v: number) => Math.abs(v - target) < 0.0005, t = performance.now();
    const i = this.asked.findIndex((a) => t - a.t < 1000 && same(a.v));
    if (i >= 0) this.asked.splice(0, i + 1);
    if (f) { if (i < 0 && !same(f.to)) this.stop(); return; }
    if (this.rest != null && (i < 0 || same(this.rest))) { this.rest = null; this.tell(true); }
  }
}

export const wallFade = new WallFade();

/**
 * Take the show's video wall to a level (0..1) over a time — smoothly. The show is told once where the wall is going;
 * the fade itself runs here: the screen output does it as one even move, and the 3D wall and the previews follow it.
 * False if this show has no video wall. (`cut` is looked after here: a fade ended part-way leaves the show at the
 * level it had got to.)
 */
export function wallTo(show: ShowState, setShow: (fn: (s: ShowState) => ShowState) => void, to: number, secs: number, o: Omit<Opts, 'cut'> = {}): boolean {
  const wall = show.videoWall; if (!wall) return false;
  const put = (v: number) => setShow((s) => (s.videoWall && (s.videoWall.brightness ?? 1) !== v ? { ...s, videoWall: { ...s.videoWall, brightness: v } } : s));
  wallFade.start(wallFade.now(wall.brightness ?? 1), to, secs, { ...o, cut: put });
  put(to);
  return true;
}
