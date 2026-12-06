import type { ShowState } from './types';

// House lights: plain dimmer (or colour) channels in any universe, gathered into zones (Stalls, Circle, Aisles…)
// that are faded as one, with a House master over them all, presets that set every zone at once, and House Full.
// They have their own patch — they aren't fixtures — and by default ignore the Grand Master and Blackout.

export type HouseType = 'dimmer' | 'dimmer16' | 'rgb' | 'rgbw' | 'cct';
export type HouseCurve = 'linear' | 'square' | 'smooth';
export type HouseChannel = {
  id: number; name: string; universe: number; address: number; type: HouseType; curve: HouseCurve;
  /** 0..1 — the output at 0% (keeps a lamp just glowing) and at 100% (tops out a channel that's too bright). */
  min: number; max: number;
  zones: number[];
};
export type HouseBlackout = 'ignore' | 'follow' | 'safety';
export type HouseZone = {
  id: number; name: string; color: string;
  /** Where the zone is going (0..1). The engine fades the real level there. */
  level: number;
  /** Default fade times, seconds. */
  fadeUp: number; fadeDown: number;
  /** Ignore the Grand Master and Blackout (default), follow them, or never go below `safetyMin` (aisle lights). */
  blackout: HouseBlackout; safetyMin: number;
  locked?: boolean;
  /** Colour for RGB / RGBW channels, and warm (0) to cool (1) for CCT channels. */
  rgb?: [number, number, number]; cct?: number;
};
export type HousePreset = { id: number; name: string; color: string; fade: number; levels: Record<number, number> };
export type HouseState = { channels: HouseChannel[]; zones: HouseZone[]; presets: HousePreset[]; master: number };

export const houseTypes: Record<HouseType, { label: string; size: number }> = {
  dimmer: { label: 'Dimmer', size: 1 }, dimmer16: { label: 'Dimmer 16-bit', size: 2 }, rgb: { label: 'RGB', size: 3 }, rgbw: { label: 'RGBW', size: 4 }, cct: { label: 'Warm / cool', size: 2 },
};
export const houseCurves: Record<HouseCurve, string> = { linear: 'Linear (LED)', square: 'Square law (tungsten feel)', smooth: 'LED smooth' };
export const houseBlackoutLabels: Record<HouseBlackout, string> = { ignore: 'Ignores blackout', follow: 'Follows blackout & master', safety: 'Safety — never below its minimum' };
export const zoneColors = ['#fbbf24', '#f97316', '#a3e635', '#38bdf8', '#f472b6', '#a78bfa', '#34d399', '#fb7185'];

export function emptyHouse(): HouseState { return { channels: [], zones: [], presets: [], master: 1 }; }
export const houseOf = (s: ShowState): HouseState => s.house || emptyHouse();
export const houseSize = (c: HouseChannel) => houseTypes[c.type].size;

export function newZone(h: HouseState, name?: string): HouseZone {
  const id = Math.max(0, ...h.zones.map((z) => z.id)) + 1;
  return { id, name: name || `Zone ${h.zones.length + 1}`, color: zoneColors[(id - 1) % zoneColors.length], level: 0, fadeUp: 3, fadeDown: 5, blackout: 'ignore', safetyMin: 0.15 };
}

/** Starter presets, set from whatever zones there are. */
export function starterPresets(h: HouseState): HousePreset[] {
  const all = (v: number) => Object.fromEntries(h.zones.map((z) => [z.id, v]));
  return [
    { id: 1, name: 'Preshow', color: '#fbbf24', fade: 5, levels: all(0.8) },
    { id: 2, name: 'Show', color: '#334155', fade: 8, levels: all(0) },
    { id: 3, name: 'Interval', color: '#f97316', fade: 5, levels: all(0.7) },
    { id: 4, name: 'Out / cleaning', color: '#f8fafc', fade: 1, levels: all(1) },
  ];
}

