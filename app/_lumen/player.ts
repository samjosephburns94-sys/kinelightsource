import { curveAt } from './midiCurve';
import { beatAt, beatMapOf, sectionAt } from './beats';
import { everyFrame } from './frames';
import { mediaUrl } from './media';
import { chaseState, eventsBetween } from './timeline';
import type { TimelineEvent, Track, TrackMusic } from './types';

export type PlayerActions = {
  /** `snap` = jump straight there (used when scrubbing). */
  cue: (id: number, snap?: boolean) => void;
  /** Scrubbed to before the timeline's first cue: go to the state before it. */
  before?: (firstCueId: number) => void;
  /** Every piece starts from a blackout: before its first cue the stage is dark (no cue, no effects). */
  dark?: (o?: { firstCue?: number; keep?: boolean; snap?: boolean; /** A piece just loaded: its first cue, so the dark lights get ready for it (move in black). */ ready?: number }) => void;
  /** A piece's track played to the end (for its follow: go on to the next by itself). */
  ended?: (track: Track) => void;
  /** The playhead jumped (a skip): re-time whatever is counting down from the track. */
  /** After a skip while playing: where it went, and where it was just before. */
  seeked?: (time: number, from: number) => void;
  look: (id: number) => void;
  /** Blackout on / off, over `fade` seconds (the usual fade if not given). */
  blackout: (on: boolean, fade?: number) => void;
  /** A Stop effects event with its fade in / out and length. */
  fxStopEvent?: (e: TimelineEvent) => void;
  /** Put the effects back to normal (an effects event's override ends early: the track jumped or stopped). */
  fxReset?: () => void;
  fxStop: () => void;
  pyro: (id: number, on: boolean) => void;
  /** MIDI lane: do a recorded control again (a fader's level, or a button's press / release). */
  midi?: (target: unknown, value: number, edge: 'press' | 'release' | null) => void;
  /** A pyro-lane event: one device or a group; pyro fires (if armed), special effects run at the event's level. */
  pyroEvent?: (e: TimelineEvent, on: boolean) => void;
  /** Video map / Video wall lanes: fade the mapping amount or the wall's opacity to `to` (0..1) over `secs`. */
  videoLevel?: (which: 'videoMap' | 'videoWall', to: number, secs: number) => void;
  /** The level it's at now, so an event with a length can fade back to it. */
  videoLevelNow?: (which: 'videoMap' | 'videoWall') => number;
  /** Sound lane: fade the loaded piece's own sound (its fade level, 0..1) over `secs`; and where it is now. */
  sound?: (to: number, secs: number) => void;
  soundNow?: () => number;
  /** Spotify lane: do what a Spotify step does. */
  spotify?: (sp: NonNullable<TimelineEvent['spotify']>) => void;
  /** A House-lane event: go to a house preset (with its own fade unless one is given). */
  house?: (presetId: number, fade?: number) => void;
  /** What's running now, so an event with a length can put it back afterwards. */
  currentSpots?: () => NonNullable<TimelineEvent['spots']>;
  currentEffects?: () => unknown;
  restoreEffects?: (snapshot: unknown) => void;
  /** `jump`: the count has really moved (play, a skip, the music coming back in), not just been corrected. */
  tempo: (bpm: number, anchor: number, jump?: boolean) => void;
  /** What the track's music is doing at the playhead, every frame it plays (null: this track isn't setting the tempo). */
  music?: (m: TrackMusic | null) => void;
  edit: (trackId: number, fn: (events: TimelineEvent[]) => TimelineEvent[]) => void;
  /** Set which lights follow whom (a 'follow' event). */
  follow?: (spots: NonNullable<TimelineEvent['spots']>) => void;
};

/** An analysed track's BPM is averaged over this many beats around the playhead. */
const TEMPO_BEATS = 4;

/**
 * Plays one track at a time. The audio (or the video, if there's no audio) is the clock; every frame,
 * timeline events between the last frame and now are fired. Jumping chases the lighting state but never pyro.
 */
/** Seconds a piece holds after its music stops, before its end blackout (see Player.finish). */
export const PIECE_TAIL_SECS = 5;

