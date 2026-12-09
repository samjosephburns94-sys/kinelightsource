'use client';
/**
 * Where the show's picture and sound go.
 *
 * Screen: the loaded piece's back-wall video, full screen on a projector / TV / LED wall processor — on whichever
 * display you choose — kept in time with the track. Brightness and Black are yours to ride.
 * Sound: which output the music plays from (the Mac's speakers, an audio interface, HDMI…), its level and mute.
 * Both are kept on this computer.
 */
import { mediaUrl } from './media';
import { player } from './player';
import { side, videoStart } from './stepSound';
import { calls } from './calls';
import { makeLimiter } from './limiter';
import { faded } from './soundFade';
import { cleanDb, ensureLevel, levelDb, soundFileOf, trackLevel, type TrackLevel } from './trackLevel';
import { VideoCopy } from './videoSync';
import { wallFade } from './wallFade';
import { applyFxDom, fxNow } from './videoFx';
import type { VideoWall } from './types';

export type DisplayInfo = { id: string; label: string; x: number; y: number; width: number; height: number; primary: boolean };
type MacBridge = { displays?: () => Promise<DisplayInfo[]> };
const mac = () => (typeof window === 'undefined' ? undefined : (window as unknown as { kinelight?: MacBridge }).kinelight);

const load = <T,>(key: string, fallback: T): T => { try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return fallback; } };
const keep = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ } };

/** A turned-up sound's place in the sound path: its gain, and (once it has needed one) its limiter. */
type Stage = { gain: GainNode; limit: { input: AudioNode; output: AudioNode } | null; hot: boolean; joined: boolean; limitJoined: boolean };

class Outputs {
  // ---------- screen ----------
  /** box: where the video sits on the output (fractions of its width / height); fit: how it fills that box. */
  screen = load('kinelight-screen-out', { displayId: '', brightness: 1, black: false, box: { x: 0, y: 0, w: 1, h: 1 }, fit: 'contain' as 'contain' | 'cover' | 'fill' });
  /** The show's video wall (its own Video / Black switch and brightness, from Control). */
  wall: VideoWall | null | undefined = null;
  private win: Window | null = null;
  private video: HTMLVideoElement | null = null;
  /** The output's own copy of the loaded video, kept on the right file and in step (videoSync). */
  private copy: VideoCopy | null = null;
  /** Is the right picture up on the output? (The video is kept out of sight until it is.) */
  private pictureOn = false;
  private veil: HTMLDivElement | null = null;
  private fx: HTMLDivElement | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<() => void>();
  version = 0;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit() { this.version++; this.listeners.forEach((f) => f()); }
  get screenOpen() { return !!this.win && !this.win.closed; }

  /** Every display this computer has (the Mac app knows them all; a browser asks permission first). */
  async displays(): Promise<DisplayInfo[]> {
    const m = mac();
    if (m?.displays) return m.displays();
    const w = window as unknown as { getScreenDetails?: () => Promise<{ screens: { label: string; left: number; top: number; width: number; height: number; isPrimary: boolean }[] }> };
    if (w.getScreenDetails) {
      try { const d = await w.getScreenDetails(); return d.screens.map((s, i) => ({ id: `${s.left},${s.top}`, label: s.label || `Screen ${i + 1}`, x: s.left, y: s.top, width: s.width, height: s.height, primary: s.isPrimary })); } catch { /* not allowed */ }
    }
    return [{ id: '', label: 'A window — drag it to the screen you want', x: window.screenX + 60, y: window.screenY + 60, width: 960, height: 540, primary: true }];
  }

  setScreen(p: Partial<Outputs['screen']>) { this.screen = { ...this.screen, ...p }; keep('kinelight-screen-out', this.screen); this.paint(); this.emit(); }

