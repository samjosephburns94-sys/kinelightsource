// Keeping a silent copy of a video in step with the show player's clock — smoothly.
//
// The screen output, the 3D video wall, the previews and the video-mapping sampler each play their own copy of the
// loaded video, and each has to stay in time with the player.
//
// A small difference is closed by running the copy very slightly fast or slow — no jump at all. It only jumps when it
// is a long way out, and then it allows for how long a jump takes on THIS file. Some videos (a big picture, few key
// frames) take a second or more to land a jump: jumping to where the clock is now always lands behind on such a file,
// and jumping again each time meant the copy never got to show a moving picture at all. So every jump is timed, the
// next one aims that far ahead, and a copy that lands early simply waits on its frame until the clock gets there.

/** Closer than this (seconds): in step, normal speed. */
const NEAR = 0.03;
/** Behind by up to this: caught up by speed alone (at most a second and a half of running a little fast). Further: one jump — see `behind`. */
const CATCH = 0.4;
/** Ahead by more than this: the copy waits on its frame for the clock to arrive. */
const AHEAD = 0.12;
/** How hard the speed leans on the difference (a fifth of a second out → about 25 % faster or slower, the most it goes). */
const GAIN = 1.2;
const SLOW = 0.8, FAST = 1.25;
/** A first jump lands this far ahead of the clock — about the time a quick jump takes. Each jump after it aims by how long the last one really took. */
const LEAD = 0.15, LEAD_MAX = 3;

type Sync = { /** The file these numbers are for. */ src: string; /** How far ahead of the clock the next jump aims (seconds). */ lead: number; /** A jump is in flight, and when it was made. */ jumping: boolean; jumpAt: number; /** How far ahead the last jump aimed, until the copy is back in step. */ aim: number; /** When the copy was last set playing from a standstill (−1: not yet). */ playAt: number };
const syncs = new WeakMap<HTMLVideoElement, Sync>();
/** What has been learnt about each file's jumps (by its address), shared by every copy of it and kept for the session. */
const leads = new Map<string, number>();

/** The difference between two times in a file that goes round every `loop` seconds (0: it doesn't): the short way round. */
const wrap = (off: number, loop: number) => (loop > 0 ? ((off % loop) + loop + loop / 2) % loop - loop / 2 : off);

/**
 * One look at a copy: `want` is where the player's clock says the picture should be (seconds into the file; negative
 * = not yet), `playing` whether the player is. `loop` is the file's length when it is looping as a whole (then being
 * a whole loop apart, for a moment at the loop point, counts as in step).
 */
