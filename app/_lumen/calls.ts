'use client';
/**
 * The soundboard's calls (Shows): recorded announcements — "this is your ten-minute call" — fired with one click at
 * any moment of the show.
 *
 * A call never waits for the show and never stops it. Everything else that is playing — the piece, a video's sound,
 * sound clips, and Spotify — is turned down ("ducked") for as long as the call lasts, then brought back to where it
 * was. A call has a little player of its own, so the show's players are never touched; only their volume is.
 * One call plays at a time: firing another takes over from it, and the rest stays down until the last one is done.
 */
import { mediaUrl } from './media';
import { rampLevel } from './pictureFade';
import { faded } from './soundFade';
import type { Call } from './types';

/** How long the rest takes to come down before a call (the call starts when it is down), and to come back after it. */
export const DUCK_DOWN_SECS = 0.35, DUCK_UP_SECS = 0.9;
/** How much of its level the rest keeps while a call plays, if the show doesn't say (per cent). */
export const DUCK_DEFAULT = 25;
/** A call that is stopped by hand fades out over this long, so it doesn't click. */
const STOP_SECS = 0.2;

const bridge = () => `http://${typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1'}:8787`;
const spotify = (body: Record<string, unknown>) => fetch(`${bridge()}/spotify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

class Calls {
  /** The call that is playing (or just about to): which one, and how long its file is. */
  now: { id: number; len: number } | null = null;
  /** The playing call's own player. */
  el: HTMLAudioElement | null = null;
  /** How much of its level every other sound has right now: 1 = all of it (no call playing). outputs.ts multiplies by this. */
  duck = 1;
  /** The soundboard's own volume, in dB on top of each call's own level (from the show). */
  boardDb = 0;
  /** Goes up whenever what is playing changes (for the buttons). */
  version = 0;
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit() { this.version++; for (const f of [...this.listeners]) f(); }

  /** Each call's player as it is made (outputs.ts puts it on the chosen sound output, at the call's level). */
  onMedia: ((el: HTMLAudioElement, mediaId: string) => void) | null = null;
  /** The duck moved (outputs.ts puts it on every other player's volume). */
  onDuck: (() => void) | null = null;

  /** Goes up with every call fired or stopped: anything still in the air for an older one stops there. */
  private seq = 0;
  private ramp: (() => void) | null = null;
  private wait: ReturnType<typeof setTimeout> | null = null;
  /** Spotify's volume before it was turned down for a call (and which Spotify), to put it back afterwards. */
  private sp: { back: number; app: string } | null = null;

  /** How far through the playing call is (0..1). */
  get progress() { const el = this.el; return el && this.now && this.now.len > 0 ? Math.max(0, Math.min(1, el.currentTime / this.now.len)) : 0; }

  /**
   * Fire a call. `keep`: how much of its level everything else keeps while it plays (0..1).
   * Resolves once it is playing; throws if its file has gone or it won't play.
   */
  async play(call: Call, o: { keep: number; boardDb?: number; spotifyApp?: string }): Promise<void> {
    const seq = ++this.seq;
    if (this.wait) clearTimeout(this.wait);
    { const old = this.el; this.drop(old, old && !old.paused ? STOP_SECS : 0); }   // a call that is playing gives way (a quick fade, so it doesn't click)
    if (o.boardDb != null) this.boardDb = o.boardDb;
    this.now = { id: call.id, len: call.media.duration || 0 }; this.emit();
    const keep = Math.max(0, Math.min(1, o.keep));
    this.duckTo(keep, DUCK_DOWN_SECS);
    void this.spotifyDown(keep, o.spotifyApp || 'Spotify', seq);
    const t0 = performance.now();
    const url = await mediaUrl(call.media.mediaId);
    if (this.seq !== seq) return;
    if (!url) { this.end(seq); throw new Error('The file for this call has gone'); }
    const el = document.createElement('audio'); el.preload = 'auto'; el.src = url;
    this.el = el; this.onMedia?.(el, call.media.mediaId);
    el.onended = () => this.end(seq);
    el.onerror = () => this.end(seq);
    el.onloadedmetadata = () => { if (this.now && this.el === el && Number.isFinite(el.duration) && el.duration > 0) { this.now = { ...this.now, len: el.duration }; this.emit(); } };
    // The call starts once the rest has come down (the moment that takes is the fade itself).
    const left = DUCK_DOWN_SECS * 1000 - (performance.now() - t0);
    if (left > 0) await new Promise<void>((r) => { this.wait = setTimeout(r, left); });
    if (this.seq !== seq) return;
    try { await el.play(); } catch (e) { if (this.seq !== seq) return; this.end(seq); throw e; }   // (stopped while it was starting: not a fault)
    if (this.seq !== seq) { this.drop(el, 0); return; }
    this.emit();
  }

  /** Stop the call that is playing (it fades out quickly) and bring everything else back. */
  stop() { if (this.now) this.end(this.seq); }

  /** The call is over — it played to its end, was stopped, or couldn't play: everything else comes back. */
  private end(seq: number) {
    if (this.seq !== seq) return;
    this.seq++; if (this.wait) clearTimeout(this.wait);
    const el = this.el; this.el = null; this.now = null;
    this.drop(el, el && !el.ended && !el.paused ? STOP_SECS : 0);
    this.duckTo(1, DUCK_UP_SECS);
    this.spotifyBack();
    this.emit();
  }
  /** Let go of a call's player — after a quick fade if it is still sounding. */
  private drop(el: HTMLAudioElement | null, secs: number) {
    if (!el) return;
    if (this.el === el) this.el = null;
    el.onended = null; el.onerror = null; el.onloadedmetadata = null;
    const off = () => { try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* already gone */ } };
    if (secs > 0) rampLevel({ from: faded.of(el), to: 0, secs, set: (v) => faded.set(el, v), done: off }); else off();
  }
  private duckTo(to: number, secs: number) {
    this.ramp?.();
    this.ramp = rampLevel({ from: this.duck, to, secs, set: (v) => { this.duck = v; this.onDuck?.(); } });
  }

  // Spotify is turned down through its own volume (it is another app): to the same share of where it was, and back to
  // exactly where it was. Only if it is playing. With no bridge or no Spotify, nothing happens.
  private async spotifyDown(keep: number, app: string, seq: number) {
    try {
      if (!this.sp) {
        const st = await (await fetch(`${bridge()}/spotify/state?app=${encodeURIComponent(app)}`)).json() as { running?: boolean; state?: string; volume?: number };
        if (this.seq !== seq || this.sp || !st.running || st.state !== 'playing' || !(Number(st.volume) > 0)) return;
        this.sp = { back: Number(st.volume), app };
      }
      await spotify({ action: 'fade', volume: Math.round(this.sp.back * keep), seconds: DUCK_DOWN_SECS, app: this.sp.app });
    } catch { /* no bridge, or no Spotify: nothing to turn down */ }
  }
  private spotifyBack() {
    const sp = this.sp; if (!sp) return;
    this.sp = null;
    void spotify({ action: 'fade', volume: sp.back, seconds: DUCK_UP_SECS, app: sp.app }).catch(() => { /* nothing to put back */ });
  }
}

export const calls = new Calls();