/** Every address used by a fixture or a house channel, per universe, to spot clashes. */
export function houseClashes(show: ShowState): Set<number> {
  const bad = new Set<number>();
  const h = houseOf(show);
  for (const c of h.channels) {
    const a = c.address, b = c.address + houseSize(c) - 1;
    if (a < 1 || b > 512) { bad.add(c.id); continue; }
    if (show.fixtures.some((f) => f.universe === c.universe && a <= f.address + f.channels - 1 && b >= f.address)) bad.add(c.id);
    if (h.channels.some((o) => o.id !== c.id && o.universe === c.universe && a <= o.address + houseSize(o) - 1 && b >= o.address)) bad.add(c.id);
  }
  return bad;
}

/** The first free run of `size` addresses in a universe (missing fixtures and house channels), or null. */
export function freeAddress(show: ShowState, universe: number, size: number): number | null {
  const used = new Uint8Array(513);
  for (const f of show.fixtures) if (f.universe === universe) for (let i = 0; i < f.channels; i++) used[Math.min(512, f.address + i)] = 1;
  for (const c of houseOf(show).channels) if (c.universe === universe) for (let i = 0; i < houseSize(c); i++) used[Math.min(512, c.address + i)] = 1;
  for (let a = 1; a + size - 1 <= 512; a++) { let ok = true; for (let i = 0; i < size; i++) if (used[a + i]) { ok = false; a += i; break; } if (ok) return a; }
  return null;
}