export class ShowPlayer {
  track: Track | null = null;
  media: HTMLMediaElement | null = null;
  playing = false;
  recording = false;
  actions: PlayerActions | null = null;
  popout: Window | null = null;
  /** Called with each new media element (outputs.ts puts it on the chosen sound output and level). */
  onMedia: ((el: HTMLMediaElement) => void) | null = null;
  /** Start again at the end instead of finishing (a looping video in the running order). Set when it is loaded. */
  loop = false;
  /** Told when what's loaded plays to its end — for the little players that aren't the show's main one (they have no actions). */
  onEnded: ((track: Track) => void) | null = null;
  /** Whether tracks may set the show tempo right now (from the BPM source picker). */
  tempoAllowed: () => boolean = () => true;
  /** Lights timing (Settings): how many seconds later (+) or earlier (−) than the track's clock the lights run — timeline events and the tempo. */
  lightsLate: () => number = () => 0;
  private last = 0;
  /** Told when a playing track's clock stops moving and what was done about it (shown as a message). */
  onStall: ((text: string) => void) | null = null;
  private moveT = 0; private moveAt = 0; private unstuck = 0;
  /** Asked before a stuck track is restarted; true = the sound output was the problem and has been changed to the default. */
  beforeRetry: (() => boolean) | null = null;
  /** A snapshot of the player for fault-finding (written to backups/media/kl-diag by the page). */
  onDiag: ((d: Record<string, unknown>) => void) | null = null;
  diag(why: string): Record<string, unknown> {
    const el = this.media, s = el as (HTMLMediaElement & { sinkId?: string }) | null;
    return { why, at: new Date().toISOString(), track: this.track ? { id: this.track.id, name: this.track.name, audio: this.track.audio?.mediaId, video: this.track.video?.mediaId, trimStart: this.track.trimStart, trimEnd: this.track.trimEnd } : null,
      playingFlag: this.playing, hasMedia: !!el, tag: el?.tagName, src: (el?.currentSrc || el?.src || '').slice(0, 60), paused: el?.paused, ended: el?.ended, seeking: el?.seeking, currentTime: el?.currentTime, duration: el?.duration,
      readyState: el?.readyState, networkState: el?.networkState, error: el?.error ? { code: el.error.code, message: el.error.message } : null, volume: el?.volume, muted: el?.muted, rate: el?.playbackRate, sinkId: s?.sinkId, start: this.start, end: this.end === Infinity ? 'none' : this.end, unstuck: this.unstuck, url: typeof location !== 'undefined' ? location.href : '' };
  }
  /**
   * The track says it is playing but its clock has stood still: swap in a fresh player at the same place and carry on.
   * (Seen when a track is joined to a sound stage that isn't running.) Twice at most per play, then it just reports.
   */
  private async unstick() {
    const el = this.media, tr = this.track; if (!el || !tr) return;
    let info = `ready ${el.readyState}, network ${el.networkState}${el.error ? `, error ${el.error.code}` : ''}${el.paused ? ', paused' : ''}`;
    // Paused by something other than Kinelight's own Pause: just start it again.
    if (el.paused && this.unstuck === 0) {
      this.unstuck++;
      try { await el.play(); this.moveAt = performance.now(); this.onStall?.(`The track had been paused by something outside Kinelight, so it was started again (${info}).`); return; }
      catch (e) { info += `, ${(e as Error).name || 'could not start'}`; }
    }
    this.onDiag?.(this.diag('stuck: ' + info));
    if (++this.unstuck > 2) { if (this.unstuck === 3) this.onStall?.(`The track is not moving and restarting it didn't help (${info}).`); return; }
    const outputChanged = !!this.beforeRetry?.();
    const at = el.currentTime, src = el.currentSrc || el.src;
    const fresh = document.createElement(el.tagName.toLowerCase()) as HTMLMediaElement;
    fresh.preload = 'auto'; fresh.src = src; fresh.onended = el.onended; el.onended = null;
    try { el.pause(); } catch { /* already gone */ }
    this.media = fresh; this.onMedia?.(fresh);
    await new Promise<void>((res) => { fresh.addEventListener('loadedmetadata', () => res(), { once: true }); setTimeout(res, 3000); });
    if (this.media !== fresh || !this.playing) return;
    fresh.currentTime = at;
    try { await fresh.play(); } catch { /* the next press of play */ }
    this.moveT = at; this.moveAt = performance.now();
    this.onStall?.(outputChanged ? 'The chosen sound output isn\'t working, so the track is playing on this Mac\'s default output. Check the output is plugged in and switched on, then choose it again in Sound output.' : `The track had stopped moving, so it was restarted where it was (${info}).`);
  }
  private stopLoop: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private loadedId: number | null = null;
  private loadedKey = '';
  /** Goes up with every load (and whenever what's loaded is taken out): a load that has been overtaken stops there. */
  private loadSeq = 0;
  /** The load in progress (its file is being fetched or opened), if there is one. */
  private pending: Promise<void> | null = null;
  /** Is a track still being opened? (It has been asked for, but can't play yet.) */
  get loading() { return !!this.pending; }
  /** What has been asked to play and isn't running yet (the moment between the two). */
  private starting: HTMLMediaElement | null = null;
  /** In use: playing, about to, or still opening its file. (Lines that follow each other with no gap run while the one before is at one of those.) */
  get busy() { return this.playing || (!!this.starting && this.starting === this.media) || !!this.pending; }
  /** When the loaded track was asked for (performance.now() ms). */
  loadedAt = 0;

  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach((f) => f()); }
  /** Record on / off (shared by the Shows timeline and the Control show bar). */
  setRecording(on: boolean) { this.recording = on; this.emit(); }
  get time() { return this.media?.currentTime ?? 0; }
  get duration() { return this.media && Number.isFinite(this.media.duration) ? this.media.duration : this.track?.duration || 0; }

  /** Keep the latest edits of the loaded track without reloading its media. */
  sync(track: Track | null) {
    if (track && this.track && track.id === this.track.id) this.track = track;
  }

  /** Load a piece. `dark`: loading it between pieces (playhead at the start) puts the stage in its starting blackout. */
  async load(track: Track, opts: { dark?: boolean; loop?: boolean } = {}) {
    if (opts.dark && this.track?.id !== track.id) this.actions?.dark?.({ keep: true, snap: true, ready: firstCueOf(track) });
    const key = `${track.audio?.mediaId || ''}|${track.video?.mediaId || ''}`;
    this.loop = !!opts.loop;
    // Already loaded — or being loaded right now: then this waits for that same load (so "load, then play" plays).
    if (this.loadedId === track.id && this.loadedKey === key) { this.track = track; if (this.media) this.media.loop = this.loop; if (this.pending) await this.pending; return; }
    const seq = ++this.loadSeq;
    this.stop(false);
    this.clearUndo();
    this.track = track;
    this.loadedId = track.id; this.loadedKey = key; this.loadedAt = performance.now();
    // Every piece starts with the video wall and the video mapping at 0: they come up when its timeline brings them up.
    if (track.id > 0) { this.actions?.videoLevel?.('videoMap', 0, 0); this.actions?.videoLevel?.('videoWall', 0, 0); }
    this.media = null;
    const work = (async () => {
      const src = track.audio ? await mediaUrl(track.audio.mediaId) : track.video ? await mediaUrl(track.video.mediaId) : null;
      // Something else was loaded while this file was being fetched (or this one was taken out): its sound or picture
      // must not end up playing under the other track's name.
      if (this.loadSeq !== seq) return;
      if (!src) { this.emit(); return; }
      const el = document.createElement(track.audio ? 'audio' : 'video') as HTMLMediaElement;
      el.preload = 'auto'; el.src = src; el.loop = this.loop;
      // Every piece ends in a blackout: when the track runs out, the stage goes dark.
      el.onended = () => this.finish();
      // A trimmed track starts at its trim start.
      if (track.trimStart) el.addEventListener('loadedmetadata', () => { if (this.media === el && el.currentTime < track.trimStart!) { el.currentTime = track.trimStart!; this.last = track.trimStart!; } }, { once: true });
      this.media = el;
      this.onMedia?.(el);
      this.last = 0;
      this.emit();
    })();
    this.pending = work;
    try { await work; } finally { if (this.pending === work) this.pending = null; }
  }

  /**
   * The track played to its end (or its trim end): every piece ends in a blackout, then its follow. A piece first
   * holds for PIECE_TAIL_SECS after its music stops, so a track that ends abruptly still leaves time for the lights:
   * a cue fading as it ends carries on, and GO still works. Then the blackout, then the follow (its delay counts from
   * there). Playing, seeking, stopping or loading something else in the meantime calls the rest off.
   */
  private finish() {
    this.playing = false; this.stopLoop?.(); this.stopLoop = null; this.sendMusic(null);
    const t = this.track;
    if (t && t.id > 0 && !this.loop && PIECE_TAIL_SECS > 0) {
      this.tailUntil = performance.now() + PIECE_TAIL_SECS * 1000; this.emit();
      this.after(PIECE_TAIL_SECS * 1000, () => { this.tailUntil = 0; this.finishNow(); });
      return;
    }
    this.finishNow();
  }
  /** While a piece holds after its music (see finish): when the hold ends (performance.now() ms), else 0. */
  tailUntil = 0;
  private finishNow() {
    // A piece ends in a blackout; a running-order step's audio / video just ends. Either way the show hears about it
    // (its follow, or its pop-up).
    const t = this.track; if (t && t.id > 0) this.actions?.dark?.({ keep: true }); if (t) this.actions?.ended?.(t); if (t) this.onEnded?.(t);
    this.emit();
  }
  /** Pyro at or before this point (seconds) is not fired by playing from the top — see `play`. */
  private pyroAfter = -Infinity;
  /** Timeline events with a length put things back when it runs out: the timers doing that, for the loaded track. */
  private undo: ReturnType<typeof setTimeout>[] = [];
  /** Put-backs still waiting belong to the track that set them: they go when another is loaded (or this one is taken out). */
  private clearUndo() { this.undo.forEach((t) => clearTimeout(t)); this.undo = []; this.tailUntil = 0; }
  /** Put something back after `ms` — if the same track is still the one loaded then. */
  private after(ms: number, fn: () => void) { const id = this.track?.id; const t = setTimeout(() => { this.undo = this.undo.filter((x) => x !== t); if (this.track?.id === id) fn(); }, ms); this.undo.push(t); }
  /** Where the track starts and stops playing (its trim). */
  get start() { return this.track?.trimStart || 0; }
  get end() { return this.track?.trimEnd && this.track.trimEnd > this.start ? this.track.trimEnd : Infinity; }

  /** `ready`: something to wait for first (a video waits for the screen output to have its picture — see playStep). */
  async play(ready?: () => Promise<unknown>) {
    if (!this.media) { this.onDiag?.(this.diag('play called with nothing loaded')); return; }
    this.onDiag?.(this.diag('play called'));
    setTimeout(() => this.onDiag?.(this.diag('3 s after play called')), 3000);
    this.dropTail();
    if (this.media.currentTime < this.start - 0.05 || this.media.currentTime >= this.end) this.media.currentTime = this.start;
    const el = this.media, fromTop = el.currentTime <= this.start + 0.05;
    this.starting = el;
    try {
      if (ready) { try { await ready(); } catch { /* it plays anyway */ } }
      if (this.media === el) await el.play();
    } catch (e) { this.onDiag?.({ ...this.diag('play() refused'), reason: String((e as Error)?.name || e) + ': ' + String((e as Error)?.message || '') }); throw e; }
    finally { if (this.starting === el) this.starting = null; }
    // Taken out, or something else loaded, while it was starting: that one mustn't be left running unseen.
    if (this.media !== el) { try { el.pause(); } catch { /* already gone */ } return; }
    this.playing = true;
    this.last = this.media.currentTime - this.lightsLate();
    // Played from the top, whatever sits at the very start of the timeline happens too. An event at 0:00 — the video
    // wall coming up with the first note — used to be missed: the clock has always left 0:00 by the first look at it.
    // (Pyro is left exactly as it was: it only fires when the clock runs over it.)
    this.pyroAfter = this.last;
    if (fromTop) this.last = Math.min(this.last, this.start - 0.001);
    this.moveT = this.media.currentTime; this.moveAt = performance.now(); this.unstuck = 0;
    this.onDiag?.(this.diag('play pressed')); setTimeout(() => this.onDiag?.(this.diag('2.5 s after play')), 2500);
    this.applyTempo();
    this.sendMusic(this.media.currentTime - this.lightsLate());
    this.startLoop();
    this.emit();
  }

  /** One frame after another for as long as it plays. */
  private startLoop() {
    this.stopLoop?.();
    // Every screen frame — and still on time when Kinelight's window is covered or in the background (cues mustn't wait).
    this.stopLoop = everyFrame(() => {
      if (!this.playing || !this.media) return;
      const t = this.media.currentTime;
      // A loop goes round: at its end (or its trim's end) it starts again from its start — and after the file has gone
      // round by itself to 0:00, a trimmed one hops on to where its trim starts.
      if (this.loop && (t >= this.end || t < this.start - 0.05)) { this.media.currentTime = this.start; this.last = this.start - this.lightsLate(); this.moveT = this.start; this.moveAt = performance.now(); this.emit(); return; }
      if (t >= this.end) { this.media.pause(); this.finish(); return; }
      // Playing, but is the clock moving? A second and a half without it moving is a stuck track.
      if (Math.abs(t - this.moveT) > 0.02) { this.moveT = t; this.moveAt = performance.now(); }
      else if (performance.now() - this.moveAt > 1500 && !this.media.seeking && !this.media.ended) { this.moveAt = performance.now(); void this.unstick(); }
      // The lights' clock: the track's, moved by the lights timing.
      const tl = t - this.lightsLate();
      if (tl >= this.last) for (const e of eventsBetween(this.liveEvents, this.last, tl)) { if (e.kind === 'pyro' && e.time <= this.pyroAfter) continue; this.fire(e); }
      this.automate(tl, this.last);
      this.last = tl;
      // An analysed track: the show tempo is kept on the track's own beats.
      // Where the track has no BPM (no music, or no steady beat) the tempo is left where it was.
      this.followTrack(tl);
      this.emit();
    });
  }

  /** Loop on / off for what's loaded (a Video step's Loop switch changed while it plays). */
  setLoop(on: boolean) { this.loop = on; if (this.media) this.media.loop = on; }

  /**
   * Let go of what's loaded without stopping it: its media element — still playing — is handed to another player
   * (`adopt`), and this one is left empty. A sound clip that's playing makes room for a video this way without
   * missing a beat.
   */
  release(): { track: Track; el: HTMLMediaElement; playing: boolean; loop: boolean } | null {
    const el = this.media, track = this.track; if (!el || !track) return null;
    const out = { track, el, playing: this.playing, loop: this.loop };
    this.stopLoop?.(); this.stopLoop = null; el.onended = null;
    this.loadSeq++; this.pending = null; this.clearUndo();
    this.media = null; this.track = null; this.loadedId = null; this.loadedKey = ''; this.playing = false; this.loop = false; this.showHold = false;
    this.sendMusic(null);
    this.emit();
    return out;
  }
  /**
   * Take what's loaded right out of the player (a running-order clip that has been stopped, cleared or panicked away):
   * nothing is left loaded, so nothing of it stays on the video wall or the screen output, and nothing about the
   * lights is touched.
   */
  eject() {
    const el = this.media;
    this.pause();
    this.loadSeq++; this.pending = null; this.clearUndo();   // (a file still being fetched for it is dropped when it arrives)
    this.media = null; this.track = null; this.loadedId = null; this.loadedKey = ''; this.loop = false; this.showHold = false;
    if (el) { el.onended = null; try { el.removeAttribute('src'); el.load(); } catch { /* already gone */ } }
    this.emit();
  }
  /** Take over a media element another player was playing (see `release`), carrying on exactly where it is. */
  adopt(h: { track: Track; el: HTMLMediaElement; playing: boolean; loop: boolean }) {
    this.stop(false);
    this.loadSeq++; this.pending = null; this.clearUndo();
    this.track = h.track; this.media = h.el; this.loop = h.loop; this.loadedAt = performance.now();
    this.loadedId = h.track.id; this.loadedKey = `${h.track.audio?.mediaId || ''}|${h.track.video?.mediaId || ''}`;
    h.el.onended = () => this.finish();
    this.last = h.el.currentTime - this.lightsLate();
    this.moveT = h.el.currentTime; this.moveAt = performance.now(); this.unstuck = 0;
    if (h.playing) { this.playing = true; this.startLoop(); }
    this.emit();
  }

  pause() { this.media?.pause(); this.playing = false; this.stopLoop?.(); this.stopLoop = null; this.sendMusic(null); this.emit(); }

  /** A piece holding after its music (see finish) is called off: no blackout or follow from it. */
  private dropTail() { if (this.tailUntil) this.clearUndo(); }
  stop(rewind = true) {
    this.dropTail();
    this.pause();
    if (rewind && this.media) this.seek(this.start);
  }

  /** Jump to a time and bring the lights to the state they'd be in there. */
  /** Held by the show's Pause (it was playing): skips still move the show with it. */
  showHold = false;
  seek(t: number) {
    if (!this.media) return;
    this.dropTail();
    const time = Math.max(0, Math.min(this.duration || t, t)), from = this.media.currentTime;
    this.media.currentTime = time;
    this.last = time - this.lightsLate();
    if (this.playing) this.sendMusic(time - this.lightsLate());
    const a = this.actions, ev = this.liveEvents;
    a?.fxReset?.();
    if (a) {
      const st = chaseState(ev, time);
      a.blackout(st.blackout);
      // Video map / wall: jump to the level the events before here leave it at — a piece starts at 0, so before the
      // first one (or after one with a length that's run out and nothing before it) it's 0.
      if (this.track && this.track.id > 0) for (const k of ['videoMap', 'videoWall'] as const) {
        const before = ev.filter((e) => e.kind === k && e.time <= time + 1e-6).sort((x, y) => x.time - y.time);
        let level = 0;
        for (const e of before) if (!(e.duration && time > e.time + e.duration)) level = e.level ?? 1;
        a.videoLevel?.(k, level, 0);
      }
      if (st.light) { if (st.light.kind === 'cue' && st.light.ref != null) a.cue(st.light.ref, true); if (st.light.kind === 'look' && st.light.ref != null) a.look(st.light.ref); }
      else if (a.dark) a.dark({ firstCue: firstCueOf(this.track!) });
      else { const first = [...ev].filter((e) => e.kind === 'cue' && e.ref != null).sort((x, y) => x.time - y.time)[0]; if (first) a.before?.(first.ref!); }
      // Who's being followed at this point: the last tracking event before here.
      const fol = ev.filter((e) => e.kind === 'follow' && e.spots && e.time <= time + 1e-6).sort((x, y) => x.time - y.time).at(-1);
      if (fol) a.follow?.(fol.spots!);
      // Its own sound: where its Sound lane has it by here (before the first, or with none, full) — only for a piece
      // that has a Sound lane, so a running-order Fade on a piece without one isn't undone by a skip.
      if (this.track && this.track.id > 0 && ev.some((e) => e.kind === 'sound')) {
        let level = 1;
        for (const e of ev.filter((x) => x.kind === 'sound' && x.time <= time + 1e-6).sort((x, y) => x.time - y.time)) if (!(e.duration && time > e.time + e.duration)) level = e.level ?? 1;
        a.sound?.(level, 0);
      }
      // House lights: jumping into a piece puts them where its House lane has left them by here, at once (nothing
      // before here: they stay as they are).
      if (this.track && this.track.id > 0) { const hs = ev.filter((e) => e.kind === 'house' && e.preset != null && e.time <= time + 1e-6).sort((x, y) => x.time - y.time).at(-1); if (hs && time > hs.time + 0.05) a.house?.(hs.preset!, 0); }
      if (this.playing || this.showHold) a.seeked?.(time, from);
    }
    this.applyTempo();
    this.emit();
  }

  /** The piece's events, leaving out lanes that are switched off. */
  // (The Looks lane has gone from the timeline: any look events left on old pieces don't play.)
  get liveEvents(): TimelineEvent[] { const off = this.track?.lanesOff; const ev = (this.track?.events || []).filter((e) => e.kind !== 'look'); return off?.length ? ev.filter((e) => !off.includes(e.kind)) : ev; }

  /** True while a track that sets the tempo is playing. */
  get drivingTempo() { return this.playing && !!this.track?.useTempo && (!!this.track?.bpm || !!beatMapOf(this.track)); }

  /** The show isn't on this track's count right now (it has been through a stretch with no BPM). */
  private offBeat = false;
  /** One frame of a playing track: keep the show tempo on its beats, and tell the show what its music is doing. */
  private followTrack(tl: number) {
    if (this.track?.useTempo && this.tempoAllowed()) {
      const map = beatMapOf(this.track), free = !!(map && sectionAt(map, tl)?.free), at = map && !free ? beatAt(map.beats, tl, TEMPO_BEATS) : null;
      if (free) this.offBeat = true;
      if (at) this.followBeats(at);
    }
    this.sendMusic(tl);
  }
  private musicOn = false;
  /**
   * Tell the show what the music is doing at `tl` (the lights' time on the track; null = not playing): the BPM of the
   * tempo section there and the track's own beat count. BPM effects take their tempo from it.
   */
  private sendMusic(tl: number | null) {
    const send = this.actions?.music; if (!send) return;
    const tr = this.track, map = tr ? beatMapOf(tr) : null;
    if (tl == null || !tr?.useTempo || !this.tempoAllowed() || (!map && !tr.bpm)) { if (this.musicOn) { this.musicOn = false; send(null); } return; }
    this.musicOn = true;
    const now = performance.now();
    if (!map) { const bpm = tr.bpm || 120; send({ bpm, count: ((tl - (tr.beatOffset || 0)) * bpm) / 60, live: bpm, at: now }); return; }
    const sc = sectionAt(map, tl), at = sc && !sc.free ? beatAt(map.beats, tl, TEMPO_BEATS) : null;
    send(sc && at ? { bpm: sc.bpm, count: at.index + at.frac, live: at.bpm, at: now } : { bpm: null, count: 0, live: 0, at: now });
  }
  /** The tempo last given to the show from an analysed track's beats. */
  private tempoSet: { bpm: number; anchor: number } | null = null;
  /**
   * Put the show tempo on the track's beat map: the beat count comes straight from the map (so it can't drift, and is
   * right after any skip) and the BPM is the average over the beats around the playhead. The show is only told when
   * its own count has slipped a twentieth of a beat from the map, or the tempo has moved — in a steady stretch that's
   * seldom, at a tempo change at once.
   */
  private followBeats(at: { index: number; frac: number; bpm: number }, force = false) {
    const now = performance.now(), count = at.index + at.frac, s = this.tempoSet;
    const jump = force || this.offBeat; this.offBeat = false;
    if (!force && s && Math.abs(((now - s.anchor) / 60000) * s.bpm - count) < 0.05 && Math.abs(at.bpm / s.bpm - 1) < 0.015) return;
    const bpm = Math.round(at.bpm * 10) / 10, anchor = now - (count * 60000) / bpm;
    this.tempoSet = { bpm, anchor };
    this.actions?.tempo(bpm, anchor, jump);
  }
  applyTempo() {
    const tr = this.track;
    if (!tr?.useTempo || !this.media || !this.tempoAllowed()) return;
    // Analysed (Media › Analyse track): follow the track's own beats.
    const tl = this.media.currentTime - this.lightsLate();
    const map = beatMapOf(tr), at = map ? beatAt(map.beats, tl, TEMPO_BEATS) : null;
    if (map && sectionAt(map, tl)?.free) return;
    if (at) { this.followBeats(at, true); return; }
    if (!tr.bpm) return;
    this.actions?.tempo(tr.bpm, performance.now() - (this.media.currentTime - this.lightsLate() - (tr.beatOffset || 0)) * 1000, true);
  }

  /** The level each recorded fader move was last set to (so it's only sent when it changes). */
  private midiLevels = new Map<number, number>();
  /**
   * MIDI lane, every frame: a recorded fader move that the playhead is inside sets its control to the level of its
   * curve there; one the playhead has just gone past is left at its last level.
   */
  private automate(tl: number, prev: number) {
    const a = this.actions; if (!a?.midi || !this.track) return;
    for (const e of this.liveEvents) {
      const pts = e.kind === 'midi' ? e.midi?.pts : undefined;
      if (!pts?.length) continue;
      const end = e.time + pts.at(-1)![0];
      let v: number | null = null;
      if (tl >= e.time && tl <= end) v = curveAt(pts, tl - e.time);
      else if (prev < end && tl > end && prev >= e.time - 0.5) v = pts.at(-1)![1];
      if (v == null) continue;
      v = Math.round(v * 1000) / 1000;
      if (this.midiLevels.get(e.id) === v) continue;
      this.midiLevels.set(e.id, v);
      a.midi(e.midi!.target, v, null);
    }
  }

  private fire(e: TimelineEvent) {
    const a = this.actions; if (!a) return;
    // MIDI lane: a recorded button press (a fader's move is done frame by frame in automate).
    if (e.kind === 'midi' && e.midi?.press && a.midi) { const t = e.midi.target; a.midi(t, 1, 'press'); this.after(Math.max(0.05, e.duration || 0.1) * 1000, () => a.midi!(t, 0, 'release')); }
    if (e.kind === 'cue' && e.ref != null) a.cue(e.ref);
    if (e.kind === 'look' && e.ref != null) a.look(e.ref);
    // Events with a length (drag their end on the timeline) undo themselves when it runs out.
    const len = e.duration && e.duration > 0 ? e.duration * 1000 : 0;
    // (They put things back only if the same track is still loaded then: one left over from a piece that has gone
    // would move the next thing's video wall, blackout or followspots out of the blue.)
    if (e.kind === 'blackout') { a.blackout(!!e.on, e.fadeIn); if (len) this.after(len, () => a.blackout(!e.on, e.fadeOut)); }
    if (e.kind === 'videoMap' || e.kind === 'videoWall') { const k = e.kind, was = len ? a.videoLevelNow?.(k) : undefined; a.videoLevel?.(k, e.level ?? 1, e.fadeIn ?? 2); if (len && was != null) this.after(len, () => a.videoLevel?.(k, was, e.fadeOut ?? 2)); }
    if (e.kind === 'fxStop' && a.fxStopEvent) a.fxStopEvent(e);
    else if (e.kind === 'fxStop') { const was = len ? a.currentEffects?.() : undefined; a.fxStop(); if (len && was !== undefined) this.after(len, () => a.restoreEffects?.(was)); }
    if (e.kind === 'follow' && e.spots) { const was = len ? a.currentSpots?.() : undefined; a.follow?.(e.spots); if (len && was) this.after(len, () => a.follow?.(was)); }
    // Sound lane: the piece's own sound to a level (and back where it was when a length runs out).
    if (e.kind === 'sound') { const was = len ? a.soundNow?.() : undefined; a.sound?.(e.level ?? 1, e.fadeIn ?? 2); if (len && was != null) this.after(len, () => a.sound?.(was, e.fadeOut ?? 2)); }
    // Spotify lane (never chased on a jump: it would start the music).
    if (e.kind === 'spotify' && e.spotify) a.spotify?.(e.spotify);
    // House lights lane: go to a house preset (its own fade unless the event gives one).
    if (e.kind === 'house' && e.preset != null) a.house?.(e.preset, e.fade);
    if (e.kind === 'pyro' && (e.ref != null || e.group != null)) {
      const ms = Math.max(100, (e.duration || 0.5) * 1000);
      if (a.pyroEvent) { a.pyroEvent(e, true); setTimeout(() => a.pyroEvent!(e, false), ms); }
      else if (e.ref != null) { a.pyro(e.ref, true); setTimeout(() => a.pyro(e.ref!, false), ms); }
    }
  }

  /** Put an event on the loaded piece's timeline at a given time (Control: click the bar while REC is on). */
  recordAt(time: number, kind: TimelineEvent['kind'], ref?: number, extra: Partial<TimelineEvent> = {}): number | null {
    if (!this.track || !this.actions) return null;
    const id = Date.now() + Math.floor(Math.random() * 1000);
    const t = Math.max(0, Math.round(time * 100) / 100);
    // Tracking: one event per moment — changing who's followed right where there's already one updates it.
    if (kind === 'follow') { this.actions.edit(this.track.id, (list) => { const near = list.find((e) => e.kind === 'follow' && Math.abs(e.time - t) < 0.3); return near ? list.map((e) => (e === near ? { ...e, ...extra } : e)) : [...list, { id, time: t, kind, ref, ...extra }]; }); return id; }
    this.actions.edit(this.track.id, (list) => [...list, { id, time: t, kind, ref, ...extra }]);
    return id;
  }

  /** While recording, drop what the operator just did onto the timeline at the playhead. Returns the new event's id. */
  record(kind: TimelineEvent['kind'], ref?: number, extra: Partial<TimelineEvent> = {}): number | null {
    if (!this.recording || !this.playing || !this.track || !this.actions) return null;
    const time = Math.round(this.time * 100) / 100;
    const ev = this.track.events;
    if (ev.some((e) => e.kind === kind && e.ref === ref && e.on === extra.on && Math.abs(e.time - time) < 0.15)) return null;
    const id = Date.now() + Math.floor(Math.random() * 1000);
    // Mark as already passed so it doesn't fire again on this pass.
    this.last = Math.max(this.last, time);
    this.actions.edit(this.track.id, (list) => [...list, { id, time, kind, ref, ...extra }]);
    return id;
  }
}

export const player = new ShowPlayer();

/** The id of a piece's first cue on its timeline. */
function firstCueOf(track: Track): number | undefined {
  return [...(track.events || [])].filter((e) => e.kind === 'cue' && e.ref != null).sort((x, y) => x.time - y.time)[0]?.ref;
}