export function followClock(el: HTMLVideoElement, want: number, playing: boolean, loop = 0): void {
  const now = performance.now(), src = el.currentSrc || el.src || '';
  let s = syncs.get(el);
  if (!s || s.src !== src) { s = { src, lead: leads.get(src) ?? LEAD, jumping: false, jumpAt: 0, aim: 0, playAt: -1 }; syncs.set(el, s); }
  // A jump has landed: how long it took is how far ahead the next one aims (easing back down after quick ones).
  if (s.jumping && !el.seeking) { const took = (now - s.jumpAt) / 1000; s.lead = Math.min(LEAD_MAX, Math.max(LEAD, took * 1.15 + 0.05, s.lead * 0.7)); s.jumping = false; if (src) leads.set(src, s.lead); }
  if (!playing) {
    if (!el.paused) el.pause();
    if (el.playbackRate !== 1) el.playbackRate = 1;
    // Standing still (paused, or being skipped about): the exact frame.
    if (want >= 0 && Math.abs(el.currentTime - want) > 0.04 && !el.seeking) { try { el.currentTime = want; } catch { /* not ready yet */ } }
    return;
  }
  // The picture starts later than the sound: it waits where it is until its time comes.
  if (want < 0) { if (!el.paused) el.pause(); return; }
  // Still opening its file: it is set off at once (so it starts the moment it can) and judged when it has opened.
  if (el.readyState < 1) { if (el.paused) el.play().catch(() => { /* not ready yet: the next look tries again */ }); return; }
  // While a jump is landing there is nothing to judge.
  if (el.seeking) return;
  const off = wrap(el.currentTime - want, loop);   // + ahead of the clock, − behind it
  const rate = (r: number) => { if (Math.abs(el.playbackRate - r) > 0.004) el.playbackRate = r; };
  const jump = () => {
    let to = want + s.lead;
    if (loop > 0) to %= loop; else if (Number.isFinite(el.duration)) to = Math.min(el.duration - 0.05, to);
    try { el.currentTime = Math.max(0, to); s.jumping = true; s.jumpAt = now; s.aim = s.lead; } catch { /* not ready yet */ }
    rate(1);
  };
  // How far behind it may be before it jumps rather than runs a little fast:
  // - as far as CATCH — or as far as a jump on this file would hold the picture still anyway, when its jumps are slow;
  // - a second longer just after it has been set playing: a copy takes a moment to get going, and a jump then would
  //   only hold it up more;
  // - and a file whose jumps take longer than a jump can allow for is never going to land in step: it is left to
  //   catch up by speed from much further out, rather than jumping for ever.
  const justStarted = s.playAt >= 0 && now - s.playAt < 1500;
  const behind = s.lead >= LEAD_MAX ? 5 : Math.max(CATCH, Math.min(1.5, s.lead)) + (justStarted ? 1 : 0);
  if (off > AHEAD) {
    // Ahead of the clock. A jump that landed early waits on its frame until the clock arrives (no second jump). Further
    // ahead than its jump could have left it, the clock itself has gone back (a skip): go there.
    if (off > Math.max(s.lead, s.aim) + 0.3) jump();
    else { if (!el.paused) el.pause(); rate(1); return; }
  } else if (off < -behind) jump();
  else { s.aim = 0; rate(Math.abs(off) < NEAR ? 1 : Math.max(SLOW, Math.min(FAST, 1 - off * GAIN))); }
  if (el.paused) { s.playAt = now; el.play().catch(() => { /* not ready yet: the next look tries again */ }); }
}

/**
 * One silent copy of the video the show player has loaded — the screen output's, the video-mapping sampler's.
 *
 * It is told which file should be up at every look. When that changes, the picture that was up comes off AT ONCE:
 * a piece must never show the video of whatever played before it while its own file is still being fetched or
 * opened. And the new one only counts as showing (`shown`) once a frame of it is really there, in step with the clock.
 */
export class VideoCopy {
  /** The file (media id) this copy has been asked to show ('' = none). */
  private id = '';
  /** Has that file been put on the player yet? (Its address has to be fetched first.) And when. */
  private has = false;
  private srcAt = 0;
  /** A frame of the right file is up. */
  shown = false;
  /** The file it has been asked to show. */
  get file() { return this.id; }
  constructor(readonly el: HTMLVideoElement, private readonly urlOf: (id: string) => Promise<string | null>) {}

  /** One look (many times a second). Returns `shown`. */
  look(id: string, want: number, playing: boolean, loop = 0): boolean {
    const el = this.el;
    if (id !== this.id) {
      this.id = id; this.shown = false; this.has = false;
      // Off at once — just dropping the file would leave its last frame up, and waiting for the next file's address
      // would leave the old one playing in its place.
      try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* nothing was loaded */ }
      if (id) void this.urlOf(id).then((u) => { if (this.id !== id || !u) return; el.src = u; this.has = true; this.srcAt = performance.now(); }).catch(() => { /* no file: stays blank */ });
    }
    if (!id || !this.has) return false;
    if (el.loop !== loop > 0) el.loop = loop > 0;
    followClock(el, want, playing, loop);
    if (!this.shown && el.readyState >= 2 && !el.seeking) {
      // It has a frame of this file. It is shown once that frame is the right one, near enough — or after a few
      // seconds however far out it is (a copy that can't keep up still beats a black screen).
      if (want < 0 || Math.abs(wrap(el.currentTime - want, loop)) < 0.5 || performance.now() - this.srcAt > 4000) this.shown = true;
    }
    return this.shown;
  }
}