/** Parse "2.1-24", "2.101, 2.103" or "1-12" (universe numbers from 1) into universe / address pairs. */
export function parseHouseRange(text: string, defaultUniverse: number): { universe: number; address: number }[] | null {
  const out: { universe: number; address: number }[] = [];
  for (const part of text.split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(?:(\d+)[./:])?(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    const u = m[1] ? Number(m[1]) - 1 : defaultUniverse, a = Number(m[2]), b = m[3] ? Number(m[3]) : a;
    if (a < 1 || b > 512 || b < a) return null;
    for (let x = a; x <= b; x++) out.push({ universe: u, address: x });
  }
  return out.length ? out : null;
}

const curve = (c: HouseCurve, x: number) => (c === 'square' ? x * x : c === 'smooth' ? Math.pow(x, 1.5) : x);

/**
 * House output. Zone levels fade in the engine (so a fade carries on whatever page you're on), then each channel
 * takes the highest of its zones × the House master, set between its min and max, through its curve.
 */
export class HouseEngine {
  /** Where each zone really is right now (0..1), and how fast it's moving there (per second; Infinity = snap). */
  readonly cur = new Map<number, number>();
  readonly rate = new Map<number, number>();
  /** House Full: every house channel at full, ignoring masters, locks and blackout. Never saved. */
  full = false;
  /** Zones held at full by their flash button. */
  readonly flash = new Set<number>();
  /** The preset last gone to, for the progress bar on its button. */
  lastPreset: { id: number; at: number; fade: number } | null = null;
  /** Held by the show's Pause: zones stay where they are until it carries on. */
  frozen = false;
  readonly out = new Map<number, number[]>();
  private listeners = new Set<() => void>();
  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  emit() { this.listeners.forEach((f) => f()); }

  /** Fade a zone to `target` over `seconds` (0 = snap; null = the zone's own up / down time). Call with the zone as saved. */
  go(z: HouseZone, target: number, seconds: number | null) {
    const from = this.cur.get(z.id) ?? z.level;
    const t = seconds ?? (target > from ? z.fadeUp : z.fadeDown);
    this.cur.set(z.id, from);
    this.rate.set(z.id, t > 0 ? Math.max(1e-4, Math.abs(target - from) / t) : Infinity);
  }
  setFull(on: boolean) { this.full = on; this.emit(); }
  level(id: number) { return this.cur.get(id) ?? 0; }
  /** How far the last preset's fade has got (0..1), or 0 if it's another preset. */
  progress(id: number) { const p = this.lastPreset; if (!p || p.id !== id) return 0; return p.fade > 0 ? Math.min(1, (performance.now() - p.at) / p.fade) : 1; }
  /** True while any zone is still on its way. */
  moving(h: HouseState) { return h.zones.some((z) => Math.abs((this.cur.get(z.id) ?? z.level) - z.level) > 1e-4); }

  compute(h: HouseState | undefined, dt: number, gm: number, blackoutLevel: number) {
    if (this.frozen) dt = 0;
    this.out.clear();
    if (!h || !h.channels.length) return;
    const zl = new Map<number, number>();
    for (const z of h.zones) {
      let c = this.cur.get(z.id);
      if (c == null) c = z.level; // first frame: start where the show was saved
      const r = this.rate.get(z.id) ?? (z.level > c ? 1 / Math.max(0.01, z.fadeUp) : 1 / Math.max(0.01, z.fadeDown));
      c = z.level > c ? Math.min(z.level, c + r * dt) : Math.max(z.level, c - r * dt);
      this.cur.set(z.id, c);
      let v = c * h.master;
      if (z.blackout === 'follow') v *= gm * blackoutLevel * blackoutLevel * (3 - 2 * blackoutLevel);
      if (z.blackout === 'safety') v = Math.max(v, z.safetyMin);
      if (this.flash.has(z.id)) v = 1;
      zl.set(z.id, v);
    }
    for (const ch of h.channels) {
      let lvl = 0;
      for (const id of ch.zones) lvl = Math.max(lvl, zl.get(id) ?? 0);
      if (this.full) lvl = 1;
      const x = this.full ? 1 : ch.min + (ch.max - ch.min) * curve(ch.curve, Math.max(0, Math.min(1, lvl)));
      const zone = h.zones.find((z) => ch.zones.includes(z.id));
      const v = Math.max(0, Math.min(1, x));
      let vals: number[];
      if (ch.type === 'dimmer16') { const n = Math.round(v * 65535); vals = [n >> 8, n & 255]; }
      else if (ch.type === 'rgb' || ch.type === 'rgbw') {
        const [r, g, b] = this.full ? [255, 255, 255] : zone?.rgb || [255, 255, 255];
        if (ch.type === 'rgb') vals = [r, g, b].map((k) => Math.round(k * v));
        else { const w = Math.min(r, g, b); vals = [r - w, g - w, b - w, w].map((k) => Math.round(k * v)); if (this.full) vals = [255, 255, 255, 255]; }
      } else if (ch.type === 'cct') { const k = this.full ? 0.5 : zone?.cct ?? 0.5; vals = [Math.round(v * 255 * Math.min(1, 2 * (1 - k))), Math.round(v * 255 * Math.min(1, 2 * k))]; }
      else vals = [Math.round(v * 255)];
      this.out.set(ch.id, vals);
    }
  }

  /** Write house channels into the universe frames (after the fixtures). */
  write(h: HouseState | undefined, show: ShowState, frames: Map<number, Uint8Array>) {
    if (!h) return;
    const map = new Map(show.universes.map((u) => [u.id, u]));
    for (const ch of h.channels) {
      const u = map.get(ch.universe); if (!u || !u.enabled) continue;
      const frame = frames.get(u.output); const v = this.out.get(ch.id);
      if (!frame || !v) continue;
      for (let i = 0; i < v.length; i++) { const a = ch.address - 1 + i; if (a >= 0 && a < 512) frame[a] = v[i]; }
    }
  }
}

/**
 * Send zones to new levels with a fade (seconds; null = each zone's own up / down time; 0 = snap).
 * Locked zones are left alone unless `force`. Returns the zones that moved.
 */
export function houseGo(he: HouseEngine, setShow: (fn: (s: ShowState) => ShowState) => void, show: ShowState, levels: Record<number, number>, fade: number | null, force = false): number {
  const h = houseOf(show);
  let n = 0;
  const next = h.zones.map((z) => {
    const t = levels[z.id];
    if (t == null || (z.locked && !force)) return z;
    he.go(z, Math.max(0, Math.min(1, t)), fade); n++;
    return { ...z, level: Math.max(0, Math.min(1, t)) };
  });
  if (n) setShow((s) => ({ ...s, house: { ...houseOf(s), zones: houseOf(s).zones.map((z) => next.find((x) => x.id === z.id) || z) } }));
  return n;
}

/** Go to a house preset (its own fade, unless `fade` is given). Zones the preset doesn't include are left alone. */
export function housePreset(he: HouseEngine, setShow: (fn: (s: ShowState) => ShowState) => void, show: ShowState, presetId: number, fade?: number | null): string | null {
  const p = houseOf(show).presets.find((x) => x.id === presetId);
  if (!p) return null;
  houseGo(he, setShow, show, p.levels, fade ?? p.fade);
  he.lastPreset = { id: p.id, at: performance.now(), fade: (fade ?? p.fade) * 1000 };
  he.emit();
  return p.name;
}

/** `actId` of running-order steps in the post-show (after the last act). */
export const POST_SHOW = -1;
/** The post-show steps, in order: each is a GO of its own after the last cue. */
export function lxPostSteps(prod: import('./types').Production): import('./types').LxChange[] {
  return (prod.lx || []).filter((x) => x.actId === POST_SHOW && x.kind !== 'break');
}

/** The piece an LX change leads into (it fires with that piece's first cue), or null at the very end. */
export function lxNextPiece(prod: import('./types').Production, lx: import('./types').LxChange): number | null {
  const ai = prod.acts.findIndex((a) => a.id === lx.actId); if (ai < 0) return null;
  const act = prod.acts[ai];
  // after: null = the gap before the act, 0 = inside the act before its first piece, a piece id = after that piece.
  const i = lx.after == null || lx.after === 0 ? -1 : act.tracks.findIndex((t) => t.id === lx.after);
  if (lx.after != null && lx.after !== 0 && i < 0) return null;
  if (i + 1 < act.tracks.length) return act.tracks[i + 1].id;
  for (let k = ai + 1; k < prod.acts.length; k++) if (prod.acts[k].tracks.length) return prod.acts[k].tracks[0].id;
  return null;
}

/** Running-order items that are a GO step of their own before this piece: audio, video, and house changes not set to go by themselves. */
export function lxStepsBefore(prod: import('./types').Production, trackId: number): import('./types').LxChange[] {
  // In running order: the steps after the previous piece, then the interval / pre-show before this act.
  // A house change set to go with the piece's first cue only does that when nothing else comes after it; one
  // with other steps after it runs in sequence like any other step, so the chain never jumps over it.
  const auto = new Set(lxAutoHouse(prod, trackId).map((x) => x.id));
  return lxLeadIn(prod, trackId).filter((x) => !auto.has(x.id));
}
/** Every step leading into a piece (after the previous piece, the interval / pre-show), in running order. */
function lxLeadIn(prod: import('./types').Production, trackId: number): import('./types').LxChange[] {
  return (prod.lx || []).filter((x) => x.kind !== 'break' && lxNextPiece(prod, x) === trackId)
    .map((x, i) => ({ x, i, k: lxSlotIndex(prod, x) })).sort((a, b) => a.k - b.k || a.i - b.i).map((o) => o.x);
}
/** The house changes that go with this piece's first cue: those set to, after the last step that is its own GO. */
export function lxAutoHouse(prod: import('./types').Production, trackId: number): import('./types').LxChange[] {
  // Nothing goes by itself any more: every house change is its own line, and only its Follow (or the follow of the
  // line before it) runs it automatically. With Follow off it waits for GO.
  void prod; void trackId;
  return [];
}
/** (Old rule, kept for reference: house changes straight after a piece went with the next piece's first cue.) */
export function lxAutoHouseLegacy(prod: import('./types').Production, trackId: number): import('./types').LxChange[] {
  const lead = lxLeadIn(prod, trackId);
  const lastGo = lead.map((x, i) => (x.kind === 'house' && x.auto && x.after != null ? -1 : i)).reduce((m, i) => Math.max(m, i), -1);
  // Only a house change straight after a piece can go with the next first cue; in Pre-show / an Interval /
  // Post-show everything runs in the order it's listed.
  return lead.filter((x, i) => i > lastGo && x.kind === 'house' && x.auto && x.after != null);
}

/** Where a step sits in the running order, as a number to sort by (gap before act a, then after each of its pieces). */
export function lxSlotIndex(prod: import('./types').Production, lx: import('./types').LxChange) {
  if (lx.actId === POST_SHOW) return 1e9;
  const ai = prod.acts.findIndex((a) => a.id === lx.actId); if (ai < 0) return 1e9 - 1;
  if (lx.after == null) return ai * 10000;
  if (lx.after === 0) return ai * 10000 + 1;
  return ai * 10000 + prod.acts[ai].tracks.findIndex((t) => t.id === lx.after) + 2;
}
