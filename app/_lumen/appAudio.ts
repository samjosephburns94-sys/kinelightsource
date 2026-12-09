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
/** An app (`bundle`), or an input (`kind: 'input'`: a channel, or a pair, of an input device). `mute`: silent in every feed. */
export type MixSource = { id: number; bundle: string; name: string; boost: number; mute?: boolean; kind?: 'input'; input?: string; inputName?: string; channel?: number; stereo?: boolean };
export type Mixer = { feeds: MixFeed[]; sources: MixSource[]; sends: Record<string, number> };
export type AppSource = { bundle: string; name: string; playing: boolean };
export type AppOutput = { uid: string; name: string; channels: number };
export type AppInput = AppOutput;
export type FeedStatus = { status: 'playing' | 'waiting' | 'no-output' | 'error' | 'off' | 'starting' | 'stopped'; error?: string; sources?: Record<string, 'tapped' | 'waiting' | 'silent' | 'no-self' | 'input' | 'no-input' | 'no-mic' | 'rate'> };

const bridge = () => `http://${typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1'}:8787`;
const post = (path: string, body: unknown) => fetch(`${bridge()}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const sendKey = (feed: number, source: number) => `${feed}:${source}`;

class SoundMixer {
  mixer: Mixer = { feeds: [], sources: [], sends: {} };
  apps: AppSource[] = [];
  outputs: AppOutput[] = [];
  inputs: AppInput[] = [];
  /** Microphone access for Kinelight: 'granted', 'ask', 'denied' ('' = not known yet). */
  mic = '';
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

  private take(s: Partial<Mixer & { supported: boolean; reason: string; building: boolean; apps: AppSource[]; outputs: AppOutput[]; inputs: AppInput[]; mic: string; status: Record<string, FeedStatus>; levels: SoundMixer['levels'] }>) {
    this.known = true;
    this.supported = s.supported !== false; this.reason = s.reason || ''; this.building = !!s.building;
    if (Array.isArray(s.apps) && s.apps.length) this.apps = s.apps;
    if (Array.isArray(s.outputs) && s.outputs.length) this.outputs = s.outputs;
    if (Array.isArray(s.inputs) && s.inputs.length) this.inputs = s.inputs;
    if (s.mic) this.mic = s.mic;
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
  /** An input or app: muted in every feed (its faders stay where they are). */
  setSourceMute(source: number, mute: boolean) {
    const src = this.mixer.sources.find((x) => x.id === source); if (!src) return;
    src.mute = mute; this.emit();
    void post('/appaudio/fader', { source, mute }).catch(() => {});
  }
  sourceMuted(source: number) { return !!this.mixer.sources.find((x) => x.id === source)?.mute; }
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

/**
 * A Mixer step in the running order: the faders it goes to and how long it takes. Keys name the feed and what's in it
 * ("Foyer::show", "Foyer::com.spotify.client", "Foyer::master"), so a show works on any Mac whose mixer has the same
 * feed names. Faders not in the step are left alone.
 */
export type MixScene = { levels: Record<string, number>; mutes?: Record<string, boolean>; secs: number };
export const SHOW_KEY = 'show', MASTER_KEY = 'master';
export const sceneKey = (feed: MixFeed, what: string) => `${feed.name}::${what}`;
/** How a step names a source: an app by its bundle id, an input by its name ("in:Vocal mic"). */
export const whatOf = (s: MixSource) => (s.kind === 'input' ? `in:${s.name}` : s.bundle);
const sourceOf = (what: string) => appAudio.mixer.sources.find((y) => whatOf(y) === what);
/** Every fader of the mixer, as a step would name it: [key, feed, what (show / master / app bundle), label]. */
export function sceneFaders(m: Mixer = appAudio.mixer): { key: string; feed: MixFeed; what: string; label: string }[] {
  const out: { key: string; feed: MixFeed; what: string; label: string }[] = [];
  for (const f of m.feeds) {
    if (!f.main) out.push({ key: sceneKey(f, SHOW_KEY), feed: f, what: SHOW_KEY, label: 'Show' });
    for (const s of m.sources) out.push({ key: sceneKey(f, whatOf(s)), feed: f, what: whatOf(s), label: s.name });
    out.push({ key: sceneKey(f, MASTER_KEY), feed: f, what: MASTER_KEY, label: f.main ? `${f.name} level` : 'Master' });
  }
  return out;
}
/** Where a fader is now. */
export function faderNow(x: { feed: MixFeed; what: string }) {
  if (x.what === MASTER_KEY) return appAudio.masterOf(x.feed);
  if (x.what === SHOW_KEY) return appAudio.send(x.feed.id, KINELIGHT);
  const s = sourceOf(x.what);
  return s ? appAudio.send(x.feed.id, s.id) : 0;
}
function setFader(x: { feed: MixFeed; what: string }, v: number) {
  if (x.what === MASTER_KEY) appAudio.setMaster(x.feed.id, v);
  else if (x.what === SHOW_KEY) appAudio.setSend(x.feed.id, KINELIGHT, v);
  else { const s = sourceOf(x.what); if (s) appAudio.setSend(x.feed.id, s.id, v); }
}
/** The whole mixer as it is now, as a step. */
export function captureScene(secs = 3): MixScene {
  const levels: Record<string, number> = {}, mutes: Record<string, boolean> = {};
  for (const x of sceneFaders()) levels[x.key] = Math.round(faderNow(x) * 1000) / 1000;
  for (const f of appAudio.mixer.feeds) mutes[f.name] = appAudio.mutedOf(f);
  return { levels, mutes, secs };
}

let sceneRun = 0;
/**
 * Run a Mixer step: every fader in it fades from where it is to its level over `secs` (a straight line in loudness,
 * so it sounds even). Muting happens at the end of the fade, unmuting at the start. A new step stops the one before.
 * Returns what couldn't be found (feeds or apps this Mac's mixer hasn't got).
 */
export function runScene(scene: MixScene): { missing: string[]; count: number } {
  const run = ++sceneRun;
  const all = sceneFaders(), missing: string[] = [];
  const moves = Object.entries(scene.levels).flatMap(([k, to]) => { const x = all.find((y) => y.key === k); if (!x) { missing.push(k.replace('::', ' · ')); return []; } return [{ x, from: faderNow(x), to: Math.max(0, Math.min(1, to)) }]; });
  const feeds = appAudio.mixer.feeds;
  for (const [name, m] of Object.entries(scene.mutes || {})) { const f = feeds.find((x) => x.name === name); if (f && !m && appAudio.mutedOf(f)) appAudio.setMute(f.id, false); }
  const end = () => { for (const [name, m] of Object.entries(scene.mutes || {})) { const f = feeds.find((x) => x.name === name); if (f && m && !appAudio.mutedOf(f)) appAudio.setMute(f.id, true); } };
  const secs = Math.max(0, scene.secs || 0);
  // Fades are drawn in dB-ish (squared) space, so the middle of a fade isn't half-silent.
  const at = (from: number, to: number, t: number) => { const a = Math.sqrt(from), b = Math.sqrt(to), v = a + (b - a) * t; return v * v; };
  if (secs < 0.05) { for (const m of moves) setFader(m.x, m.to); end(); return { missing, count: moves.length }; }
  const t0 = performance.now();
  const step = () => {
    if (run !== sceneRun) return;
    const t = Math.min(1, (performance.now() - t0) / (secs * 1000));
    for (const m of moves) setFader(m.x, at(m.from, m.to, t));
    if (t < 1) window.setTimeout(step, 40); else end();
  };
  step();
  return { missing, count: moves.length };
}
/** Stop a Mixer step's fade where it is. */
export function stopScene() { sceneRun++; }
