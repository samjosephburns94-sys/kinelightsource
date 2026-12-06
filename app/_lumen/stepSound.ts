'use client';
/**
 * Sound in the running order that plays alongside whatever else is playing.
 *
 * The show's main player plays one thing at a time: a piece, or a running-order video (it is the one that feeds the
 * screen). A sound clip that starts while the main player is busy gets a little player of its own here, so nothing
 * is cut off — a video, several sound clips, timers and fades all run together. A clip that is in the main player
 * when a video needs it is handed over here still playing. Each one is dropped when it ends or is stopped.
 */
import { rampLevel } from './pictureFade';
import { faded } from './soundFade';
import { player, ShowPlayer } from './player';
import type { Track } from './types';

type Handed = NonNullable<ReturnType<ShowPlayer['release']>>;

class SideSounds {
  private map = new Map<number, ShowPlayer>();      // by running-order step id
  private offs = new Map<number, () => void>();
  private held = new Set<number>();                 // held by the show's Pause
  private fades = new Map<number, () => void>();    // panic fades in progress
  private listeners = new Set<() => void>();
  private ticks = new Set<() => void>();
  /** Which steps are playing here, as text ("12,15"). It changes only when that does. */
  key = '';
  /** Each new media element (outputs.ts puts it on the chosen sound output, at the chosen level). */
  onMedia: ((el: HTMLMediaElement) => void) | null = null;
  /** Asked before a stuck clip is restarted; true = the sound output was the problem (as for the main player). */
  beforeRetry: (() => boolean) | null = null;
  /** A clip stopped moving and what was done about it (shown as a message). */
  onStall: ((text: string) => void) | null = null;
  /** A clip played right to its end (it wasn't stopped): its step id. */
  onEnded: ((stepId: number) => void) | null = null;

  /** Told when which clips are playing here changes. */
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  /** Told on every frame a clip here plays (for progress bars). */
  subscribeTicks = (fn: () => void) => { this.ticks.add(fn); return () => { this.ticks.delete(fn); }; };
  private tick() { for (const f of [...this.ticks]) f(); }
  private changed() {
    const k = [...this.map.keys()].join(',');
    if (k !== this.key) { this.key = k; for (const f of [...this.listeners]) f(); }
    this.tick();
  }

  get(stepId: number): ShowPlayer | null { return this.map.get(stepId) ?? null; }
  list(): ShowPlayer[] { return [...this.map.values()]; }
  ids(): number[] { return [...this.map.keys()]; }
  idOf(p: ShowPlayer): number | null { for (const [id, x] of this.map) if (x === p) return id; return null; }
  get any() { return this.map.size > 0; }

  private add(stepId: number): ShowPlayer {
    this.drop(stepId);
    const p = new ShowPlayer();
    p.onMedia = (el) => this.onMedia?.(el);
    p.beforeRetry = () => !!this.beforeRetry?.();
    p.onStall = (text) => this.onStall?.(text);
    p.onEnded = () => { if (this.map.get(stepId) !== p) return; this.drop(stepId, false); this.onEnded?.(stepId); };
    this.map.set(stepId, p);
    this.offs.set(stepId, p.subscribe(() => this.tick()));
    this.changed();
    return p;
  }
  /** Play a step's sound here, from its start. Null if it was stopped while loading, or its file has gone; throws if it won't play. */
  async start(stepId: number, track: Track): Promise<ShowPlayer | null> {
    const p = this.add(stepId);
    await p.load(track);
    if (this.map.get(stepId) !== p) return null;
    if (!p.media) { this.drop(stepId); return null; }
    try { await p.play(); } catch (e) { if (this.map.get(stepId) === p) this.drop(stepId); throw e; }
    if (this.map.get(stepId) !== p) { p.pause(); return null; }
    this.tick();
    return p;
  }
  /** Take a clip the main player was playing (handed over still playing, so it doesn't miss a beat). */
  adopt(stepId: number, h: Handed): ShowPlayer { const p = this.add(stepId); p.adopt(h); this.tick(); return p; }