  /** How bright the output is right now (0 when black) — for previews. */
  /** How much of the video the wall / screen output shows (0 = black): the output's Brightness and Black, times the
   *  video wall's own level (Video wall timeline lane) and its Black switch on Control. */
  // (The wall's level is asked of wallFade: part-way through a picture fade it is where the fade has got to, not where
  // the show says the wall is going.)
  static levelOf(screen: { black: boolean; brightness: number }, wall: VideoWall | null | undefined) { return screen.black || wall?.mode === 'black' ? 0 : Math.max(0, Math.min(1, screen.brightness * wallFade.now(wall?.brightness ?? 1))); }
  get level() { return Outputs.levelOf(this.screen, this.wall); }
  /** Put the output straight to this wall's level, without the quarter-second blend: a video that starts at a set level mustn't show at the old one first. */
  cut(wall: VideoWall | null | undefined) { this.wall = wall; this.cutNext = true; this.paint(); this.cutNext = false; }
  /** Is the output showing the loaded video's own picture yet? (Not while it is still fetching or opening the file.) */
  get showing() { return this.pictureOn; }
  /**
   * Resolves once the output has the loaded video's picture ready — at once if no output is open or what's loaded has
   * no video, and after `maxMs` at the latest. (A running-order video starts when this does: see playStep.)
   */
  whenShown(maxMs: number): Promise<void> {
    return new Promise((done) => {
      const t0 = performance.now();
      const look = () => {
        const id = player.track?.video?.mediaId || '';
        if (!this.screenOpen || !id || (this.copy?.file === id && this.copy.shown) || performance.now() - t0 >= maxMs) done(); else setTimeout(look, 25);
      };
      if (this.screenOpen) this.tick();
      look();
    });
  }
  /** A picture fade started, was held, carried on or ended: the veil is set going now (not at the next look), and anything showing the level is told. */
  fadeMoved() { if (wallFade.phase !== this.seenPhase) { this.seenPhase = wallFade.phase; this.paint(); } this.emit(); }
  private seenPhase = -1;

