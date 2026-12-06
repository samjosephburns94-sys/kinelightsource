'use client';
/**
 * App audio: another app's sound (Spotify, Apple Music, a browser…) taken from its own output and played out of a
 * chosen output and channel pair, at a level Kinelight sets (a fader, MIDI). The bridge runs the Mac helper; this keeps
 * the page in step with it. Routes are kept by the bridge, per Mac (they're about this Mac's outputs).
 */
export type AppRoute = {
  id: number; bundle: string; name: string; output: string; outputName: string;
  /** First output channel, from 0 (0 = 1–2, 2 = 3–4…). */
  channel: number;
  /** 0..1: the fader. */
  level: number;
  /** dB added on top (0..18), for apps that come out quiet. */
  boost: number;
  on: boolean;
  status?: 'playing' | 'waiting' | 'silent' | 'no-output' | 'error' | 'off' | 'starting' | 'stopped';
  error?: string;
  meter?: number;
};
export type AppSource = { bundle: string; name: string; playing: boolean };
export type AppOutput = { uid: string; name: string; channels: number };

/** What the bridge keeps of a route (not what it reports back). */
const keep = (r: AppRoute) => ({ id: r.id, bundle: r.bundle, name: r.name, output: r.output, outputName: r.outputName, channel: r.channel, level: r.level, boost: r.boost, on: r.on });
const bridge = () => `http://${typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1'}:8787`;

class AppAudio {
  routes: AppRoute[] = [];
  apps: AppSource[] = [];
  outputs: AppOutput[] = [];
  supported = true;
  reason = '';
  building = false;
  /** False until the bridge has answered once (an older bridge never does). */
  known = false;
  version = 0;
  private subs = new Set<() => void>();
  private timer: number | null = null;
  private watchers = 0;
  private sendTimer = new Map<number, number>();

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  private emit() { this.version++; this.subs.forEach((f) => f()); }

  private take(s: Partial<{ supported: boolean; reason: string; building: boolean; apps: AppSource[]; outputs: AppOutput[]; routes: AppRoute[] }>) {
    this.known = true;
    this.supported = s.supported !== false; this.reason = s.reason || ''; this.building = !!s.building;
    if (Array.isArray(s.apps) && s.apps.length) this.apps = s.apps;
    if (Array.isArray(s.outputs) && s.outputs.length) this.outputs = s.outputs;
    // A fader being moved keeps its own value until the bridge has it.
    if (Array.isArray(s.routes)) this.routes = s.routes.map((r) => (this.sendTimer.has(r.id) ? { ...r, level: this.routes.find((x) => x.id === r.id)?.level ?? r.level } : r));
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
    if (this.watchers === 1) { void this.refresh(true); this.timer = window.setInterval(() => void this.refresh(), 250); }
    return () => { this.watchers--; if (!this.watchers && this.timer != null) { window.clearInterval(this.timer); this.timer = null; } };
  }

  /** Load once at start, so MIDI faders know the routes. */
  start() { if (!this.known) void this.refresh(); }

  async setRoutes(routes: AppRoute[]) {
    this.routes = routes; this.emit();
    try { const r = await fetch(`${bridge()}/appaudio/routes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ routes: routes.map(keep) }) }); if (r.ok) this.take(await r.json()); }
    catch { /* the bridge isn't running */ }
  }

  /** A fader: shown at once, sent at most every 40 ms (the last value always arrives). */
  setLevel(id: number, level: number) {
    const r = this.routes.find((x) => x.id === id); if (!r) return;
    r.level = Math.max(0, Math.min(1, level)); this.emit();
    if (this.sendTimer.has(id)) return;
    const flush = () => { const x = this.routes.find((y) => y.id === id); void fetch(`${bridge()}/appaudio/level`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, level: x?.level ?? level }) }).catch(() => {}); };
    flush();
    this.sendTimer.set(id, window.setTimeout(() => { this.sendTimer.delete(id); flush(); }, 40));
  }

  setOn(id: number, on: boolean) {
    const r = this.routes.find((x) => x.id === id); if (!r) return;
    r.on = on; this.emit();
    void fetch(`${bridge()}/appaudio/level`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, on }) }).catch(() => {});
  }
}

export const appAudio = new AppAudio();