  /** Stop one clip and forget it — or, with no id, all of them. */
  stop(stepId?: number) { if (stepId == null) { for (const id of this.ids()) this.drop(id); } else this.drop(stepId); }
  private drop(stepId: number, pause = true) {
    const p = this.map.get(stepId); if (!p) return;
    this.fades.get(stepId)?.(); this.fades.delete(stepId);
    this.offs.get(stepId)?.(); this.offs.delete(stepId);
    this.map.delete(stepId); this.held.delete(stepId);
    p.onEnded = null;
    const el = p.media;
    if (pause) { try { p.pause(); } catch { /* already gone */ } }
    // Let go of the file, so a finished clip doesn't keep it open.
    if (el) { el.onended = null; try { el.removeAttribute('src'); el.load(); } catch { /* ignore */ } }
    this.changed();
  }

  /** The show's Pause: every clip that's playing is held (they carry on with `resumeHeld`). */
  holdAll() { for (const [id, p] of this.map) if (p.playing) { p.pause(); this.held.add(id); } }
  /** Carry on after Pause. */
  resumeHeld() { for (const id of [...this.held]) { this.held.delete(id); const p = this.map.get(id); if (p) void p.play().catch(() => { if (this.map.get(id) === p) this.drop(id); }); } }
  /** A pause let go without carrying on (GO or Panic moves the show on from here): what it held is dropped. */
  dropHeld() { for (const id of [...this.held]) this.drop(id); }

  /** Panic: every clip fades out over `secs`, then stops. Asked again (a double tap) the fades carry on from where they've got to, faster. */
  fadeOutAll(secs: number) {
    for (const [id, p] of [...this.map]) {
      const el = p.media;
      if (!el || !p.playing) { this.drop(id); continue; }
      this.fades.get(id)?.();
      this.fades.set(id, rampLevel({ from: faded.of(el), to: 0, secs, set: (v) => faded.set(el, v), live: () => this.map.get(id) === p, done: () => this.drop(id) }));
    }
  }
}

export const side = new SideSounds();
/**
 * What a running-order video waits for before it starts: the screen output having its picture ready (outputs.ts sets
 * this). Started together, the output's copy is in step from the first frame; started blind, the copy has to chase a
 * video that is already running — on a big file that takes seconds of jumping about.
 */
export const videoStart: { ready: ((maxMs: number) => Promise<void>) | null } = { ready: null };
/** The player a running-order step is in right now: the main one, one of the side ones, or none. */
export const stepPlayer = (stepId: number): ShowPlayer | null => (player.track?.id === -stepId ? player : side.get(stepId));
/** Told on every frame anything from the running order plays, in whichever player (for a step's progress bar). */
export const subscribeSteps = (fn: () => void) => { const a = player.subscribe(fn), b = side.subscribeTicks(fn); return () => { a(); b(); }; };

/**
 * Play a running-order step's file.
 * - A sound clip never cuts anything off: with something already playing in the main player — a piece, a video, another
 *   clip — it plays alongside, in a player of its own. With nothing playing it uses the main player, as it always has.
 * - A video takes the screen, which is the main player. A sound clip playing there carries on: it is moved, still
 *   playing, to a player of its own. (A piece or another video there is replaced, as before.)
 * Says which player it went to, or null if it didn't start (stopped while loading, or its file has gone). Throws if
 * the browser won't play it.
 */
export async function playStep(stepId: number, kind: 'audio' | 'video', track: Track, loop = false): Promise<'main' | 'side' | null> {
  // "In use" is playing — or still opening its file: lines that follow each other with no gap run while the one
  // before is still loading, and that one mustn't be pushed out before it has even started.
  const busy = !!player.track && player.busy;
  if (kind === 'audio') {
    if (busy && player.track?.id !== -stepId) return (await side.start(stepId, track)) ? 'side' : null;
    side.stop(stepId);
  } else if (busy && player.track && player.track.id < 0 && player.track.audio && !player.track.video) {
    // A sound clip in the main player makes room for the video: handed over still playing — or, if it is still
    // opening its file, started in a player of its own instead.
    const clip = player.track, h = player.playing ? player.release() : null;
    if (h) side.adopt(-h.track.id, h);
    else void side.start(-clip.id, clip).catch(() => { /* it won't play: nothing to carry on */ });
  }
  await player.load(track, { loop: kind === 'video' && loop });
  // Stopped, cleared or overtaken by something else while its file was being opened — or the file has gone.
  if (player.track?.id !== track.id || !player.media) return null;
  await player.play(kind === 'video' && videoStart.ready ? () => videoStart.ready!(3000) : undefined);
  return player.track?.id === track.id ? 'main' : null;
}