  /** Open the video output full screen on a display (or bring it back if it's already open). */
  openScreen(d?: DisplayInfo) {
    if (this.screenOpen && !d) { this.win!.focus(); return true; }
    this.closeScreen(false);
    const r = d || { x: window.screenX + 60, y: window.screenY + 60, width: 960, height: 540, primary: true };
    const full = d && !d.primary ? ',fullscreen=yes' : '';
    const w = window.open('', 'kinelight-video', `popup,left=${r.x},top=${r.y},width=${r.width},height=${r.height}${full}`);
    if (!w) return false;
    w.document.title = 'Kinelight — video output';
    w.document.body.innerHTML = '';
    w.document.body.style.cssText = 'margin:0;background:#000;overflow:hidden;height:100vh;cursor:none';
    const v = w.document.createElement('video');
    // (Out of sight until a frame of the right video is up — see tick.)
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.style.cssText = 'position:fixed;background:#000;opacity:0';
    const veil = w.document.createElement('div');
    veil.style.cssText = 'position:fixed;inset:0;background:#000;pointer-events:none;transition:opacity .25s';
    v.ondblclick = () => { if (w.document.fullscreenElement) void w.document.exitFullscreen(); else void w.document.documentElement.requestFullscreen?.(); };
    // Effects (videoFx): sheets laid over the picture, under the veil.
    const fx = w.document.createElement('div');
    fx.style.cssText = 'position:fixed;pointer-events:none;overflow:hidden';
    w.document.body.appendChild(v); w.document.body.appendChild(fx); w.document.body.appendChild(veil);
    this.fx = fx;
    this.win = w; this.video = v; this.veil = veil; this.copy = new VideoCopy(v, mediaUrl); this.pictureOn = false; this.veilKey = '';
    if (d) this.setScreen({ displayId: d.id });
    this.timer = setInterval(() => this.tick(), 50);
    this.tick(); this.emit();
    return true;
  }
  closeScreen(emit = true) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try { this.win?.close(); } catch { /* ignore */ }
    this.win = null; this.video = null; this.veil = null; this.fx = null; this.copy = null; this.pictureOn = false;
    if (emit) this.emit();
  }

  private paint() {
    if (this.video) {
      const b = this.screen.box, st = this.video.style;
      st.left = `${b.x * 100}%`; st.top = `${b.y * 100}%`; st.width = `${b.w * 100}%`; st.height = `${b.h * 100}%`; st.objectFit = this.screen.fit;
    }
    const veil = this.veil; if (!veil) return;
    const wall = this.wall, black = this.screen.black || wall?.mode === 'black';
    /** How dark the veil is for a wall level. */
    const dark = (b: number) => String(Math.round((1 - (black ? 0 : Math.max(0, Math.min(1, this.screen.brightness * b)))) * 10000) / 10000);
    const f = wallFade.running, at = wallFade.now(wall?.brightness ?? 1);
    // The veil is only touched when what it should be doing changes. A fade in progress is set going once and then left
    // alone: nudging it along step by step is what made fades uneven.
    const key = f ? `fade|${wallFade.phase}|${black}|${this.screen.brightness}` : `still|${black}|${this.screen.brightness}|${at}`;
    if (key === this.veilKey && !this.cutNext) {
      // A fade that is set going is left to the screen — but it is checked at every look. If the veil isn't where the
      // fade has got to (it never set off, or something knocked it off course) it is set going again from the right
      // place: the picture's level can lag by a look or two, never stay wrong.
      if (!f || f.held || !this.win) return;
      let got = NaN; try { got = Number(this.win.getComputedStyle(veil).opacity); } catch { /* window going */ }
      if (!(Math.abs(got - Number(dark(at))) > 0.08)) { this.veilOff = 0; return; }
      if (++this.veilOff < 2) return;
    }
    this.veilKey = key; this.veilOff = 0;
    const st = veil.style;
    if (!f) {
      // Not fading: a change blends over a quarter of a second (a fader being moved) — or goes straight there (`cut`).
      st.transition = this.cutNext ? 'none' : 'opacity .25s'; st.opacity = dark(at);
      if (this.cutNext) { void veil.offsetHeight; st.transition = 'opacity .25s'; }
      return;
    }
    // Fading: from where it has got to, to where it is going, in the time it has left — one even move that the screen
    // draws by itself, however busy the app is. Held (the show's Pause): it stands still where it is.
    st.transition = 'none'; st.opacity = dark(at); void veil.offsetHeight;
    if (!f.held && f.left > 0) { st.transition = `opacity ${f.left.toFixed(3)}s linear`; st.opacity = dark(f.to); }
  }
  /** What the veil was last set to do. */
  private veilKey = '';
  /** How many looks in a row a running fade's veil has been found off course. */
  private veilOff = 0;
  private cutNext = false;

  private tick() {
    if (!this.screenOpen) { this.closeScreen(); return; }
    const tr = player.track, v = this.video!;
    const want = tr ? player.time - (tr.audio ? tr.videoOffset || 0 : 0) : 0;
    // A looping video (the whole file): the output's own copy goes round by itself.
    const loops = !!tr && player.loop && !tr.audio && !(player.start > 0) && player.end === Infinity;
    // The copy is told which video should be up. When that changes, the old picture comes off at once — a piece never
    // shows the video of whatever played before it while its own is still being fetched — and the copy is kept in
    // step with the player's clock (see videoSync). It stays out of sight until a frame of the right video is there.
    const on = this.copy!.look(tr?.video?.mediaId || '', want, player.playing, loops ? player.duration : 0);
    if (on !== this.pictureOn) { this.pictureOn = on; v.style.opacity = on ? '1' : '0'; }
    applyFxDom(this.fx, v, on ? fxNow() : []);
    this.paint();
  }

  // ---------- sound ----------
  sound = load('kinelight-sound-out', { sinkId: '', volume: 1, muted: false });
  /** A chosen sound output that turned out not to work (unplugged, switched off): tracks use the Mac's default output until another is chosen. */
  badSink = '';
  /** The chosen output can't play sound right now. Returns true if there was one to fall back from. */
  sinkFailed() { if (!this.sound.sinkId || this.badSink === this.sound.sinkId) return false; this.badSink = this.sound.sinkId; this.emit(); return true; }
  setSound(p: Partial<Outputs['sound']>) { if (p.sinkId !== undefined) this.badSink = ''; this.sound = { ...this.sound, ...p }; keep('kinelight-sound-out', this.sound); this.applySound(player.media); for (const s of side.list()) this.applySound(s.media); this.applySound(calls.el); this.emit(); }
  /** Put a media element on the chosen output, at the chosen level. */
  applySound(el: HTMLMediaElement | null) {
    if (!el) return;
    this.putVolume(el); el.muted = this.sound.muted;
    const s = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
    const sink = this.sound.sinkId && this.sound.sinkId === this.badSink ? '' : this.sound.sinkId;
    if (s.setSinkId) s.setSinkId(sink).catch(() => { /* that output has gone — stays on the default */ });
    this.applyLevel(el);
  }
  /**
   * A player's own volume is three things multiplied together: the Sound output's Level, the part of the sound's own
   * level that turns it DOWN (see applyLevel), and how far a sound fade has taken it (soundFade). Each can change
   * without disturbing the others — a fade back up to 100% is the level the sound is set to, never past it.
   */
  private putVolume(el: HTMLMediaElement) {
    // (And a fourth while a soundboard call plays: everything but the call itself is turned down — calls.ts.)
    const v = this.sound.volume * (this.cuts.get(el) ?? 1) * faded.of(el) * (el === calls.el ? 1 : calls.duck);
    el.volume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  }
  /** A soundboard call started or ended: every other player's volume follows the duck. */
  duckChanged() { if (player.media) this.putVolume(player.media); for (const s of side.list()) if (s.media) this.putVolume(s.media); }
  /** Players that aren't the show's own (a soundboard call's), and the file each one plays. */
  private extras = new WeakMap<HTMLMediaElement, string>();
  /** Put a soundboard call's player on the chosen sound output, at its file's level and the board's. */
  applyCall(el: HTMLMediaElement, mediaId: string) { this.extras.set(el, mediaId); this.applySound(el); }
  /** The part of each sound's level that its player's own volume does (turning it down, on the plain sound path). */
  private cuts = new WeakMap<HTMLMediaElement, number>();
  // Each sound's own level in the show: its slider (Shows and Media) and, where it is switched on, levelling
  // (Media › Normalise). At 0 with levelling off, the sound plays straight to the output, exactly as it always has.
  // Turned DOWN, its player's own volume does it, still on the plain sound path. Turned UP, it goes through a gain
  // stage — and past what its file can do cleanly, through the limiter as well (limiter.ts). A sound that has been
  // through the stage stays on it (at a gain of 1 if it is put back to 0) until the next one loads.
  private levelCtx: (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null = null;
  private stages = new WeakMap<HTMLMediaElement, Stage>();
  /** The gain the loaded track is playing at (1 = untouched), for the Sound output panel. */
  levelNow = 1;
  /** A sound's level, Normalise switch or measurement changed: put it on whatever is loaded now. */
  refreshLevel() { if (player.media) this.applyLevel(player.media); for (const s of side.list()) if (s.media) this.applyLevel(s.media); if (calls.el) this.applyLevel(calls.el); }
  /** The player a media element belongs to: the main one, or a sound clip's own (stepSound.ts). */
  private ownerOf(el: HTMLMediaElement) { return el === player.media ? player : side.list().find((s) => s.media === el) ?? null; }
  /** The gain a media element's sound is at right now, and whether it is on the limiter (for tests and fault-finding). */
  levelOf(el: HTMLMediaElement | null) { const st = el ? this.stages.get(el) : undefined; return el ? { cut: this.cuts.get(el) ?? 1, gain: st ? st.gain.gain.value : 1, staged: !!st, limited: !!st?.hot, fade: faded.of(el), volume: el.volume } : null; }
  /** The file a media element plays the sound of: a call's, or the loaded track's song (or its video's own sound). */
  private fileOf(el: HTMLMediaElement) { return this.extras.get(el) ?? soundFileOf(this.ownerOf(el)?.track); }
  private applyLevel(el: HTMLMediaElement) {
    const id = this.fileOf(el);
    const put = (lv: TrackLevel | undefined) => {
      // A call also has the soundboard's own volume on top of its file's level.
      const db = levelDb(lv) + (this.extras.has(el) ? calls.boardDb : 0), clean = cleanDb(lv);
      this.putLevel(el, db === 0 ? 1 : Math.max(0.05, Math.pow(10, db / 20)), db > 0 && (clean == null || db > clean + 0.01));
    };
    const lv = id ? trackLevel(id) : undefined;
    put(lv);
    // Levelling switched on for a track nobody has measured yet: it is measured now (in the background), and its
    // level put on when that is done. Until then it plays at its slider's level alone.
    if (id && lv?.on && !(lv.peak > 0)) void ensureLevel(id).then(() => {
      const now = trackLevel(id);
      // Still this track, and still switched on?
      if (this.fileOf(el) !== id || !now?.on) return;
      put(now);
    });
  }
  /** Put a media element's sound at gain `g` (1 = as it is); `hot`: louder than its file can go cleanly. */
  private putLevel(el: HTMLMediaElement, g: number, hot: boolean) {
    if (el === player.media) this.levelNow = g;
    const st = this.stages.get(el);
    // Turning a sound DOWN (or leaving it alone) needs nothing special: the player's own volume does it.
    if (g <= 1 && !st) { if (this.wantBoost?.el === el) this.wantBoost = null; this.cuts.set(el, g); this.putVolume(el); return; }
    this.cuts.delete(el); this.putVolume(el);
    if (st) { st.gain.gain.value = g; this.route(st, hot); this.wakeLevel(); return; }
    // Turning a sound UP needs a gain stage. It is only put in the sound path once it is awake — a sound joined to a
    // sleeping one would not play at all. Until then it plays as it is.
    this.wantBoost = { el, g, hot };
    this.wakeLevel();
  }
  /** Send a stage's sound to the output — straight there, or through the limiter. */
  private route(st: Stage, hot: boolean) {
    if (st.hot === hot && st.joined) return;
    try {
      st.gain.disconnect();
      if (hot) { st.limit ||= makeLimiter(st.gain.context); st.gain.connect(st.limit.input); if (!st.limitJoined) { st.limit.output.connect(st.gain.context.destination); st.limitJoined = true; } }
      else st.gain.connect(st.gain.context.destination);
      st.hot = hot; st.joined = true;
    } catch { /* left as it was */ }
  }
  private wantBoost: { el: HTMLMediaElement; g: number; hot: boolean } | null = null;
  /** Wake the gain stage (browsers only allow this from a click or key press), and join any track waiting for it. */
  wakeLevel() {
    if (typeof window === 'undefined') return;
    if (!this.levelCtx && !this.wantBoost) return;
    try {
      const ctx: AudioContext & { setSinkId?: (id: string) => Promise<void> } = (this.levelCtx ||= new AudioContext());
      const join = () => {
        const want = this.wantBoost;
        if (!want || ctx.state !== 'running') return;
        this.wantBoost = null;
        if (!(this.extras.has(want.el) || this.ownerOf(want.el)) || this.stages.has(want.el)) return;
        try {
          const nd = ctx.createGain(); nd.gain.value = want.g;
          const st: Stage = { gain: nd, limit: null, hot: false, joined: false, limitJoined: false };
          ctx.createMediaElementSource(want.el).connect(nd);
          this.route(st, want.hot);
          this.stages.set(want.el, st);
          if (ctx.setSinkId && this.sound.sinkId) ctx.setSinkId(this.sound.sinkId).catch(() => { /* default output */ });
        } catch { /* stays on the plain path */ }
      };
      if (ctx.state === 'running') join(); else void ctx.resume().then(join).catch(() => { /* next click */ });
    } catch { /* no gain stage here: tracks play as they are */ }
  }
  /** A sound fade has moved this player's sound (soundFade.ts). */
  fadeChanged(el: HTMLMediaElement) { this.putVolume(el); }
  /** The sound outputs this computer has. Names need permission once (asked for here). */
  async soundOutputs(askForNames = false): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    let list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
    if (askForNames && list.some((d) => !d.label)) {
      try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach((t) => t.stop()); list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput'); } catch { /* declined */ }
    }
    return list;
  }
  /** A short tone on the chosen output, at the chosen level. */
  async testSound() {
    const ctx = new AudioContext() as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    try { if (ctx.setSinkId && this.sound.sinkId) await ctx.setSinkId(this.sound.sinkId); } catch { /* default output */ }
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 660; g.gain.value = this.sound.muted ? 0 : 0.25 * this.sound.volume;
    g.gain.setTargetAtTime(0, ctx.currentTime + 0.5, 0.08);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.9);
    setTimeout(() => void ctx.close(), 1200);
  }
}
export const outputs = new Outputs();
/** The level a preview of the wall should show at (follows the Screen output panel, the wall's Black and its level). */
export function wallLevel(wall: VideoWall | null | undefined) { return Outputs.levelOf(outputs.screen, wall); }
// Every track the player loads plays on the chosen output, at the chosen level.
player.onMedia = (el) => outputs.applySound(el);
// A track that won't move with a sound output chosen: that output isn't working — fall back to the Mac's default.
player.beforeRetry = () => outputs.sinkFailed();
// A picture fade starting, being held, carrying on or ending.
wallFade.subscribe(() => outputs.fadeMoved());
// A running-order video starts once the output has its picture ready.
videoStart.ready = (maxMs) => outputs.whenShown(maxMs);
// Sound clips playing alongside, in players of their own, go to the same output at the same level.
side.onMedia = (el) => outputs.applySound(el);
side.beforeRetry = () => outputs.sinkFailed();
// Soundboard calls: each one's own player goes to the same output, and everything else is turned down while it plays.
calls.onMedia = (el, mediaId) => outputs.applyCall(el, mediaId);
calls.onDuck = () => outputs.duckChanged();
// A sound fade moving: that player's volume follows (times its own level and the output's).
faded.onChange = (el) => outputs.fadeChanged(el);
// The gain stage for turned-up tracks can only be woken by a click or a key press: every one of them tries.
if (typeof window !== 'undefined') { const wake = () => outputs.wakeLevel(); window.addEventListener('pointerdown', wake, true); window.addEventListener('keydown', wake, true); }
