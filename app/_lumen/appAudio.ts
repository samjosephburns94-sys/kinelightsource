'use client';
/**
 * The sound mixer: feeds (FOH, the foyer…) — each an output and channel pair with its own master and mute — and the
 * sources in each at their own level: Kinelight's show sound and apps (Spotify, Apple Music, a browser…). The bridge
 * runs the Mac helper and keeps the mixer (per Mac: it names this Mac's outputs); this keeps the page in step.
 *
 * The main feed is where Kinelight's own sound plays (Settings › Sound output): its master IS the Sound output level
 * and mute, so nothing about how the show plays changes. Other feeds get a copy of Kinelight's sound.
 */
import { outputs } from './outputs';

/** Kinelight's own sound is always source 0. */
export const KINELIGHT = 0;
export type MixFeed = { id: number; name: string; output: string; outputName: string; channel: number; level: number; mute: boolean; main: boolean };
export type MixSource = { id: number; bundle: string; name: string; boost: number };
export type Mixer = { feeds: MixFeed[]; sources: MixSource[]; sends: Record<string, number> };
export type AppSource = { bundle: string; name: string; playing: boolean };
export type AppOutput = { uid: string; name: string; channels: number };
export type FeedStatus = { status: 'playing' | 'waiting' | 'no-output' | 'error' | 'off' | 'starting' | 'stopped'; error?: string; sources?: Record<string, 'tapped' | 'waiting' | 'silent' | 'no-self'> };

const bridge = () => `http://${typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1'}:8787`;
const post = (path: string, body: unknown) => fetch(`${bridge()}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const sendKey = (feed: number, source: number) => `${feed}:${source}`;

class SoundMixer {
  mixer: Mixer = { feeds: [], sources: [], sends: {} };
  apps: AppSource[] = [];
  outputs: AppOutput[] = [];
  status: Record<string, FeedStatus> = {};
  levels: Record<string, { out: number; src: Record<string, number> }> = {};
  supported = true;
  reason = '';
  building = false;
  /** False until the bridge has answered once (an older bridge never does). */
  known = false;
  version = 0;
  private subs = new Set<() => void>();
  private timer: number | null = null;
  private watchers = 0;
  /** Faders being moved: their value stays as set here until the bridge has it. */
  private moving = new Map<string, number>();

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  private emit() { this.version++; this.subs.forEach((f) => f()); }

  private take(s: Partial<Mixer & { supported: boolean; reason: string; building: boolean; apps: AppSource[]; outputs: AppOutput[]; status: Record<string, FeedStatus>; levels: SoundMixer['levels'] }>) {
    this.known = true;
    this.supported = s.supported !== false; this.reason = s.reason || ''; this.building = !!s.building;
    if (Array.isArray(s.apps) && s.apps.length) this.apps = s.apps;
    if (Array.isArray(s.outputs) && s.outputs.length) this.outputs = s.outputs;
    if (s.status) this.status = s.status;
    this.levels = s.levels || {};
    if (Array.isArray(s.feeds)) {
      const m: Mixer = { feeds: s.feeds, sources: s.sources || [], sends: { ...(s.sends || {}) } };
      for (const [k, v] of this.moving) { if (k.startsWith('m')) { const f = m.feeds.find((x) => x.id === Number(k.slice(1))); if (f) f.level = v; } else m.sends[k] = v; }
      this.mixer = m;
    }
    this.emit();
  }

  /** What's there now. `list`: also ask the Mac which apps and outputs there are. */
  async refresh(list = false) {
    try { const r = await fetch(`${bridge()}/appaudio${list ? '?list=1' : ''}`); if (r.ok) this.take(await r.json()); }
    catch { /* the bridge isn't running */ }
  }

  /** Keep the meters and statuses moving while something on screen shows them. */
  watch() {
    this.watchers++;
    if (this.watchers === 1) { void this.refresh(true); this.timer = window.setInterval(() => void this.refresh(), 150); }
    return () => { this.watchers--; if (!this.watchers && this.timer != null) { window.clearInterval(this.timer); this.timer = null; } };
  }

  /** Load once at start (so MIDI faders know the feeds), and tell the bridge the Sound output level. */
  start() {
    if (this.started) return;
    this.started = true;
    void this.refresh();
    // The Sound output's level and mute are the main feed's master: the bridge follows them.
    let was = '';
    const follow = () => { const k = `${outputs.sound.volume}|${outputs.sound.muted}`; if (k === was) return; was = k; void post('/appaudio/main', { volume: outputs.sound.volume, muted: outputs.sound.muted }).catch(() => {}); };
    outputs.subscribe(follow); follow();
  }
  private started = false;

  async set(next: Mixer) {
    this.mixer = next; this.emit();
    try { const r = await post('/appaudio/mixer', next); if (r.ok) this.take(await r.json()); }
    catch { /* the bridge isn't running */ }
  }

  send(feed: number, source: number) { return this.mixer.sends[sendKey(feed, source)] ?? 0; }

  private sendTimers = new Map<string, number>();
  /** A fader: shown at once, sent at most every 40 ms (the last value always arrives). */
  private fader(key: string, body: () => Record<string, unknown>) {
    if (this.sendTimers.has(key)) return;
    const flush = () => void post('/appaudio/fader', body()).catch(() => {});
    flush();
    this.sendTimers.set(key, window.setTimeout(() => { this.sendTimers.delete(key); flush(); window.setTimeout(() => this.moving.delete(key), 400); }, 40));
  }
  /** A source's level in a feed (0..1). In the main feed, Kinelight's own level is the Sound output level. */
  setSend(feed: number, source: number, level: number) {
    const v = Math.max(0, Math.min(1, level));
    const f = this.mixer.feeds.find((x) => x.id === feed);
    if (f?.main && source === KINELIGHT) { this.setMaster(feed, v); return; }
    const k = sendKey(feed, source);
    this.mixer.sends[k] = v; this.moving.set(k, v); this.emit();
    this.fader(k, () => ({ feed, source, level: this.mixer.sends[k] }));
  }
  /** A feed's master (0..1). The main feed's master is the Sound output level. */
  setMaster(feed: number, level: number) {
    const v = Math.max(0, Math.min(1, level));
    const f = this.mixer.feeds.find((x) => x.id === feed); if (!f) return;
    if (f.main) { outputs.setSound({ volume: v }); this.emit(); return; }
    const k = `m${feed}`;
    f.level = v; this.moving.set(k, v); this.emit();
    this.fader(k, () => ({ feed, level: this.mixer.feeds.find((x) => x.id === feed)?.level ?? v }));
  }
  masterOf(feed: MixFeed) { return feed.main ? outputs.sound.volume : feed.level; }
  mutedOf(feed: MixFeed) { return feed.main ? outputs.sound.muted : feed.mute; }
  setMute(feed: number, mute: boolean) {
    const f = this.mixer.feeds.find((x) => x.id === feed); if (!f) return;
    if (f.main) { outputs.setSound({ muted: mute }); this.emit(); return; }
    f.mute = mute; this.emit();
    void post('/appaudio/fader', { feed, mute }).catch(() => {});
  }
}

export const appAudio = new SoundMixer();
/** Faders a MIDI control can have: a source in a feed is `feed × 1000 + source`. */
export const sendId = (feed: number, source: number) => feed * 1000 + source;
export const fromSendId = (id: number) => ({ feed: Math.floor(id / 1000), source: id % 1000 });
