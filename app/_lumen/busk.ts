'use client';
/**
 * Busking: a page of windows you arrange yourself, plus the Busk fader, which crossfades the stage from the cues to
 * what you busk (2 s or 5 s) and back. Effects run as four layers (Pulse, Chase, Colour, Pan / tilt) under a set of
 * master faders. The layout is kept on this computer and sent to the iPad, which draws exactly the same windows.
 * Every busk action lives here, so the Mac page and the iPad do the same thing.
 */
import type { Kinelight } from './context';
import { applyEffect, categoryOf, defaultEffect, defaultMasters, fxCategory, fxLayer, layerTypes, phaseOf, waveValue } from './effects';
import { baseValues, vdimOf } from './engine';
import { applyPalette } from './palettes';
import { aimSelection, editFixtures, getColor, getIntensity, getPanTilt, setColor, setIntensity, setPanTilt } from './prog';
import { aimAt, fixturePosition } from './geometry';
import { caps, emitsLight, fixtureRoles, rgbToHex } from './roles';
import type { BuskLayer, BuskMasters, Effect, EffectType, Fixture, Programmer, Role, SpreadPattern, WaveAttr, WaveShape } from './types';

// ---------------------------------------------------------------- layout: windows on a grid
export type BuskWinType = 'master' | 'effects' | 'ideas' | 'masters' | 'groups' | 'positions' | 'lights' | 'colour' | 'beam' | 'pulse' | 'chase' | 'colourfx' | 'pan' | 'tempo' | 'looks' | 'presets' | 'stage' | 'faders';
/**
 * The Busk page is a grid of COLS × ROWS cells that always fills the screen. A window sits on whole cells: `c`, `r` is
 * its top-left cell and `w`, `h` how many cells it spans. Nothing is zoomed, so text stays the same size everywhere and
 * the iPad draws the very same grid. `scale` zooms only what's inside one window.
 */
export type BuskWin = { id: string; type: BuskWinType; c: number; r: number; w: number; h: number; scale?: number; locked?: boolean };
export type BuskLayouts = { v: 4; current: string; locked: boolean; layouts: Record<string, BuskWin[]> };
export const COLS = 12, ROWS = 8;
export const GRID = { cols: COLS, rows: ROWS };
export const layerWin: Record<BuskLayer, BuskWinType> = { pulse: 'pulse', chase: 'chase', colour: 'colourfx', pan: 'pan' };
export const winLayer: Partial<Record<BuskWinType, BuskLayer>> = { pulse: 'pulse', chase: 'chase', colourfx: 'colour', pan: 'pan' };
export const winTitles: Record<BuskWinType, string> = { master: 'Busk fader', effects: 'Effects', ideas: 'Looks', masters: 'Masters', groups: 'Groups', positions: 'Positions', lights: 'Lights', colour: 'Colour', beam: 'Beam', pulse: 'Pulse', chase: 'Chase', colourfx: 'Colour FX', pan: 'Pan / tilt FX', tempo: 'Tempo', looks: 'Saved looks', presets: 'Busk presets', stage: 'Stage', faders: 'Faders' };
/** One line on what each window is for, in the Add window panel. */
export const winInfo: Record<BuskWinType, string> = {
  effects: 'Running effects, and Add effect', ideas: 'Generate looks from a few words', groups: 'Select groups, with a level each', lights: 'Select single lights',
  stage: 'The stage from above: select and aim', colour: 'Colour the selected lights', positions: 'Point movers at set spots', beam: 'Dimmer, zoom, focus, iris faders',
  tempo: 'BPM, tap and follow the music', looks: 'Your show’s looks, one tap each', presets: 'Save and recall busk set-ups', masters: 'Size, speed and level of all effects',
  faders: 'Master faders for the groups you pick',
  master: 'A big fader for the busk crossfade', pulse: '', chase: '', colourfx: '', pan: '',
};
/** Smallest size (cells) each window can be. */
export const minCells: Record<BuskWinType, [number, number]> = { master: [1, 3], effects: [4, 3], ideas: [3, 3], masters: [4, 2], groups: [3, 2], positions: [3, 2], lights: [3, 2], colour: [3, 2], beam: [2, 3], pulse: [3, 3], chase: [3, 3], colourfx: [3, 3], pan: [3, 3], tempo: [2, 2], looks: [3, 2], presets: [3, 2], stage: [4, 3], faders: [2, 2] };
/** The size a window starts at when you add it. */
export const newCells: Record<BuskWinType, [number, number]> = { master: [1, 4], effects: [6, 5], ideas: [4, 4], masters: [5, 2], groups: [5, 2], positions: [4, 2], lights: [4, 3], colour: [4, 2], beam: [2, 5], pulse: [4, 4], chase: [4, 4], colourfx: [4, 4], pan: [4, 4], tempo: [3, 2], looks: [4, 2], presets: [4, 2], stage: [5, 4], faders: [5, 3] };
/** Windows you can add (the old one-layer effect windows still open in older layouts). */
export const addableWins: BuskWinType[] = ['faders', 'effects', 'ideas', 'groups', 'lights', 'stage', 'colour', 'positions', 'beam', 'tempo', 'looks', 'presets', 'masters', 'master'];

const w = (id: string, type: BuskWinType, c: number, r: number, ww: number, h: number): BuskWin => ({ id, type, c, r, w: ww, h, scale: 1 });
export const defaultWins = (): BuskWin[] => [
  w('g', 'groups', 0, 0, 5, 2),
  w('c', 'colour', 5, 0, 4, 2),
  w('t', 'tempo', 9, 0, 3, 2),
  w('e', 'effects', 0, 2, 6, 6),
  w('i', 'ideas', 6, 2, 4, 4),
  w('p', 'positions', 6, 6, 4, 2),
  w('b', 'beam', 10, 2, 2, 6),
];

// ---- grid helpers
export const overlap = (a: Pick<BuskWin, 'c' | 'r' | 'w' | 'h'>, b: Pick<BuskWin, 'c' | 'r' | 'w' | 'h'>) => a.c < b.c + b.w && b.c < a.c + a.w && a.r < b.r + b.h && b.r < a.r + a.h;
/** Is this spot on the page and clear of every other window? */
export function fits(list: BuskWin[], spot: Pick<BuskWin, 'c' | 'r' | 'w' | 'h'>, ignore?: string) {
  if (spot.c < 0 || spot.r < 0 || spot.w < 1 || spot.h < 1 || spot.c + spot.w > COLS || spot.r + spot.h > ROWS) return false;
  return !list.some((x) => x.id !== ignore && overlap(x, spot));
}
/** The nearest free spot for a window of this type, starting from `at`, shrinking it (down to its smallest) if need be. */
export function freeSpot(list: BuskWin[], type: BuskWinType, at?: { c: number; r: number }, size?: [number, number]) {
  const [mw, mh] = minCells[type];
  let [ww, hh] = size || newCells[type];
  const cells: { c: number; r: number; d: number }[] = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) cells.push({ c, r, d: at ? Math.abs(c - at.c) + Math.abs(r - at.r) * 1.2 : r * COLS + c });
  cells.sort((a, b) => a.d - b.d);
  while (ww >= mw && hh >= mh) {
    for (const { c, r } of cells) if (fits(list, { c, r, w: ww, h: hh })) return { c, r, w: ww, h: hh };
    if (ww > mw && (ww >= hh || hh <= mh)) ww--; else hh--;
  }
  return null;
}

// ---- older layouts → the grid
const OLD_FX: string[] = ['pulse', 'chase', 'colourfx', 'pan', 'masters'];
type OldWin = { id?: string; type: string; pin?: string; dx?: number; dy?: number; w?: number; h?: number; stretchX?: boolean; stretchY?: boolean; dr?: number; db?: number; x?: number; y?: number; scale?: number; locked?: boolean };
/** Where an old pinned / x-y window sat on its 1360 × 840 page. */
function oldRect(x: OldWin) {
  const W = 1360, H = 840, ww = x.w || 300, hh = x.h || 200;
  if (x.pin == null) return { x: x.x || 0, y: x.y || 0, w: ww, h: hh };
  const pin = x.pin, ph = pin.length === 2 ? pin[1] : pin === 'l' || pin === 'r' ? pin : 'c', pv = pin.length === 2 ? pin[0] : pin === 't' || pin === 'b' ? pin : 'c';
  const dx = x.dx || 0, dy = x.dy || 0;
  const left = x.stretchX ? dx : ph === 'l' ? dx : ph === 'r' ? W - ww - dx : (W - ww) / 2 + dx;
  const top = x.stretchY ? dy : pv === 't' ? dy : pv === 'b' ? H - hh - dy : (H - hh) / 2 + dy;
  const w2 = x.stretchX ? W - dx - (x.dr ?? dx) : ww, h2 = x.stretchY ? H - dy - (x.db ?? dy) : hh;
  return { x: left, y: top, w: w2, h: h2 };
}
function toGrid(list: OldWin[]): BuskWin[] {
  // The four effect-layer windows (and Masters) become one Effects window in the space they took.
  let src = list.filter((x) => x.type in winTitles || x.type === 'effects');
  const old = src.filter((x) => OLD_FX.includes(x.type));
  if (old.length && !src.some((x) => x.type === 'effects')) {
    const rs = old.map(oldRect), x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y)), x1 = Math.max(...rs.map((r) => r.x + r.w)), y1 = Math.max(...rs.map((r) => r.y + r.h));
    src = [...src.filter((x) => !OLD_FX.includes(x.type)), { id: 'e', type: 'effects', x: x0, y: y0, w: x1 - x0, h: y1 - y0 }];
  }
  const out: BuskWin[] = [];
  for (const o of src) {
    const type = o.type as BuskWinType, r = oldRect(o), [mw, mh] = minCells[type];
    const want = { c: Math.round((r.x / 1360) * COLS), r: Math.round((r.y / 840) * ROWS), w: Math.max(mw, Math.round((r.w / 1360) * COLS)), h: Math.max(mh, Math.round((r.h / 840) * ROWS)) };
    want.c = Math.max(0, Math.min(COLS - want.w, want.c)); want.r = Math.max(0, Math.min(ROWS - want.h, want.r));
    const spot = fits(out, want) ? want : freeSpot(out, type, want, [want.w, want.h]);
    if (spot) out.push({ id: String(o.id || Math.random().toString(36).slice(2, 8)), type, ...spot, scale: o.scale || 1, locked: o.locked });
  }
  return out;
}
const KEY = 'kinelight-busk-layouts';
const isGrid = (list: unknown[]) => list.every((o) => o && typeof (o as BuskWin).c === 'number');
/** Ids of the layouts that came with Kinelight before (these go straight to the new one). */
const OLD_DEFAULTS = ['1,2,3,4,M,b,c,g,l,m,p,t', 'b,c,e,g,i,m,p,t'];
function upgrade(v: { layouts?: Record<string, unknown[]> } & Record<string, unknown>): BuskLayouts {
  const layouts: Record<string, BuskWin[]> = {};
  for (const [name, list] of Object.entries(v.layouts || {})) {
    if (!Array.isArray(list)) continue;
    if (isGrid(list)) { layouts[name] = list as BuskWin[]; continue; }
    const ids = (list as OldWin[]).map((x) => String(x.id)).sort().join(',');
    layouts[name] = name === 'Show' && OLD_DEFAULTS.includes(ids) ? defaultWins() : toGrid(list as OldWin[]);
  }
  if (!Object.keys(layouts).length) layouts.Show = defaultWins();
  const cur = typeof v.current === 'string' && layouts[v.current] ? v.current : Object.keys(layouts)[0];
  return { v: 4, current: cur, locked: !!v.locked, layouts };
}

class LayoutStore {
  data: BuskLayouts = { v: 4, current: 'Show', locked: false, layouts: { Show: defaultWins() } };
  version = 0;
  private listeners = new Set<() => void>();
  constructor() { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v?.layouts && Object.keys(v.layouts).length) { this.data = upgrade(v); if (v.v !== 4) localStorage.setItem(KEY, JSON.stringify(this.data)); } } catch { /* ignore */ } }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ } this.version++; this.listeners.forEach((f) => f()); }
  private set(p: Partial<BuskLayouts>) { this.data = { ...this.data, ...p }; this.save(); }
  get wins() { return this.data.layouts[this.data.current] || defaultWins(); }
  setWins(fn: (w: BuskWin[]) => BuskWin[]) { this.set({ layouts: { ...this.data.layouts, [this.data.current]: fn(this.wins) } }); }
  patch(id: string, p: Partial<BuskWin>) { this.setWins((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x))); }
  /** Move / size a window, if the new spot is free. */
  place(id: string, spot: Pick<BuskWin, 'c' | 'r' | 'w' | 'h'>) { if (!fits(this.wins, spot, id)) return false; this.patch(id, spot); return true; }
  /** Add a window in the nearest free space (from `at`); false when the page is full. */
  add(type: BuskWinType, at?: { c: number; r: number }) {
    const spot = freeSpot(this.wins, type, at);
    if (!spot) return null;
    const id = Math.random().toString(36).slice(2, 8);
    this.setWins((l) => [...l, { id, type, ...spot, scale: 1 }]);
    return id;
  }
  use(name: string) { if (this.data.layouts[name]) this.set({ current: name }); }
  saveAs(name: string) { const n = name.trim(); if (!n) return; this.set({ current: n, layouts: { ...this.data.layouts, [n]: this.wins.map((x) => ({ ...x })) } }); }
  remove(name: string) { const l = { ...this.data.layouts }; delete l[name]; if (!Object.keys(l).length) l.Show = defaultWins(); this.set({ layouts: l, current: l[this.data.current] ? this.data.current : Object.keys(l)[0] }); }
  setLocked(on: boolean) { this.set({ locked: on }); }
  reset() { this.setWins(() => defaultWins()); }
}
export const buskLayout = typeof window === 'undefined' ? (null as unknown as LayoutStore) : new LayoutStore();

// ---------------------------------------------------------------- choices
/** Stage areas (every light to one spot), lines and patterns (split across the lights in stage order). */
export const builtInPositions: { id: string; name: string; sub: string }[] = [
  { id: 'usl', name: 'USL', sub: 'upstage left' }, { id: 'usc', name: 'USC', sub: 'upstage centre' }, { id: 'usr', name: 'USR', sub: 'upstage right' },
  { id: 'csl', name: 'SL', sub: 'stage left' }, { id: 'centre', name: 'Centre', sub: 'centre stage' }, { id: 'csr', name: 'SR', sub: 'stage right' },
  { id: 'dsl', name: 'DSL', sub: 'downstage left' }, { id: 'dsc', name: 'DSC', sub: 'downstage centre' }, { id: 'dsr', name: 'DSR', sub: 'downstage right' },
  { id: 'line-us', name: 'Upstage line', sub: 'spread across the back' }, { id: 'line-cs', name: 'Centre line', sub: 'spread across the middle' }, { id: 'line-ds', name: 'Downstage line', sub: 'spread across the front' },
  // Shapes: these cover the stage, landing a little downstage. Only Audience points out into the house.
  { id: 'fan', name: 'Fan', sub: '' }, { id: 'fan-tight', name: 'Tight fan', sub: '' }, { id: 'fan-wide', name: 'Wide fan', sub: '' },
  { id: 'cross', name: 'Crisscross', sub: '' }, { id: 'x', name: 'X', sub: '' }, { id: 'pairs', name: 'Pairs cross', sub: '' },
  { id: 'vee', name: 'V', sub: '' }, { id: 'in', name: 'Point in', sub: '' }, { id: 'straight', name: 'Straight down', sub: '' },
  { id: 'audience', name: 'Audience', sub: 'sweep the house' }, { id: 'home', name: 'Home', sub: '50 / 50' },
];
export const buskColours: [string, string][] = [['Red', '#ff0000'], ['Orange', '#ff5a00'], ['Amber', '#ff9900'], ['Yellow', '#fff200'], ['Green', '#00ff00'], ['Cyan', '#00ffff'], ['Blue', '#0000ff'], ['Violet', '#7a00ff'], ['Magenta', '#ff00ff'], ['Pink', '#ff3380'], ['Warm', '#ffcc8c'], ['White', '#ffffff']];
const hexRgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
export const beamAttrs: { attr: 'intensity' | Role; label: string }[] = [{ attr: 'intensity', label: 'Dimmer' }, { attr: 'zoom', label: 'Zoom' }, { attr: 'strobe', label: 'Strobe' }, { attr: 'focus', label: 'Focus' }, { attr: 'iris', label: 'Iris' }, { attr: 'frost', label: 'Frost' }];
export const layerLabels: Record<BuskLayer, string> = { pulse: 'Pulse', chase: 'Chase', colour: 'Colour', pan: 'Pan' };
export const fxNames: Record<EffectType, string> = { pulse: 'Pulse', ramp: 'Ramp', strobe: 'Strobe', flicker: 'Flicker', chase: 'Step', bounce: 'Bounce', randomStep: 'Random', build: 'Build', rainbow: 'Rainbow', twoColor: 'Two colour chase', colorChase: 'Two colour step', colorFlicker: 'A / B sparkle', circle: 'Circle', figure8: 'Figure 8', panSweep: 'Pan sweep', tiltSweep: 'Tilt nod', ballyhoo: 'Ballyhoo', wave: 'Wave' };
export const beatChoices = [0.25, 0.5, 1, 2, 4, 8];
export const beatText = (b: number) => (b === 0.25 ? '¼' : b === 0.5 ? '½' : String(b));
export type PatternKey = 'together' | 'ltr' | 'rtl' | 'centre' | 'edges' | 'oddEven' | 'pairs' | 'threes' | 'random';
export const patterns: [PatternKey, string][] = [['together', 'Together'], ['ltr', 'Left → right'], ['rtl', 'Right → left'], ['centre', 'Centre out'], ['edges', 'Outside in'], ['oddEven', 'Odd / even'], ['pairs', 'Pairs'], ['threes', 'Threes'], ['random', 'Random']];
export function patternOf(e: Effect): PatternKey {
  if (e.spread <= 0.001) return 'together';
  const p = e.pattern || 'linear';
  if (p === 'centre' || p === 'edges' || p === 'oddEven' || p === 'random') return p;
  if ((e.blocks || 1) === 2) return 'pairs';
  if ((e.blocks || 1) === 3) return 'threes';
  return (e.direction ?? 1) < 0 ? 'rtl' : 'ltr';
}
function withPattern(e: Effect, k: PatternKey): Effect {
  const spread = e.spread > 0.001 ? e.spread : 1;
  const base = { ...e, spread, blocks: 1, wings: 1, direction: 1 as const, pattern: 'linear' as SpreadPattern };
  switch (k) {
    case 'together': return { ...base, spread: 0 };
    case 'rtl': return { ...base, direction: -1 };
    case 'pairs': return { ...base, blocks: 2 };
    case 'threes': return { ...base, blocks: 3 };
    case 'random': return { ...base, pattern: 'random', seed: 1 + Math.floor(Math.random() * 997) };
    case 'ltr': return base;
    default: return { ...base, pattern: k };
  }
}

// ---------------------------------------------------------------- faders
export type LayerParam = 'level' | 'speed' | 'size' | 'spread';
export const layerParams: { key: LayerParam; label: string }[] = [{ key: 'level', label: 'Level' }, { key: 'speed', label: 'Speed' }, { key: 'size', label: 'Size' }, { key: 'spread', label: 'Spread' }];
export type MasterKey = 'fx' | 'size' | 'spread' | 'speed' | 'dim' | BuskLayer;
export const masterFaders: { key: MasterKey; label: string }[] = [{ key: 'fx', label: 'FX' }, { key: 'size', label: 'Size' }, { key: 'spread', label: 'Spread' }, { key: 'speed', label: 'Speed' }, { key: 'dim', label: 'Dimmer' }, { key: 'pulse', label: 'Intensity' }, { key: 'chase', label: 'Chase' }, { key: 'colour', label: 'Colour' }, { key: 'pan', label: 'Movement' }];
const isLayer = (k: string): k is BuskLayer => k === 'pulse' || k === 'chase' || k === 'colour' || k === 'pan';
/** Master fader position (0..1) and its read-out. */
export function masterValue(M: BuskMasters, k: MasterKey): [number, string] {
  if (isLayer(k)) return [M.layers[k].level, M.layers[k].on ? `${Math.round(M.layers[k].level * 100)}` : 'off'];
  if (k === 'speed') return [Math.log(M.speed / 0.25) / Math.log(16), `${M.speed < 1 ? M.speed.toFixed(2).replace(/0$/, '') : M.speed.toFixed(M.speed % 1 ? 1 : 0)}×`];
  if (k === 'size' || k === 'spread') return [M[k] / 2, `${Math.round(M[k] * 100)}%`];
  return [M[k], `${Math.round(M[k] * 100)}`];
}
function setMaster(M: BuskMasters, k: MasterKey, v: number): BuskMasters {
  v = Math.max(0, Math.min(1, v));
  if (isLayer(k)) return { ...M, layers: { ...M.layers, [k]: { ...M.layers[k], level: v } } };
  if (k === 'speed') { let s = 0.25 * Math.pow(16, v); for (const snap of [0.5, 1, 2]) if (Math.abs(Math.log(s / snap)) < 0.08) s = snap; return { ...M, speed: Math.round(s * 100) / 100 }; }
  if (k === 'size' || k === 'spread') { let s = v * 2; if (Math.abs(s - 1) < 0.05) s = 1; return { ...M, [k]: Math.round(s * 100) / 100 }; }
  return { ...M, [k]: v };
}
export const masterDefault = (k: MasterKey) => masterValue(defaultMasters(), k)[0];

/** A layer fader's position (0..1) and its read-out, for the layer's effect. */
export function paramValue(M: BuskMasters, layer: BuskLayer, e: Effect | null, key: LayerParam): [number, string] {
  if (key === 'level') return [M.layers[layer].level, `${Math.round(M.layers[layer].level * 100)}`];
  if (!e) return [0, '—'];
  if (key === 'speed') return e.beats ? [1 - Math.log2(e.beats / 0.25) / 5, `${beatText(e.beats)} beat${e.beats > 1 ? 's' : ''}`] : [Math.log(Math.max(0.05, e.speed) / 0.05) / Math.log(80), `${e.speed.toFixed(2)} Hz`];
  if (key === 'size') return [e.size, `${Math.round(e.size * 100)}%`];
  return [e.spread, `${Math.round(e.spread * 100)}%`];
}

// ---------------------------------------------------------------- the layers
/** Lights in stage order, left → right as seen from the audience (then by number). */
function stageOrder(L: Kinelight, ids: number[]) {
  const byId = new Map(L.show.fixtures.map((f) => [f.id, f]));
  return [...ids].sort((a, b) => { const fa = byId.get(a), fb = byId.get(b); const xa = fa?.position?.x, xb = fb?.position?.x; if (xa != null && xb != null && Math.abs(xa - xb) > 0.01) return xa - xb; return (fa?.fid ?? 0) - (fb?.fid ?? 0); });
}
/** The effect a layer window controls: the newest one in that layer on the selected lights (or, nothing selected, the newest one in the layer). */
export function layerFx(L: Kinelight, layer: BuskLayer): Effect | null {
  const list = [...L.busk.effects].reverse().filter((e) => fxLayer(e) === layer);
  if (!L.selection.length) return list[0] || null;
  const sel = new Set(L.selection);
  return list.find((e) => e.fixtureIds.some((id) => sel.has(id))) || null;
}
/** What the spread strip shows: each light's phase, and how fast the effect turns (cycles a second). */
export function previewOf(e: Effect | null, M: BuskMasters, bpm: number) {
  if (!e) return null;
  const n = e.fixtureIds.length, sp = { ...e, spread: Math.min(1, e.spread * M.spread) };
  const rate = (e.beats ? bpm / 60 / e.beats : e.speed) * M.speed;
  return { rate, kind: e.type === 'wave' ? 'shape' : fxCategory(e) === 'dimmer' ? 'dim' : 'wave', shape: e.shape, type: e.type, size: e.size, lights: Array.from({ length: n }, (_, i) => { const p = phaseOf(sp, i, n); return [Math.round(p.phase * 1000) / 1000, p.pos, p.slots]; }) as [number, number, number][] };
}
/** A small picture of an effect's shape over two cycles: an SVG path in a 100 × 24 box. */
export function wavePath(e: Pick<Effect, 'type' | 'shape' | 'attr'>) {
  const pts: string[] = [];
  for (let i = 0; i <= 60; i++) {
    const c = (i / 60) * 2;
    let y: number;
    if (e.type === 'wave') y = waveValue(e.shape, c, 1);
    else if (categoryOf(e.type) === 'dimmer') { const fake = { type: e.type, size: 1, spread: 0, speed: 1, fixtureIds: [], id: 0, seed: 1 } as unknown as Effect; y = applyEffect(fake, { v: [], f: { id: 1 } as Fixture, cycle: c, slots: 1, i: 0 }); }
    else if (e.type === 'colorChase' || e.type === 'colorFlicker') y = c % 1 < 0.5 ? 0 : 1;
    else y = 0.5 - 0.5 * Math.cos(2 * Math.PI * c);
    pts.push(`${i ? 'L' : 'M'}${(i / 60 * 100).toFixed(1)} ${(22 - y * 20).toFixed(1)}`);
  }
  return pts.join(' ');
}
/** Brightness (0..1) of one dot of the spread strip at time `t` seconds. */
export function previewDot(pv: NonNullable<ReturnType<typeof previewOf>>, i: number, t: number) {
  const [phase, pos, slots] = pv.lights[i] || [0, 0, 1];
  const cycle = t * pv.rate - phase;
  if (pv.kind === 'shape') return waveValue(pv.shape, cycle, i + 1);
  if (pv.kind === 'dim') {
    const fake = { fixtureIds: [], id: 0, type: pv.type, speed: 1, size: 1, spread: slots > 1 ? 1 : 0, seed: 1 } as unknown as Effect;
    return applyEffect(fake, { v: [], f: { id: i } as Fixture, cycle, slots, i, pos, phase });
  }
  return 0.5 + 0.5 * Math.cos(2 * Math.PI * cycle);
}


// ---------------------------------------------------------------- effects: add one (what moves → which shape)
/** What an effect can move, in the Add effect menu. `shapes` are effect types, or `wave:<shape>` for a wave. */
export type FxKind = 'intensity' | 'colour' | 'panTilt' | WaveAttr;
const waveShapes: [string, string][] = [['wave:sine', 'Sine'], ['wave:pulse', 'Pulse'], ['wave:square', 'Square'], ['wave:saw', 'Saw'], ['wave:triangle', 'Triangle'], ['wave:random', 'Random']];
export const fxKinds: { key: FxKind; label: string; hint: string; shapes: [string, string][] }[] = [
  { key: 'intensity', label: 'Intensity', hint: 'brightness', shapes: [['wave:sine', 'Sine'], ['wave:pulse', 'Pulse'], ['wave:square', 'On / off'], ['wave:saw', 'Ramp'], ['chase', 'Chase'], ['bounce', 'Bounce'], ['build', 'Build'], ['randomStep', 'Random step'], ['strobe', 'Strobe'], ['flicker', 'Sparkle']] },
  { key: 'colour', label: 'Colour', hint: 'hue', shapes: [['rainbow', 'Rainbow'], ['twoColor', 'Two colour chase'], ['colorChase', 'Two colour step']] },
  { key: 'panTilt', label: 'Pan & tilt', hint: 'movement', shapes: [['circle', 'Circle'], ['figure8', 'Figure 8'], ['ballyhoo', 'Ballyhoo']] },
  { key: 'pan', label: 'Pan', hint: 'side to side', shapes: waveShapes },
  { key: 'tilt', label: 'Tilt', hint: 'up and down', shapes: waveShapes },
  { key: 'zoom', label: 'Zoom', hint: 'beam size', shapes: waveShapes },
  { key: 'focus', label: 'Focus', hint: 'sharp / soft', shapes: waveShapes },
  { key: 'iris', label: 'Iris', hint: 'beam width', shapes: waveShapes },
  { key: 'frost', label: 'Frost', hint: 'diffusion', shapes: waveShapes },
];
const kindLabel = Object.fromEntries(fxKinds.map((k) => [k.key, k.label])) as Record<FxKind, string>;
const shapeLabel = (kind: FxKind, shape: string) => fxKinds.find((k) => k.key === kind)?.shapes.find((x) => x[0] === shape)?.[1] || shape;
/** Which kind of thing an effect moves. */
export function kindOf(e: Pick<Effect, 'type' | 'attr'>): FxKind {
  if (e.type === 'wave') return e.attr || 'intensity';
  const c = categoryOf(e.type);
  return c === 'color' ? 'colour' : c === 'position' ? (e.type === 'panSweep' ? 'pan' : e.type === 'tiltSweep' ? 'tilt' : 'panTilt') : 'intensity';
}
/** The drawing for a shape key (`wave:sine`, `chase`, …). */
const pathCache = new Map<string, string>();
export function shapePath(key: string) { let p = pathCache.get(key); if (!p) { p = key.startsWith('wave:') ? wavePath({ type: 'wave', shape: key.slice(5) as WaveShape }) : wavePath({ type: key as EffectType }); pathCache.set(key, p); } return p; }
const shapeOf = (e: Effect) => (e.type === 'wave' ? `wave:${e.shape || 'sine'}` : e.type);
/** Two effects that would fight over the same channels can't share a light. */
const clashes = (a: FxKind, b: FxKind) => a === b || (a === 'panTilt' && (b === 'pan' || b === 'tilt')) || (b === 'panTilt' && (a === 'pan' || a === 'tilt'));
/** Can this light do this kind of effect? */
export function canDo(f: Fixture, kind: FxKind) {
  const c = caps(f);
  if (kind === 'intensity') return c.intensity.length > 0 || c.hasColor;
  if (kind === 'colour') return c.hasColor;
  if (kind === 'panTilt') return c.hasPosition;
  if (kind === 'pan') return c.pan >= 0;
  if (kind === 'tilt') return c.tilt >= 0;
  return fixtureRoles(f).includes(kind as Role);
}
/** A new effect of this shape on these lights, with sensible starting values (synced to the beat). */
export function makeFx(kind: FxKind, shape: string, ids: number[], over: Partial<Effect> = {}): Effect {
  const wave = shape.startsWith('wave:');
  const type = (wave ? 'wave' : shape) as EffectType;
  const e: Effect = { ...defaultEffect(type, ids), beats: 1 };
  if (wave) { e.attr = (kind === 'colour' || kind === 'panTilt' ? 'intensity' : kind) as WaveAttr; e.shape = shape.slice(5) as WaveShape; }
  e.spread = type === 'strobe' || type === 'flicker' ? 0 : wave ? (kind === 'intensity' ? 1 : 0.5) : 1;
  e.size = kind === 'panTilt' || kind === 'pan' || kind === 'tilt' ? 0.4 : kind === 'intensity' || kind === 'colour' ? 1 : 0.6;
  if (type === 'strobe') e.beats = 0.25;
  if (kind === 'colour' && type === 'rainbow') e.beats = 8;
  if (kind === 'colour' && type !== 'rainbow') e.beats = 2;
  if (kind === 'panTilt' || kind === 'pan' || kind === 'tilt') e.beats = 4;
  return { ...e, ...over, id: Date.now() + Math.floor(Math.random() * 100000) };
}
/** Put effects on: each one takes its lights away from any effect it would fight with. */
function placeFx(list: Effect[], add: Effect[]) {
  let out = [...list];
  for (const n of add) {
    const ids = new Set(n.fixtureIds), k = kindOf(n);
    out = out.map((e) => (clashes(kindOf(e), k) ? { ...e, fixtureIds: e.fixtureIds.filter((id) => !ids.has(id)) } : e)).filter((e) => e.fixtureIds.length);
    out.push(n);
  }
  return out;
}

// ---------------------------------------------------------------- instant looks (built from what your rig can do)
export type Idea = { id: string; name: string; sub: string; colors: string[] };
export const ideas: Idea[] = [
  { id: 'breathe', name: 'Breathe', sub: 'slow, all together', colors: ['#ffcc8c', '#ff9900'] },
  { id: 'wave', name: 'Wave', sub: 'rolls across the stage', colors: ['#38bdf8', '#ffffff'] },
  { id: 'chase', name: 'Chase', sub: 'one by one, on the beat', colors: ['#ffffff', '#555555'] },
  { id: 'rainbow', name: 'Rainbow roll', sub: 'every colour, moving', colors: ['#ff0000', '#00ff00', '#0000ff'] },
  { id: 'fire', name: 'Fire', sub: 'flickering reds and ambers', colors: ['#ff2a00', '#ff9900'] },
  { id: 'ocean', name: 'Ocean', sub: 'blues swelling', colors: ['#0040ff', '#00ffff'] },
  { id: 'party', name: 'Party', sub: 'colour, movement, pulse', colors: ['#ff00ff', '#00ffff'] },
  { id: 'search', name: 'Searchlights', sub: 'movers sweep slowly', colors: ['#ffffff', '#38bdf8'] },
  { id: 'hit', name: 'Hits', sub: 'punches on every beat', colors: ['#ffffff', '#ff0040'] },
  { id: 'surprise', name: 'Surprise me', sub: 'a new mix every time', colors: ['#a78bfa', '#f472b6', '#22d3ee'] },
];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const pairs: [string, string][] = [['#ff00ff', '#00ffff'], ['#ff2a00', '#ff9900'], ['#0040ff', '#00ffff'], ['#7a00ff', '#ff3380'], ['#00ff60', '#0040ff'], ['#ff0040', '#ffffff'], ['#ff9900', '#7a00ff']];
/** The effects an instant look puts on these lights (only what each light can do). */
// ---- which kinds of light the Looks use: washes (colour, brightness) and gobo lights (gobos, movement, beam)
export type LookUse = 'wash' | 'gobo';
export const isGobo = (f: Fixture) => caps(f).gobo.length > 0;
export const isWash = (f: Fixture) => caps(f).hasColor && !isGobo(f);
const UKEY = 'kinelight-look-use';
class UseStore {
  use = new Set<LookUse>();
  version = 0;
  private listeners = new Set<() => void>();
  constructor() { try { const v = JSON.parse(localStorage.getItem(UKEY) || '[]'); if (Array.isArray(v)) this.use = new Set(v.filter((x) => x === 'wash' || x === 'gobo')); } catch { /* ignore */ } }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  toggle(k: LookUse) { const n = new Set(this.use); if (n.has(k)) n.delete(k); else n.add(k); this.use = n; try { localStorage.setItem(UKEY, JSON.stringify([...n])); } catch { /* ignore */ } this.version++; this.listeners.forEach((f) => f()); }
}
export const lookUse = typeof window === 'undefined' ? (null as unknown as UseStore) : new UseStore();
/**
 * What a look is allowed to change when you tap one: colour (and brightness), beam, position, effects. Remembered on
 * this Mac. To start with a look changes colour and beam only — where the lights point and the effects that are running
 * are left alone.
 */
export type LookAllow = 'colour' | 'beam' | 'position' | 'effects';
export const lookAllowNames: [LookAllow, string, string][] = [['colour', 'Colour', 'Colours and brightness'], ['beam', 'Beam', 'Gobos, prisms, zoom, focus'], ['position', 'Position', 'Where the lights point, and movement'], ['effects', 'Effects', 'Replaces the effects that are running']];
const LPKEY = 'kinelight-busk-look-parts-2';
class PartsStore {
  parts = new Set<LookAllow>(['colour', 'beam', 'effects']);
  version = 0;
  private listeners = new Set<() => void>();
  constructor() { try { const v = JSON.parse(localStorage.getItem(LPKEY) || 'null'); if (Array.isArray(v)) this.parts = new Set(v.filter((x) => lookAllowNames.some((p) => p[0] === x))); } catch { /* ignore */ } }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  toggle(k: LookAllow) { const n = new Set(this.parts); if (n.has(k)) n.delete(k); else n.add(k); this.parts = n; try { localStorage.setItem(LPKEY, JSON.stringify([...n])); } catch { /* ignore */ } this.version++; this.listeners.forEach((f) => f()); }
}
export const lookParts = typeof window === 'undefined' ? (null as unknown as PartsStore) : new PartsStore();
const POS_KINDS: FxKind[] = ['panTilt', 'pan', 'tilt'], BEAM_KINDS: FxKind[] = ['zoom', 'focus', 'iris', 'frost'];
/** May a look start an effect of this kind, with the parts that are switched on? */
const fxAllowed = (kind: FxKind, parts: Set<LookAllow>) => parts.has('effects') && (!POS_KINDS.includes(kind) || parts.has('position')) && (!BEAM_KINDS.includes(kind) || parts.has('beam'));
/** The lights a look goes on (the chosen kinds; all of them if none chosen or none of that kind), and its washes and gobo lights. */
function lookPool(pool: Fixture[]) {
  const use = lookUse?.use || new Set<LookUse>();
  const chosen = use.size ? pool.filter((f) => (use.has('wash') && isWash(f)) || (use.has('gobo') && isGobo(f))) : pool;
  const list = chosen.length ? chosen : pool;
  return { list, wash: use.has('wash') ? list.filter(isWash) : [], gobo: use.has('gobo') ? list.filter(isGobo) : [] };
}
/** Put a gobo in each gobo light (a real gobo slot, not "open"); the same one across a look. */
function setGobos(prog: Programmer, fx: Fixture[], seed: number): Programmer {
  return editFixtures(prog, fx, (f, v) => {
    const i = caps(f).gobo[0]; if (i == null) return;
    const slots = (f.ranges?.[i] || []).filter((r) => r.t === 'slot' && !/open|white|empty/i.test(r.l));
    if (!slots.length) return;
    const r = slots[Math.abs(Math.floor(seed)) % slots.length];
    v[i] = Math.round((r.d[0] + r.d[1]) / 2);
  });
}
const mid = (r: { d: [number, number] }) => Math.round((r.d[0] + r.d[1]) / 2);
/** A chosen gobo (1, 2, 3… of the real gobos on each light's wheel; 0 = open) on the lights that have gobos. */
function setGoboSlot(prog: Programmer, fx: Fixture[], n: number): Programmer {
  return editFixtures(prog, fx, (f, v) => {
    const i = caps(f).gobo[0]; if (i == null) return;
    const rs = f.ranges?.[i] || [];
    if (n <= 0) { const o = rs.find((r) => r.t === 'open' || /open|white|empty/i.test(r.l)); v[i] = o ? mid(o) : 0; return; }
    const slots = rs.filter((r) => r.t === 'slot' && !/open|white|empty/i.test(r.l));
    if (slots.length) v[i] = mid(slots[(Math.floor(n) - 1) % slots.length]);
  });
}
/** Gobo rotation: still, or spinning (0..1) — only where the light's profile says which values spin. */
function setGoboSpin(prog: Programmer, fx: Fixture[], speed: number): Programmer {
  return editFixtures(prog, fx, (f, v) => {
    const i = caps(f).goboRotation[0]; if (i == null) return;
    const rs = f.ranges?.[i] || [];
    const spin = rs.find((r) => r.t === 'rotate'), still = rs.find((r) => r.t === 'index' || r.t === 'open' || /stop|no rot|index/i.test(r.l));
    if (speed <= 0) { v[i] = still ? still.d[0] : 0; return; }
    if (spin) v[i] = Math.round(spin.d[0] + (spin.d[1] - spin.d[0]) * Math.max(0.1, Math.min(1, speed)) * 0.6);
  });
}
/** Prism in or out, on the lights that have one. */
function setPrism(prog: Programmer, fx: Fixture[], on: boolean): Programmer {
  return editFixtures(prog, fx, (f, v) => {
    const i = caps(f).prism[0]; if (i == null) return;
    const rs = f.ranges?.[i] || [];
    if (!on) { const o = rs.find((r) => r.t === 'open' || /open|off|no prism|out/i.test(r.l)); v[i] = o ? o.d[0] : 0; return; }
    const pr = rs.find((r) => r.t === 'prism') || rs.find((r) => r.t !== 'open' && !/open|off|no prism|out/i.test(r.l));
    v[i] = pr ? Math.min(pr.d[1], pr.d[0] + 2) : 128;
  });
}
const MOVE_KINDS: FxKind[] = ['panTilt', 'pan', 'tilt', 'zoom', 'focus', 'iris', 'frost'];
function ideaFx(id: string, fx: Fixture[], split?: { wash: Fixture[]; gobo: Fixture[] }): { effects: Effect[]; colour?: string } {
  // With washes / gobos chosen: colour and brightness go on the washes, movement and beam on the gobo lights.
  const forKind = (k: FxKind) => (!split ? fx : MOVE_KINDS.includes(k) ? (split.gobo.length ? split.gobo : fx) : (split.wash.length ? split.wash : fx));
  const ids = (k: FxKind) => forKind(k).filter((f) => canDo(f, k)).map((f) => f.id);
  const out: Effect[] = [];
  const add = (k: FxKind, shape: string, over: Partial<Effect> = {}) => { const l = ids(k); if (l.length) out.push(makeFx(k, shape, l, over)); };
  switch (id) {
    case 'breathe': add('intensity', 'wave:sine', { beats: 8, spread: 0, size: 0.7 }); return { effects: out, colour: '#ffcc8c' };
    case 'wave': add('intensity', 'wave:sine', { beats: 4, spread: 1, size: 0.85 }); add('zoom', 'wave:sine', { beats: 4, spread: 1, size: 0.5 }); return { effects: out, colour: '#38bdf8' };
    case 'chase': add('intensity', 'chase', { beats: 1, spread: 1 }); return { effects: out };
    case 'rainbow': add('colour', 'rainbow', { beats: 16, spread: 1 }); add('intensity', 'wave:sine', { beats: 4, spread: 1, size: 0.3 }); return { effects: out };
    case 'fire': add('colour', 'twoColor', { colors: ['#ff2a00', '#ff9900'], beats: 2, spread: 1, pattern: 'random', seed: 7 }); add('intensity', 'wave:random', { beats: 0.5, spread: 1, size: 0.5, pattern: 'random', seed: 3 }); return { effects: out };
    case 'ocean': add('colour', 'twoColor', { colors: ['#0040ff', '#00ffff'], beats: 8, spread: 1 }); add('intensity', 'wave:sine', { beats: 8, spread: 1, size: 0.45 }); add('tilt', 'wave:sine', { beats: 8, spread: 1, size: 0.2 }); return { effects: out };
    case 'party': add('colour', 'colorChase', { colors: ['#ff00ff', '#00ffff'], beats: 1, spread: 1 }); add('panTilt', 'ballyhoo', { beats: 4, size: 0.5 }); add('intensity', 'wave:pulse', { beats: 1, spread: 0.5 }); return { effects: out };
    case 'search': add('panTilt', 'figure8', { beats: 16, spread: 1, size: 0.6 }); add('zoom', 'wave:sine', { beats: 8, spread: 0, size: 0.4 }); return { effects: out, colour: '#ffffff' };
    case 'hit': add('intensity', 'wave:pulse', { beats: 1, spread: 0 }); add('zoom', 'wave:pulse', { beats: 1, spread: 0, size: 0.5 }); return { effects: out, colour: '#ffffff' };
    default: {
      // Surprise me: a colour pair, a brightness shape, and (if any light moves) a movement — all on the beat.
      const pair = pick(pairs), beats = pick([1, 2, 4]);
      add('colour', pick(['twoColor', 'colorChase', 'rainbow']), { colors: pair, beats: beats * 2, spread: 1, pattern: pick(['linear', 'centre', 'edges', 'oddEven'] as SpreadPattern[]) });
      add('intensity', pick(['wave:sine', 'wave:pulse', 'chase', 'bounce', 'build']), { beats, spread: pick([0.5, 1]), pattern: pick(['linear', 'centre', 'edges'] as SpreadPattern[]) });
      if (Math.random() < 0.8) add('panTilt', pick(['circle', 'figure8', 'ballyhoo']), { beats: beats * 4, size: 0.3 + Math.random() * 0.4, spread: pick([0, 0.5, 1]) });
      if (Math.random() < 0.5) add('zoom', pick(['wave:sine', 'wave:triangle']), { beats: beats * 2, size: 0.5 });
      return { effects: out, colour: pair[0] };
    }
  }
}


// ---------------------------------------------------------------- generated looks
/** Point these lights at one of the built-in spots (centre, DSL, fan…) in a programmer. */
function aimPreset(L: Kinelight, prog: Programmer, fx: Fixture[], id: string) {
  id = ({ upstage: 'line-us', downstage: 'line-ds', 'centre-line': 'line-cs' } as Record<string, string>)[id] || id;
  const movers = fx.filter((f) => caps(f).hasPosition);
  if (id === 'home') return { prog: setPanTilt(prog, movers, 0.5, 0.5), missed: 0 };
  const { width: W, depth: D } = L.show.stage;
  // Lights in stage order, stage right → stage left (+x is stage left), so patterns split across them evenly.
  const xOf = (f: Fixture) => fixturePosition(f, L.show).x;
  const ordered = [...movers].sort((a, b) => xOf(a) - xOf(b) || a.fid - b.fid);
  const rank = new Map(ordered.map((f, i) => [f.id, i]));
  const n = ordered.length;
  const X = { l: W * 0.3, c: 0, r: -W * 0.3 } as const, Z = { u: -D * 0.82, c: -D * 0.5, d: -D * 0.18 } as const;
  const S = -D * 0.32;
  const area = /^(u|c|d)s(l|c|r)$/.exec(id === 'centre' ? 'csc' : id);
  const at = (f: Fixture) => {
    const i = rank.get(f.id) ?? 0, u = n > 1 ? i / (n - 1) : 0.5;
    // A stage area: every light on the spot, spread a little so it's a pool, not a pin.
    if (area) { const spread = Math.min(1.2, W * 0.08); return { x: X[area[2] as 'l' | 'c' | 'r'] + (u - 0.5) * spread, y: 0, z: Z[area[1] as 'u' | 'c' | 'd'] }; }
    switch (id) {
      case 'line-us': return { x: (u - 0.5) * W * 0.8, y: 0, z: Z.u };
      case 'line-cs': return { x: (u - 0.5) * W * 0.8, y: 0, z: Z.c };
      case 'line-ds': return { x: (u - 0.5) * W * 0.8, y: 0, z: Z.d };
      // Crisscross: the stage-right light goes to the far stage-left end, and so on — beams cross in the middle.
      // Shapes cover the stage, landing a little downstage of the middle (`S`): never upstage, and not out in the house.
      // Crisscross: the stage-right light goes to the far stage-left side, and so on — beams cross over the stage.
      case 'cross': return { x: (0.5 - u) * W * 0.9, y: 0, z: S };
      // X: alternate lights take the two diagonals across the downstage half.
      case 'x': { const k = Math.floor(i / 2), m = Math.max(1, Math.ceil(n / 2) - 1), t = Math.ceil(n / 2) > 1 ? k / m : 0.5; return { x: (i % 2 === 0 ? -0.5 + t : 0.5 - t) * W * 0.8, y: 0, z: Z.c + (Z.d - Z.c) * t }; }
      case 'fan': return { x: (u - 0.5) * W * 0.7, y: 0, z: S };
      case 'fan-tight': return { x: (u - 0.5) * W * 0.4, y: 0, z: S };
      case 'fan-wide': return { x: (u - 0.5) * W * 0.9, y: 0, z: S };
      // Neighbours cross each other in pairs.
      case 'pairs': { const sx = (u - 0.5) * W * 0.8, off = (W / Math.max(2, n)) * 1.2; return { x: sx + (i % 2 === 0 ? off : -off), y: 0, z: S }; }
      // V: the stage-right half lands stage right, the stage-left half stage left, opening towards the front.
      case 'vee': return { x: (u < 0.5 ? -1 : 1) * W * (0.15 + Math.abs(u - 0.5) * 0.6), y: 0, z: Z.c + (Z.d - Z.c) * Math.abs(u - 0.5) * 2 };
      case 'in': return { x: 0, y: 0, z: S };
      // Straight down: each light under itself, tipped a little downstage.
      case 'straight': return { x: xOf(f), y: 0, z: Math.min(-D * 0.05, fixturePosition(f, L.show).z + D * 0.12) };
      case 'audience': return { x: (u - 0.5) * W * 1.2, y: 1.6, z: 6 };
      default: return { x: 0, y: 0, z: Z.c };
    }
  };
  // Every position lands inside the stage's own footprint — never wider than the stage or behind / in front of it.
  // Only Audience is allowed out into the house.
  const onStage = (f: Fixture) => { const t = at(f); if (id === 'audience') return t; const hw = W * 0.46; return { x: Math.max(-hw, Math.min(hw, t.x)), y: t.y, z: Math.max(-D * 0.95, Math.min(-D * 0.04, t.z)) }; };
  return aimSelection(L.show, prog, movers, onStage);
}

/** A look, as Claude or the offline generator writes it: which lights get what. */
export type LookEffect = { kind: FxKind; shape: string; beats?: number; size?: number; spread?: number; pattern?: PatternKey; colors?: string[] };
/** `gobo`: 0 = open (no gobo), 1, 2, 3… = that gobo on the wheel. `goboSpin`: 0 = still, up to 1 = fast. `prism`: in or out. */
export type LookPart = { target: string; colour?: string; level?: number; position?: string; effects?: LookEffect[]; gobo?: number; goboSpin?: number; prism?: boolean };
export type LookSpec = { name: string; vibe?: string; parts: LookPart[] };
export type GenLook = LookSpec & { id: string; prompt: string; by: 'ai' | 'local'; colors: string[] };

const bridgeUrl = () => `http://${typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1'}:8787`;
const GKEY = 'kinelight-generated-looks';
class GenStore {
  list: GenLook[] = [];
  busy = false; error = ''; ai: boolean | null = null; version = 0;
  private listeners = new Set<() => void>();
  constructor() { try { const v = JSON.parse(localStorage.getItem(GKEY) || '[]'); if (Array.isArray(v)) this.list = v; } catch { /* ignore */ } void this.refresh(); }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  set(p: Partial<Pick<GenStore, 'list' | 'busy' | 'error' | 'ai'>>) {
    Object.assign(this, p);
    if (p.list) try { localStorage.setItem(GKEY, JSON.stringify(this.list.slice(0, 30))); } catch { /* ignore */ }
    this.version++; this.listeners.forEach((f) => f());
  }
  async refresh() { try { const r = await fetch(`${bridgeUrl()}/ai/status`); const d = (await r.json()) as { hasKey?: boolean }; this.set({ ai: !!d.hasKey }); } catch { this.set({ ai: false }); } }
  async setKey(key: string) { try { const r = await fetch(`${bridgeUrl()}/ai/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) }); const d = (await r.json()) as { hasKey?: boolean }; this.set({ ai: !!d.hasKey, error: '' }); return !!d.hasKey; } catch { this.set({ error: 'Couldn’t reach the Kinelight bridge to save the key' }); return false; } }
}
export const genLooks = typeof window === 'undefined' ? (null as unknown as GenStore) : new GenStore();

/** What the rig can do, for Claude. */
function rigSummary(L: Kinelight) {
  const fx = L.show.fixtures.filter((f) => f.kind !== 'sfx');
  const can = (list: Fixture[], k: FxKind) => list.filter((f) => canDo(f, k)).length;
  return {
    lights: fx.length, selected: L.selection.length, bpm: Math.round(L.tempo.bpm),
    canDo: Object.fromEntries((['colour', 'panTilt', 'zoom', 'focus', 'iris', 'frost'] as FxKind[]).map((k) => [k, can(fx, k)])),
    groups: L.show.groups.map((g) => { const m = fx.filter((f) => g.fixtureIds.includes(f.id)); return { name: g.name, lights: m.length, colour: can(m, 'colour'), moves: can(m, 'panTilt'), zoom: can(m, 'zoom') }; }).filter((g) => g.lights),
    washes: fx.filter(isWash).length, goboLights: fx.filter(isGobo).length, gobosPerWheel: Math.max(0, ...fx.map((f) => { const i = caps(f).gobo[0]; return i == null ? 0 : (f.ranges?.[i] || []).filter((r) => r.t === 'slot' && !/open|white|empty/i.test(r.l)).length; })), goboSpinLights: fx.filter((f) => caps(f).goboRotation.length).length, prismLights: fx.filter((f) => caps(f).prism.length).length, use: [...(lookUse?.use || [])],
    targets: ['all', 'movers', 'colour', 'odd', 'even', 'left', 'right', 'group:<name>'],
  };
}

// ---- the offline generator: reads colours, mood, energy and movement out of the words
const PALETTES: { words: RegExp; name: string; c: [string, string, string?] }[] = [
  { words: /fire|flame|hell|anger|angry|lava|heat|burn/, name: 'Ember', c: ['#ff1a00', '#ff8a00', '#ffcc00'] },
  { words: /ocean|sea|water|wave|ice|cold|winter|frozen|aqua|underwater/, name: 'Tide', c: ['#0030ff', '#00c8ff', '#ffffff'] },
  { words: /night|midnight|moon|dark|moody|mysterious|noir/, name: 'Midnight', c: ['#1a00ff', '#7a00ff', '#00a0ff'] },
  { words: /love|romance|romantic|pink|valentine|soft|tender/, name: 'Blush', c: ['#ff3380', '#ff9ec4', '#ffcc8c'] },
  { words: /sunset|sunrise|gold|golden|warm|amber|summer|desert|sun/, name: 'Sunset', c: ['#ff9900', '#ff3a00', '#ffcc8c'] },
  { words: /forest|nature|green|jungle|toxic|acid|alien/, name: 'Canopy', c: ['#00ff40', '#00ffb0', '#b0ff00'] },
  { words: /club|neon|rave|edm|techno|house|disco|party|dance|drop/, name: 'Neon', c: ['#ff00ff', '#00ffff', '#7a00ff'] },
  { words: /jazz|smoky|lounge|blues|soul|cabaret/, name: 'Lounge', c: ['#ff7a20', '#7a00ff', '#ffcc8c'] },
  { words: /rock|metal|punk|grunge|hard/, name: 'Riot', c: ['#ff0000', '#ffffff', '#ff5a00'] },
  { words: /christmas|xmas|festive|holly/, name: 'Festive', c: ['#ff0000', '#00ff40', '#ffffff'] },
  { words: /halloween|spooky|horror|creepy|witch/, name: 'Haunt', c: ['#ff5a00', '#7a00ff', '#00ff40'] },
  { words: /royal|regal|purple|violet|majestic|dream/, name: 'Velvet', c: ['#7a00ff', '#ff00c8', '#ffcc8c'] },
  { words: /clean|white|stark|bright|corporate|crisp|pure/, name: 'Stark', c: ['#ffffff', '#a0d8ff', '#ffcc8c'] },
  { words: /red/, name: 'Crimson', c: ['#ff0000', '#ff0040', '#ff5a00'] },
  { words: /blue/, name: 'Cobalt', c: ['#0000ff', '#00a0ff', '#7a00ff'] },
  { words: /orange/, name: 'Tangerine', c: ['#ff5a00', '#ff9900', '#ff0040'] },
  { words: /yellow/, name: 'Citrus', c: ['#fff200', '#ff9900', '#ffffff'] },
  { words: /cyan|teal|turquoise/, name: 'Lagoon', c: ['#00ffff', '#0080ff', '#00ff80'] },
];
const HIGH = /high|energy|energetic|fast|hype|drop|banger|edm|rave|techno|rock|metal|punk|party|club|intense|explosive|crazy|wild|chorus|hits?|strobe/;
const LOW = /slow|calm|chill|ballad|gentle|soft|ambient|dream|intimate|acoustic|quiet|moody|sad|melancholy|tender|lullaby|piano/;
const MOVE = /sweep|search|move|moving|ballyhoo|circle|swirl|spin|fan|wave|chaos/;
function localLooks(prompt: string, n = 4): LookSpec[] {
  const t = prompt.toLowerCase();
  const found = PALETTES.filter((p) => p.words.test(t));
  const pals = found.length ? found : [...PALETTES].sort(() => Math.random() - 0.5).slice(0, 3);
  const energy = HIGH.test(t) ? 'high' : LOW.test(t) ? 'low' : 'mid';
  const beat = energy === 'high' ? 1 : energy === 'low' ? 8 : 2;
  const moveShape = /circle|swirl|spin/.test(t) ? 'circle' : /ballyhoo|chaos|wild/.test(t) ? 'ballyhoo' : 'figure8';
  const wantsMove = MOVE.test(t) || energy === 'high';
  const P = (i: number) => pals[i % pals.length];
  const looks: LookSpec[] = [];
  const pal0 = P(0), [a0, b0, c0 = b0] = pal0.c;
  // 1. Split: two colours across odd / even, a brightness shape on the beat.
  looks.push({ name: `${pal0.name} split`, vibe: `${energy === 'high' ? 'Punchy' : energy === 'low' ? 'Slow' : 'Steady'} two-colour stage`, parts: [
    { target: 'odd', colour: a0, level: 1, gobo: 1, goboSpin: 0, prism: false }, { target: 'even', colour: b0, level: 1, gobo: 2, goboSpin: 0, prism: false },
    { target: 'all', effects: [{ kind: 'intensity', shape: energy === 'high' ? 'wave:pulse' : 'wave:sine', beats: beat, size: energy === 'low' ? 0.45 : 0.8, spread: energy === 'high' ? 0 : 1, pattern: 'ltr' }] },
  ] });
  // 2. Movement: movers sweep in a third colour over a colour wash.
  const pal1 = P(1), [a1, b1, c1 = a1] = pal1.c;
  looks.push({ name: `${pal1.name} ${wantsMove ? 'sweep' : 'drift'}`, vibe: 'Movers carry the energy', parts: [
    { target: 'all', colour: a1, level: 0.9 },
    { target: 'all', gobo: 3, goboSpin: energy === 'high' ? 0.6 : 0.25, prism: true },
    { target: 'movers', colour: c1, level: 1, position: energy === 'high' ? 'audience' : 'fan', effects: [{ kind: 'panTilt', shape: moveShape, beats: energy === 'high' ? 4 : 16, size: energy === 'high' ? 0.6 : 0.35, spread: 1 }, { kind: 'zoom', shape: 'wave:sine', beats: 8, size: 0.4 }] },
    { target: 'all', effects: [{ kind: 'colour', shape: 'twoColor', colors: [a1, b1], beats: beat * 4, spread: 1, pattern: 'centre' }] },
  ] });
  // 3. Texture: a colour that rolls across the rig, slowly breathing.
  const pal2 = P(2), [a2, b2] = pal2.c;
  looks.push({ name: `${pal2.name} roll`, vibe: 'Colour rolling across the stage', parts: [
    { target: 'all', level: 1, gobo: 0, prism: true, effects: [{ kind: 'colour', shape: energy === 'high' ? 'colorChase' : 'twoColor', colors: [a2, b2], beats: energy === 'high' ? 1 : 4, spread: 1, pattern: 'ltr' }, { kind: 'intensity', shape: 'wave:sine', beats: beat * 2, size: 0.3, spread: 0.5 }] },
  ] });
  // 4. Accent: hits on the beat for high energy, otherwise a single colour breathing.
  looks.push(energy === 'high'
    ? { name: `${pal0.name} hits`, vibe: 'Every beat lands', parts: [{ target: 'all', colour: c0, level: 1, gobo: 0, prism: false, effects: [{ kind: 'intensity', shape: 'wave:pulse', beats: 1, spread: 0 }, { kind: 'zoom', shape: 'wave:pulse', beats: 1, size: 0.5 }] }, { target: 'movers', position: 'centre' }] }
    : { name: `${pal0.name} breath`, vibe: 'One colour, barely moving', parts: [{ target: 'all', colour: energy === 'low' ? a0 : c0, gobo: 4, goboSpin: 0.15, prism: true, effects: [{ kind: 'intensity', shape: 'wave:sine', beats: 16, size: 0.5, spread: 0 }] }, { target: 'movers', position: 'upstage' }] });
  return looks.slice(0, n);
}
const lookColors = (s: LookSpec) => { const c: string[] = []; for (const p of s.parts) { if (p.colour) c.push(p.colour); for (const e of p.effects || []) c.push(...(e.colors || []), ...(e.shape === 'rainbow' ? ['#ff0000', '#00ff00', '#0000ff'] : [])); } const u = [...new Set(c.map((x) => x.toLowerCase()))]; return u.length ? u.slice(0, 4) : ['#ffffff', '#888888']; };

/** Ask Claude (if there's a key) or the offline generator for looks, and add them to the top of the list. */
async function generate(L: Kinelight, prompt: string) {
  const words = prompt.trim() || 'surprise me';
  genLooks.set({ busy: true, error: '' });
  let specs: LookSpec[] = [], by: 'ai' | 'local' = 'local', error = '';
  if (genLooks.ai) {
    try {
      const r = await fetch(`${bridgeUrl()}/ai/looks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: words, rig: rigSummary(L), count: 6 }) });
      const d = (await r.json()) as { looks?: LookSpec[]; error?: string };
      if (r.ok && Array.isArray(d.looks) && d.looks.length) { specs = d.looks; by = 'ai'; }
      else error = `${d.error || 'Claude didn’t answer'} — made these offline instead`;
    } catch { error = 'Couldn’t reach Claude — made these offline instead'; }
  }
  if (!specs.length) specs = localLooks(words);
  const made: GenLook[] = specs.map((x) => ({ ...x, parts: Array.isArray(x.parts) ? x.parts : [], id: Math.random().toString(36).slice(2, 9), prompt: words, by, colors: lookColors(x) }));
  genLooks.set({ busy: false, error, list: [...made, ...genLooks.list].slice(0, 30) });
}

/** A fresh set of effects only: asks for one look and keeps just its effects. */
async function generateFx(L: Kinelight) {
  if (genLooks.busy) return;
  genLooks.set({ busy: true, error: '' });
  const moods = ['driving and punchy', 'slow and drifting', 'sparkling', 'big sweeping movement', 'pulsing on the beat', 'rolling waves of colour', 'tight and rhythmic', 'wide and dreamy'];
  const words = `Effects only, ${moods[Math.floor(Math.random() * moods.length)]}: three or four effects that work together (brightness, colour, movement, beam). No fixed colours, levels or positions.`;
  let spec: LookSpec | null = null, by = 'the built-in generator';
  if (genLooks.ai) {
    try {
      const r = await fetch(`${bridgeUrl()}/ai/looks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: words, rig: rigSummary(L), count: 1 }) });
      const d = (await r.json()) as { looks?: LookSpec[] };
      if (r.ok && Array.isArray(d.looks) && d.looks.length) { spec = d.looks[0]; by = 'Claude'; }
    } catch { /* made here instead */ }
  }
  if (!spec) { const made = localLooks(words + ' ' + ['energy', 'chill', 'move', 'party'][Math.floor(Math.random() * 4)]); spec = made[Math.floor(Math.random() * made.length)] || null; }
  genLooks.set({ busy: false });
  if (!spec || !(spec.parts || []).some((p) => p.effects?.length)) { L.notify('No effects came back — try again'); return; }
  applyLook(L, { ...spec, parts: (spec.parts || []).map((x) => ({ target: x.target, effects: x.effects })) }, new Set<LookAllow>(['effects', 'position']));
  L.notify(`New effects from ${by}${spec.name ? ` — “${spec.name}”` : ''}`);
}

/** Which of these lights a part means. */
function targetOf(L: Kinelight, t: string, pool: Fixture[]): Fixture[] {
  const key = (t || 'all').trim().toLowerCase();
  if (key === 'all') return pool;
  if (key === 'movers') return pool.filter((f) => caps(f).hasPosition);
  if (key === 'colour' || key === 'color') return pool.filter((f) => caps(f).hasColor);
  if (key === 'odd') return pool.filter((_, i) => i % 2 === 0);
  if (key === 'even') return pool.filter((_, i) => i % 2 === 1);
  if (key === 'left') return pool.slice(0, Math.ceil(pool.length / 2));
  if (key === 'right') return pool.slice(Math.floor(pool.length / 2));
  const name = key.replace(/^group:\s*/, '');
  const g = L.show.groups.find((x) => x.name.toLowerCase() === name) || L.show.groups.find((x) => x.name.toLowerCase().includes(name) || name.includes(x.name.toLowerCase()));
  return g ? pool.filter((f) => g.fixtureIds.includes(f.id)) : [];
}
const PATTERN_KEYS: PatternKey[] = ['together', 'ltr', 'rtl', 'centre', 'edges', 'oddEven', 'pairs', 'threes', 'random'];
/** Put a look on stage (in the busk): colours, levels and positions in the busk programmer, its effects running. */
function applyLook(L: Kinelight, spec: LookSpec, parts: Set<LookAllow> = lookParts?.parts || new Set<LookAllow>(['colour', 'beam', 'effects'])) {
  const sel = L.selectedFixtures.filter((f) => f.kind !== 'sfx');
  const base0 = (sel.length ? sel : L.show.fixtures.filter((f) => f.kind !== 'sfx')).filter(emitsLight);
  if (!base0.length) { L.notify('Patch some lights first'); return; }
  const lp = lookPool(base0), base = lp.list;
  const pool = stageOrder(L, base.map((f) => f.id)).map((id) => base.find((f) => f.id === id)!);
  const washIds = new Set(lp.wash.map((f) => f.id)), goboIds = new Set(lp.gobo.map((f) => f.id));
  const all = new Set(pool.map((f) => f.id));
  let prog = L.busk.prog; const effects: Effect[] = [];
  let lit = false, gobod = false;
  for (const part of spec.parts || []) {
    const fx = targetOf(L, part.target, pool); if (!fx.length) continue;
    if (parts.has('colour') && part.colour && /^#[0-9a-f]{6}$/i.test(part.colour)) prog = setColor(prog, fx.filter((f) => caps(f).hasColor), hexRgb(part.colour));
    if (parts.has('colour') && typeof part.level === 'number') { prog = setIntensity(prog, fx, Math.max(0, Math.min(1, part.level))); lit = lit || part.level > 0; }
    if (parts.has('position') && part.position) prog = aimPreset(L, prog, fx, part.position).prog;
    if (parts.has('beam')) {
      if (typeof part.gobo === 'number') { prog = setGoboSlot(prog, fx, part.gobo); gobod = true; }
      if (typeof part.goboSpin === 'number') prog = setGoboSpin(prog, fx, part.goboSpin);
      if (typeof part.prism === 'boolean') prog = setPrism(prog, fx, part.prism);
    }
    for (const e of part.effects || []) {
      if (!fxKinds.some((k) => k.key === e.kind) || !fxAllowed(e.kind as FxKind, parts)) continue;
      // Washes / gobos chosen: movement and beam on the gobo lights, colour and brightness on the washes.
      const want = MOVE_KINDS.includes(e.kind) ? goboIds : washIds;
      const narrowed = want.size ? fx.filter((f) => want.has(f.id)) : fx;
      const ids = (narrowed.length ? narrowed : fx).filter((f) => canDo(f, e.kind)).map((f) => f.id); if (!ids.length) continue;
      let n = makeFx(e.kind, e.shape, ids, { ...(e.beats ? { beats: e.beats } : {}), ...(typeof e.size === 'number' ? { size: e.size } : {}), ...(e.colors?.length === 2 ? { colors: [e.colors[0], e.colors[1]] as [string, string] } : {}) });
      if (e.pattern && PATTERN_KEYS.includes(e.pattern)) n = withPattern(n, e.pattern);
      if (typeof e.spread === 'number') n = { ...n, spread: e.pattern === 'together' ? 0 : Math.max(0, Math.min(1, e.spread)) };
      effects.push(n);
    }
  }
  // Lights the look didn't give a level to come up, so it can be seen.
  const dark = pool.filter((f) => getIntensity(f, prog) === 0);
  if (dark.length && !lit && parts.has('colour')) prog = setIntensity(prog, dark, 1);
  if (lp.gobo.length && parts.has('beam') && !gobod) prog = setGobos(prog, lp.gobo, spec.name.length * 7 + (spec.parts?.length || 0));
  L.busk.setProg(() => prog);
  // Effects switched off for looks: the ones that are running carry on untouched.
  // With Position off, movement effects you already have running stay; the rest are replaced by the look's own.
  if (parts.has('effects')) L.busk.setEffects((list) => placeFx(list.map((e) => (fxAllowed(kindOf(e), parts) ? { ...e, fixtureIds: e.fixtureIds.filter((x) => !all.has(x)) } : e)).filter((e) => e.fixtureIds.length), effects));
  L.busk.setMasters((m) => ({ ...m, layers: Object.fromEntries(Object.entries(m.layers).map(([k, v]) => [k, { ...v, on: true }])) as BuskMasters['layers'] }));
  if (!L.busk.on) L.notify(`“${spec.name}” is ready — press BUSK to bring it up`);
}

// ---------------------------------------------------------------- presets
export type BuskPreset = { id: string; name: string; prog: Programmer; effects: Effect[]; masters: BuskMasters };
const PKEY = 'kinelight-busk-presets';
class PresetStore {
  list: BuskPreset[] = [];
  version = 0;
  private listeners = new Set<() => void>();
  constructor() { try { const v = JSON.parse(localStorage.getItem(PKEY) || '[]'); if (Array.isArray(v)) this.list = v; } catch { /* ignore */ } }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  /** Presets are saved in the show (they used to be kept only in this browser, where a big show left no room for them). */
  save: ((list: BuskPreset[]) => void) | null = null;
  set(list: BuskPreset[]) { this.list = list; this.save?.(list); this.version++; this.listeners.forEach((f) => f()); }
  /** The show was loaded or changed: its presets are the ones to show. */
  fromShow(list: BuskPreset[] | undefined) { if (!list || list === this.list) return; this.list = list; this.version++; this.listeners.forEach((f) => f()); }
  /** Presets from before they were saved in the show (kept in this browser), to move across once. */
  old(): BuskPreset[] { try { const v = JSON.parse(localStorage.getItem(PKEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
}
export const buskPresets = typeof window === 'undefined' ? (null as unknown as PresetStore) : new PresetStore();

// ---------------------------------------------------------------- actions
/** Every busk action — the Mac page and the iPad both call these. */
export function buskActions(L: Kinelight) {
  const sel = () => L.selectedFixtures.filter((f) => f.kind !== 'sfx');
  const need = () => { const fx = sel(); if (!fx.length) L.notify('Select some lights first'); return fx; };
  const editLayer = (layer: BuskLayer, fn: (e: Effect) => Effect) => { const cur = layerFx(L, layer); if (cur) L.busk.setEffects((list) => list.map((e) => (e.id === cur.id ? fn(e) : e))); };
  const masters = (fn: (m: BuskMasters) => BuskMasters) => L.busk.setMasters(fn);
  const editFx = (id: number, fn: (e: Effect) => Effect) => L.busk.setEffects((list) => list.map((e) => (e.id === id ? fn(e) : e)));
  return {
    setOn: (on: boolean) => L.busk.setOn(on),
    setLevel: (v: number, done: boolean) => L.busk.setLevel(v, done),
    setFade: (s: number) => L.busk.setFade(s),
    /** Tap a group to add it to the selection, tap again to take it out (`only` = just this group). */
    selectGroup: (id: number, only = false) => { const g = L.show.groups.find((x) => x.id === id); if (!g) return; if (only) { L.select(g.fixtureIds, 'replace'); return; } const all = g.fixtureIds.length > 0 && g.fixtureIds.every((x) => L.selection.includes(x)); if (all) L.select(L.selection.filter((x) => !g.fixtureIds.includes(x)), 'replace'); else L.select(g.fixtureIds, 'add'); },
    // ---- Faders window: master faders for the groups you add. A master scales that group whatever is running
    // (cues, busk, effects), and it is saved in the show.
    groupMaster: (id: number, v: number) => L.setShow((sh) => ({ ...sh, groups: sh.groups.map((g) => (g.id === id ? { ...g, master: Math.max(0, Math.min(1, v)) } : g)) })),
    faderAdd: (id: number) => L.setShow((sh) => ((sh.buskFaders || []).includes(id) ? sh : { ...sh, buskFaders: [...(sh.buskFaders || []), id] })),
    faderRemove: (id: number) => L.setShow((sh) => ({ ...sh, buskFaders: (sh.buskFaders || []).filter((x) => x !== id) })),
    groupLevel: (id: number, v: number) => { const g = L.show.groups.find((x) => x.id === id); if (!g) return; const fx = L.show.fixtures.filter((f) => g.fixtureIds.includes(f.id) && f.kind !== 'sfx'); L.busk.setProg((p) => setIntensity(p, fx, Math.max(0, Math.min(1, v)))); },
    toggleLight: (id: number) => L.select([id], 'toggle'),
    selectLights: (ids: number[], add = false) => L.select(ids, add ? 'add' : 'replace'),
    selectAll: () => L.select(L.show.fixtures.filter((f) => f.kind !== 'sfx').map((f) => f.id)),
    selectNone: () => L.select([]),
    position: (id: string) => {
      const fx = need(); if (!fx.length) return;
      if (id.startsWith('p:')) { const p = (L.show.palettes || []).find((x) => String(x.id) === id.slice(2)); if (!p) return; const r = applyPalette(L.show, L.busk.prog, fx, p); L.busk.setProg(() => r.prog); return; }
      const r = aimPreset(L, L.busk.prog, fx, id);
      L.busk.setProg(() => r.prog);
      if (r.missed) L.notify(`${r.missed} light${r.missed > 1 ? 's' : ''} can't reach that spot`);
    },
    /** XY pad: pan / tilt of the selected movers (0..1 each). */
    panTilt: (x: number, y: number) => { const fx = sel().filter((f) => caps(f).hasPosition); if (fx.length) L.busk.setProg((p) => setPanTilt(p, fx, Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y)))); },
    colour: (hex: string) => { const fx = need(); if (!fx.length) return; L.busk.setProg((p) => { let n = setColor(p, fx, hexRgb(hex)); if (fx.every((f) => getIntensity(f, n) === 0)) n = setIntensity(n, fx, 1); return n; }); },
    beam: (attr: string, v: number) => {
      const fx = sel(); if (!fx.length) return;
      if (attr === 'intensity') { L.busk.setProg((p) => setIntensity(p, fx, v)); return; }
      L.busk.setProg((p) => editFixtures(p, fx, (f, vals) => fixtureRoles(f).forEach((r, i) => { if (r === attr) vals[i] = Math.round(v * 255); })));
    },
    // ---- effect layers
    /** Start an effect on the selected lights (replacing that layer's effect on them); tap the running one to stop it. */
    layerType: (layer: BuskLayer, type: EffectType) => {
      if (!layerTypes[layer]?.includes(type)) return;
      const cur = layerFx(L, layer);
      if (cur && cur.type === type) { L.busk.setEffects((list) => list.filter((e) => e.id !== cur.id)); return; }
      const ids = stageOrder(L, sel().map((f) => f.id));
      if (!ids.length) {
        // Nothing selected: change the layer's effect where it's running.
        if (cur) { L.busk.setEffects((list) => list.map((e) => (e.id === cur.id ? { ...e, type } : e))); return; }
        L.notify('Select some lights first'); return;
      }
      const keep = cur ? { speed: cur.speed, size: cur.size, spread: cur.spread, beats: cur.beats, direction: cur.direction, blocks: cur.blocks, wings: cur.wings, pattern: cur.pattern, seed: cur.seed, colors: cur.colors } : { beats: 1 };
      const fresh: Effect = { ...defaultEffect(type, ids), ...keep };
      if (layer === 'pan' && !cur) fresh.size = 0.5;
      L.busk.setEffects((list) => [...list.filter((e) => !(fxLayer(e) === layer && e.fixtureIds.some((id) => ids.includes(id)))), fresh]);
      if (!L.busk.masters.layers[layer].on) masters((m) => ({ ...m, layers: { ...m.layers, [layer]: { ...m.layers[layer], on: true } } }));
    },
    layerParam: (layer: BuskLayer, key: LayerParam, v: number) => {
      v = Math.max(0, Math.min(1, v));
      if (key === 'level') { masters((m) => setMaster(m, layer, v)); return; }
      editLayer(layer, (e) => {
        if (key === 'speed') return e.beats ? { ...e, beats: beatChoices.reduce((a, b) => (Math.abs(Math.log2(b) - Math.log2(0.25 * Math.pow(32, 1 - v))) < Math.abs(Math.log2(a) - Math.log2(0.25 * Math.pow(32, 1 - v))) ? b : a)) } : { ...e, speed: Math.round(0.05 * Math.pow(80, v) * 100) / 100 };
        if (key === 'size') return { ...e, size: v };
        return { ...e, spread: v };
      });
    },
    layerBeats: (layer: BuskLayer, b: number | null) => editLayer(layer, (e) => ({ ...e, beats: b, ...(b == null && e.beats ? { speed: Math.round((L.tempo.bpm / 60 / e.beats) * 100) / 100 } : {}) })),
    layerPattern: (layer: BuskLayer, k: PatternKey) => editLayer(layer, (e) => withPattern(e, k)),
    layerSpread: (layer: BuskLayer, v: number) => editLayer(layer, (e) => ({ ...e, spread: Math.max(0, Math.min(1, v)) })),
    layerColor: (layer: BuskLayer, slot: 0 | 1, hex: string) => editLayer(layer, (e) => { const c: [string, string] = [...(e.colors || ['#ff0040', '#0040ff'])] as [string, string]; c[slot] = hex; return { ...e, colors: c }; }),
    layerOn: (layer: BuskLayer, on: boolean) => masters((m) => ({ ...m, layers: { ...m.layers, [layer]: { ...m.layers[layer], on } } })),
    layerStop: (layer: BuskLayer) => { const ids = new Set(sel().map((f) => f.id)); L.busk.setEffects((list) => list.filter((e) => fxLayer(e) !== layer || (ids.size > 0 && !e.fixtureIds.some((id) => ids.has(id))))); },
    // ---- effects list (the Effects window): add one, change it, remove it
    /** Add an effect on the selected lights that can do it. */
    fxAdd: (kind: FxKind, shape: string) => {
      const fx = need(); if (!fx.length) return null;
      const ids = stageOrder(L, fx.filter((f) => canDo(f, kind)).map((f) => f.id));
      if (!ids.length) { L.notify(`None of the selected lights have ${kindLabel[kind]?.toLowerCase() || kind}`); return null; }
      const e = makeFx(kind, shape, ids);
      L.busk.setEffects((list) => placeFx(list, [e]));
      const ly = fxLayer(e); if (!L.busk.masters.layers[ly].on) masters((m) => ({ ...m, layers: { ...m.layers, [ly]: { ...m.layers[ly], on: true } } }));
      if (fx.every((f) => getIntensity(f, L.busk.prog) === 0)) L.busk.setProg((p) => setIntensity(p, fx, 1));
      return e.id;
    },
    /** One-tap effect on the selection (every light if nothing's selected); tap again to stop it. */
    fxQuick: (kind: FxKind, shape: string, beats?: number) => {
      const pool = sel().length ? sel() : L.show.fixtures.filter((f) => f.kind !== 'sfx');
      const ids = stageOrder(L, pool.filter((f) => canDo(f, kind)).map((f) => f.id));
      if (!ids.length) { L.notify(`None of these lights have ${kindLabel[kind]?.toLowerCase() || kind}`); return; }
      const same = L.busk.effects.find((e) => kindOf(e) === kind && shapeOf(e) === shape && e.fixtureIds.length === ids.length && ids.every((x) => e.fixtureIds.includes(x)));
      if (same) { L.busk.setEffects((list) => list.filter((e) => e.id !== same.id)); return; }
      const e = makeFx(kind, shape, ids, beats ? { beats } : {});
      L.busk.setEffects((list) => placeFx(list, [e]));
      const ly = fxLayer(e); if (!L.busk.masters.layers[ly].on) masters((m) => ({ ...m, layers: { ...m.layers, [ly]: { ...m.layers[ly], on: true } } }));
    },
    fxShape: (id: number, shape: string) => editFx(id, (e) => { const k = kindOf(e); const n = makeFx(k, shape, e.fixtureIds); return { ...e, type: n.type, attr: n.attr, shape: n.shape }; }),
    fxBeats: (id: number, b: number | null) => editFx(id, (e) => ({ ...e, beats: b, ...(b == null && e.beats ? { speed: Math.round((L.tempo.bpm / 60 / e.beats) * 100) / 100 } : {}) })),
    fxSize: (id: number, v: number) => editFx(id, (e) => ({ ...e, size: Math.max(0, Math.min(1, v)) })),
    fxSpread: (id: number, v: number) => editFx(id, (e) => ({ ...e, spread: Math.max(0, Math.min(1, v)) })),
    fxPattern: (id: number, k: PatternKey) => editFx(id, (e) => withPattern(e, k)),
    fxColor: (id: number, slot: 0 | 1, hex: string) => editFx(id, (e) => { const c: [string, string] = [...(e.colors || ['#ff0040', '#0040ff'])] as [string, string]; c[slot] = hex; return { ...e, colors: c }; }),
    fxOff: (id: number, off: boolean) => editFx(id, (e) => ({ ...e, off })),
    /** Move an effect onto the lights selected now. */
    fxRetarget: (id: number) => {
      const cur = L.busk.effects.find((e) => e.id === id); if (!cur) return;
      const ids = stageOrder(L, sel().filter((f) => canDo(f, kindOf(cur))).map((f) => f.id));
      if (!ids.length) { L.notify('Select lights that can do this first'); return; }
      L.busk.setEffects((list) => placeFx(list.filter((e) => e.id !== id), [{ ...cur, fixtureIds: ids }]));
    },
    fxRemove: (id: number) => L.busk.setEffects((list) => list.filter((e) => e.id !== id)),
    /** An instant look on the selected lights (or every light, if none are selected). */
    idea: (id: string) => {
      const base = sel().length ? sel() : L.show.fixtures.filter((f) => f.kind !== 'sfx');
      if (!base.length) { L.notify('Patch some lights first'); return; }
      const lp = lookPool(base), pool = lp.list;
      const ordered = stageOrder(L, pool.map((f) => f.id)).map((x) => pool.find((f) => f.id === x)!);
      const { effects, colour } = ideaFx(id, ordered, lp.wash.length || lp.gobo.length ? lp : undefined);
      const goboSeed = Math.floor(Math.random() * 1000);
      if (!effects.length) { L.notify('Your lights can’t do that one'); return; }
      const all = new Set(ordered.map((f) => f.id));
      L.busk.setEffects((list) => [...list.map((e) => ({ ...e, fixtureIds: e.fixtureIds.filter((x) => !all.has(x)) })).filter((e) => e.fixtureIds.length), ...effects]);
      L.busk.setProg((p) => { let n = p; if (colour) n = setColor(n, ordered.filter((f) => caps(f).hasColor && !effects.some((e) => kindOf(e) === 'colour' && e.fixtureIds.includes(f.id))), hexRgb(colour)); const dark = ordered.filter((f) => getIntensity(f, n) === 0); if (dark.length) n = setIntensity(n, dark, 1); if (lp.gobo.length) n = setGobos(n, lp.gobo, goboSeed); return n; });
      masters((m) => ({ ...m, layers: Object.fromEntries(Object.entries(m.layers).map(([k, v]) => [k, { ...v, on: true }])) as BuskMasters['layers'] }));
      if (!L.busk.on) L.notify(`${ideas.find((x) => x.id === id)?.name || 'Look'} ready — bring up the Busk fader to see it`);
    },
    lookUse: (k: string) => { if (k === 'wash' || k === 'gobo') lookUse.toggle(k); },
    lookPart: (k: string) => { if (lookAllowNames.some((p) => p[0] === k)) lookParts.toggle(k as LookAllow); },
    /** Effects window › AI: a fresh set of effects for the selected lights (or every light), from Claude when AI is on. Colours, levels and positions are left alone. */
    fxAi: () => { void generateFx(L); },
    // ---- generated looks
    generate: (prompt: string) => { void generate(L, String(prompt || '')); },
    genApply: (id: string) => { const g = genLooks.list.find((x) => x.id === id); if (g) applyLook(L, g); },
    genSave: (id: string) => {
      const g = genLooks.list.find((x) => x.id === id); if (!g) return;
      applyLook(L, g);
      // Saved once the busk has the look in it.
      setTimeout(() => { buskPresets.set([...buskPresets.list.filter((p) => p.name !== g.name), { id: Math.random().toString(36).slice(2, 8), name: g.name, prog: L.busk.prog, effects: L.busk.effects, masters: L.busk.masters }]); L.notify(`“${g.name}” saved to Busk presets`); }, 120);
    },
    genRemove: (id: string) => genLooks.set({ list: genLooks.list.filter((x) => x.id !== id) }),
    // ---- giving lights back, and putting the selection somewhere
    /** Give the selected lights back to the cues (their busk colours, positions and effects are dropped). */
    release: () => {
      const ids = new Set(sel().map((f) => f.id)); if (!ids.size) { L.notify('Select the lights to give back to the cues'); return; }
      L.busk.setEffects((list) => list.map((e) => ({ ...e, fixtureIds: e.fixtureIds.filter((id) => !ids.has(id)) })).filter((e) => e.fixtureIds.length));
      L.busk.setProg((p) => { const levels = { ...p.levels }, vdim = { ...p.vdim }; ids.forEach((id) => { delete levels[id]; delete vdim[id]; }); return { ...p, levels, vdim }; });
      L.notify(`${ids.size} light${ids.size > 1 ? 's' : ''} back on the cues`);
    },
    setTouch: (m: string) => { if (m === 'lights' || m === 'stage' || m === 'off') L.busk.setTouch(m); },
    newGroup: (name?: string) => {
      const ids = sel().map((f) => f.id); if (!ids.length) { L.notify('Select some lights first'); return; }
      const n = (name || '').trim() || `Group ${L.show.groups.length + 1}`, colours = ['#a3e635', '#38bdf8', '#f472b6', '#fbbf24', '#a78bfa', '#fb923c', '#22d3ee', '#f87171'];
      L.setShow((s) => ({ ...s, groups: [...s.groups, { id: Date.now(), name: n, color: colours[s.groups.length % colours.length], fixtureIds: ids, master: 1 }] }));
      L.notify(`New group “${n}” with ${ids.length} light${ids.length > 1 ? 's' : ''}`);
    },
    addToGroup: (id: number) => {
      const ids = sel().map((f) => f.id), g = L.show.groups.find((x) => x.id === id); if (!ids.length || !g) return;
      const add = ids.filter((x) => !g.fixtureIds.includes(x));
      L.setShow((s) => ({ ...s, groups: s.groups.map((x) => (x.id === id ? { ...x, fixtureIds: [...x.fixtureIds, ...add] } : x)) }));
      L.notify(add.length ? `Added ${add.length} light${add.length > 1 ? 's' : ''} to ${g.name}` : `They're already in ${g.name}`);
    },
    removeFromGroup: (id: number) => {
      const ids = new Set(sel().map((f) => f.id)), g = L.show.groups.find((x) => x.id === id); if (!ids.size || !g) return;
      L.setShow((s) => ({ ...s, groups: s.groups.map((x) => (x.id === id ? { ...x, fixtureIds: x.fixtureIds.filter((f) => !ids.has(f)) } : x)) }));
      L.notify(`Taken out of ${g.name}`);
    },
    /** Put the selected lights into a running busk effect (they leave any effect of the same kind they were in). */
    addToFx: (id: number) => {
      const cur = L.busk.effects.find((e) => e.id === id); if (!cur) return;
      const k = kindOf(cur), fx = sel().filter((f) => canDo(f, k)), add = new Set(fx.map((f) => f.id));
      if (!add.size) { L.notify(`None of the selected lights can do ${kindLabel[k]?.toLowerCase() || 'that'}`); return; }
      L.busk.setEffects((list) => list.map((e) => (e.id === id ? { ...e, fixtureIds: stageOrder(L, [...new Set([...e.fixtureIds, ...add])]) } : clashes(kindOf(e), k) ? { ...e, fixtureIds: e.fixtureIds.filter((x) => !add.has(x)) } : e)).filter((e) => e.fixtureIds.length));
      L.notify(`Added ${add.size} light${add.size > 1 ? 's' : ''} to ${shapeLabel(k, shapeOf(cur))} (${kindLabel[k]})`);
    },
    // ---- masters
    master: (k: MasterKey, v: number) => masters((m) => setMaster(m, k, v)),
    masterReset: (k?: MasterKey) => masters((m) => (k ? setMaster(m, k, masterDefault(k)) : defaultMasters())),
    fxStop: () => L.busk.setEffects(() => []),
    clear: () => { L.busk.setProg(() => ({ levels: {}, vdim: {} })); L.busk.setEffects(() => []); L.busk.setMasters(() => defaultMasters()); },
    // ---- presets
    presetSave: (name?: string) => {
      const n = (name || '').trim() || `Preset ${buskPresets.list.length + 1}`;
      buskPresets.set([...buskPresets.list.filter((p) => p.name !== n), { id: Math.random().toString(36).slice(2, 8), name: n, prog: L.busk.prog, effects: L.busk.effects, masters: L.busk.masters }]);
      L.notify(`Busk preset “${n}” saved`);
    },
    presetRecall: (id: string) => { const p = buskPresets.list.find((x) => x.id === id); if (!p) return; L.busk.setProg(() => p.prog); L.busk.setEffects(() => p.effects.map((e) => ({ ...e }))); L.busk.setMasters(() => ({ ...defaultMasters(), ...p.masters })); },
    presetDelete: (id: string) => buskPresets.set(buskPresets.list.filter((x) => x.id !== id)),
    aim: (x: number, z: number) => aimAtFloor(L, Number(x) || 0, Number(z) || 0),
    look: (id: number) => L.fireLook(id),
    bpm: (v: number) => L.setBpm(v),
    tap: () => L.tap(),
  };
}
export type BuskActions = ReturnType<typeof buskActions>;
/** Action names the iPad may call. */
export const remoteBuskActions = ['setOn', 'setLevel', 'setFade', 'selectGroup', 'groupLevel', 'toggleLight', 'selectLights', 'selectAll', 'selectNone', 'position', 'panTilt', 'colour', 'beam', 'layerType', 'layerParam', 'layerBeats', 'layerPattern', 'layerSpread', 'layerColor', 'layerOn', 'layerStop', 'master', 'masterReset', 'fxStop', 'clear', 'presetSave', 'presetRecall', 'look', 'bpm', 'tap', 'aim', 'fxAdd', 'fxShape', 'fxBeats', 'fxSize', 'fxSpread', 'fxPattern', 'fxColor', 'fxOff', 'fxRetarget', 'fxRemove', 'idea', 'generate', 'genApply', 'genSave', 'genRemove', 'release', 'setTouch', 'newGroup', 'addToGroup', 'removeFromGroup', 'addToFx', 'lookUse', 'fxQuick', 'groupMaster', 'faderAdd', 'faderRemove'];

// ---------------------------------------------------------------- iPad
/** Everything the iPad needs to draw the busk page (and the Mac page's own read-outs). */
export function buskSnapshot(L: Kinelight) {
  const first = L.selectedFixtures.find((f) => f.kind !== 'sfx');
  const roleVal = (r: Role) => { if (!first) return 0; const i = fixtureRoles(first).indexOf(r); const v = L.busk.prog.levels[first.id]; return i >= 0 && v ? v[i] / 255 : 0; };
  const M = L.busk.masters;
  const mover = L.selectedFixtures.find((f) => caps(f).hasPosition);
  const layers = Object.fromEntries((['pulse', 'chase', 'colour', 'pan'] as BuskLayer[]).map((k) => {
    const e = layerFx(L, k);
    return [k, {
      on: M.layers[k].on, running: L.busk.effects.filter((x) => fxLayer(x) === k).length,
      fx: e ? { type: e.type, beats: e.beats ?? null, pattern: patternOf(e), colors: e.colors || ['#ff0040', '#0040ff'], count: e.fixtureIds.length } : null,
      params: Object.fromEntries(layerParams.map((p) => [p.key, paramValue(M, k, e, p.key)])),
      preview: previewOf(e, M, L.tempo.bpm),
    }];
  }));
  const groupLevel = (ids: number[]) => { const f = L.show.fixtures.find((x) => ids.includes(x.id) && x.kind !== 'sfx'); return f ? getIntensity(f, L.busk.prog) : 0; };
  return {
    level: L.engine.buskLevel, on: L.busk.on, fade: L.busk.fade,
    layout: buskLayout?.wins || defaultWins(), layoutName: buskLayout?.data.current || 'Show', grid: GRID,
    selected: L.selection,
    lights: L.show.fixtures.filter((f) => f.kind !== 'sfx').sort((a, b) => a.fid - b.fid).map((f) => ({ id: f.id, fid: f.fid, name: f.name, col: rgbToHex(getColor(f, L.busk.prog)), busked: !!L.busk.prog.levels[f.id] })),
    // Busk shows only the built-in positions (saved position palettes are not listed here).
    positions: builtInPositions,
    panTilt: mover ? getPanTilt(mover, L.busk.prog) : null,
    beam: Object.fromEntries(beamAttrs.map((b) => [b.attr, b.attr === 'intensity' ? (first ? getIntensity(first, L.busk.prog) : 0) : roleVal(b.attr as Role)])),
    beamList: beamAttrs.filter((b) => b.attr === 'intensity' || L.selectedFixtures.some((f) => fixtureRoles(f).includes(b.attr as Role))).map((b) => ({ attr: b.attr, label: b.label })),
    groups: L.show.groups.map((g) => ({ id: g.id, name: g.name, color: g.color, ids: g.fixtureIds, level: groupLevel(g.fixtureIds) })),
    faders: (L.show.buskFaders || []).map((id) => L.show.groups.find((g) => g.id === id)).filter((g): g is NonNullable<typeof g> => !!g).map((g) => ({ id: g.id, name: g.name, color: g.color, master: g.master ?? 1 })),
    masters: Object.fromEntries(masterFaders.map((m) => [m.key, masterValue(M, m.key)])),
    layerOn: Object.fromEntries((['pulse', 'chase', 'colour', 'pan'] as BuskLayer[]).map((k) => [k, M.layers[k].on])),
    layers,
    presets: (buskPresets?.list || []).map((p) => ({ id: p.id, name: p.name })),
    fxCount: L.busk.effects.length,
    touch: L.busk.touch, taken: L.busk.taken,
    lookParts: [...(lookParts?.parts || [])], lookUse: [...(lookUse?.use || [])], rigKinds: { wash: L.show.fixtures.filter((f) => f.kind !== 'sfx' && isWash(f)).length, gobo: L.show.fixtures.filter((f) => f.kind !== 'sfx' && isGobo(f)).length },
    owned: new Set([...Object.keys(L.busk.prog.levels).map(Number), ...L.busk.effects.flatMap((e) => e.fixtureIds)]).size,
    selNames: L.selectedFixtures.slice(0, 3).map((f) => f.name),
    selGroups: L.show.groups.filter((g) => g.fixtureIds.length && g.fixtureIds.every((id) => L.selection.includes(id))).map((g) => g.name),
    // the Effects window: every busk effect, newest last, and what Add effect can offer the selection
    quick: L.busk.effects.map((e) => `${kindOf(e)}|${shapeOf(e)}|${e.fixtureIds.length}`),
    effects: L.busk.effects.map((e) => {
      const k = kindOf(e), sh = shapeOf(e);
      return {
        id: e.id, kind: k, kindLabel: kindLabel[k], shape: sh, shapeLabel: shapeLabel(k, sh), count: e.fixtureIds.length, off: !!e.off,
        beats: e.beats ?? null, speed: e.speed, size: e.size, spread: e.spread, pattern: patternOf(e), colors: e.colors || ['#ff0040', '#0040ff'],
        mine: L.selection.some((id) => e.fixtureIds.includes(id)), wave: wavePath(e),
        preview: previewOf(e, M, L.tempo.bpm),
      };
    }),
    kinds: fxKinds.map((k) => ({ key: k.key, label: k.label, hint: k.hint, shapes: k.shapes.map(([key, t]) => [key, t, shapePath(key)] as [string, string, string]), can: L.selectedFixtures.filter((f) => f.kind !== 'sfx' && canDo(f, k.key)).length })),
    ideas,
    gen: { list: (genLooks?.list || []).map((g) => ({ id: g.id, name: g.name, vibe: g.vibe || '', colors: g.colors, by: g.by, prompt: g.prompt })), busy: !!genLooks?.busy, error: genLooks?.error || '', ai: !!genLooks?.ai },
    // constants, so the iPad page never goes out of step with the Mac
    colours: buskColours, patterns, layerTypes, fxNames, beats: beatChoices, masterFaders, layerParams, titles: winTitles,
  };
}

// ---------------------------------------------------------------- stage plan (Busk page, iPad and phone)
let reachCache = { key: '', cells: '' };
let lastAim: { x: number; z: number } | null = null;
/**
 * The stage from above, as seen from the audience (stage left on the right): every light with a position, which are
 * selected, and — for the selected moving lights — where on the floor they can point (`reach`: one character a cell,
 * 2 = every selected light reaches, 1 = some do, 0 = none).
 */
export function stagePlan(L: Kinelight) {
  const { width: W, depth: D, apronDepth = 0 } = L.show.stage;
  const placed = L.show.fixtures.filter((f) => f.position && f.kind !== 'sfx').map((f) => ({ f, p: fixturePosition(f, L.show) }));
  // The trusses (as lines from end to end) and the apron, so the plan shows what's there.
  const trusses = (L.show.trusses || []).map((t) => { const a = ((t.angle || 0) * Math.PI) / 180, dx = (Math.cos(a) * t.length) / 2, dz = (Math.sin(a) * t.length) / 2; return { name: t.name, x1: t.x - dx, z1: t.z + dz, x2: t.x + dx, z2: t.z - dz }; });
  const apronW = L.show.stage.apronWidth || W;
  const tx = trusses.flatMap((t) => [t.x1, t.x2]), tz = trusses.flatMap((t) => [t.z1, t.z2]);
  const x0 = Math.min(-W / 2, -apronW / 2, ...tx, ...placed.map((o) => o.p.x)) - 0.6, x1 = Math.max(W / 2, apronW / 2, ...tx, ...placed.map((o) => o.p.x)) + 0.6;
  const z0 = Math.min(-D, ...tz, ...placed.map((o) => o.p.z)) - 0.6, z1 = Math.max(apronDepth, ...tz, ...placed.map((o) => o.p.z), 0) + 0.8;
  // Each light's group colour (its first group) for the ring round it.
  const groupCol = new Map<number, string>(); for (const g of L.show.groups) for (const id of g.fixtureIds) if (!groupCol.has(id)) groupCol.set(id, g.color);
  const sel = new Set(L.selection);
  const movers = placed.filter((o) => sel.has(o.f.id) && caps(o.f).hasPosition);
  const COLS = 28, ROWS = Math.max(8, Math.min(24, Math.round((COLS * (z1 - z0)) / (x1 - x0))));
  const key = `${movers.map((o) => `${o.f.id}:${o.p.x.toFixed(2)},${o.p.y.toFixed(2)},${o.p.z.toFixed(2)}`).join('|')}|${x0}|${x1}|${z0}|${z1}`;
  if (key !== reachCache.key) {
    let cells = '';
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const t = { x: x0 + ((c + 0.5) / COLS) * (x1 - x0), y: 0, z: z0 + ((r + 0.5) / ROWS) * (z1 - z0) };
      const n = movers.filter((o) => aimAt(o.f, o.p, t, 0.5)).length;
      cells += !movers.length || !n ? '0' : n === movers.length ? '2' : '1';
    }
    reachCache = { key, cells };
  }
  return {
    W, D, apron: apronDepth, apronW, trusses, x0, x1, z0, z1, cols: COLS, rows: ROWS, reach: movers.length ? reachCache.cells : '',
    lights: placed.map(({ f, p }) => ({ id: f.id, fid: f.fid, name: f.name, x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, mover: caps(f).hasPosition, col: rgbToHex(getColor(f, L.busk.on ? L.busk.prog : L.prog)), gcol: groupCol.get(f.id) || null })),
    selected: L.selection, movers: movers.length, aim: lastAim,
  };
}
/**
 * Point the selected moving lights at a spot on the floor (stage metres) — in the busk programmer, or (`into: 'live'`)
 * in whichever is on stage: the busk while busking, otherwise the normal programmer.
 */
export function aimAtFloor(L: Kinelight, x: number, z: number, into: 'busk' | 'live' = 'busk') {
  const fx = L.selectedFixtures.filter((f) => f.kind !== 'sfx' && caps(f).hasPosition);
  if (!fx.length) { L.notify('Select some moving lights first'); return; }
  const busk = into === 'busk' || L.busk.on;
  const r = aimSelection(L.show, busk ? L.busk.prog : L.prog, fx, () => ({ x, y: 0, z }));
  if (busk) L.busk.setProg(() => r.prog); else L.setProg(() => r.prog);
  lastAim = { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
  if (r.missed) L.notify(`${r.missed} light${r.missed > 1 ? 's' : ''} can't reach that spot`);
}

// ---------------------------------------------------------------- taking lights from the cues
/**
 * A light busked for the first time starts from what the cues are giving it now, so only what you touched changes:
 * channels the busk change set keep their busk value, the rest come from the cues. A light the cues have dark is
 * brought up (unless the change set its dimmer), so you can see what you're doing. `ids` adds lights that only got
 * an effect (no busk values yet).
 */
export function takeOver(prev: Programmer, next: Programmer, fixtures: Fixture[], live: Programmer, ids: number[] = []): Programmer {
  const levels = { ...next.levels }, vdim = { ...next.vdim };
  const fresh = new Set([...Object.keys(next.levels).map(Number).filter((id) => !prev.levels[id]), ...ids.filter((id) => !next.levels[id])]);
  if (!fresh.size) return next;
  const lift: Fixture[] = [];
  for (const id of fresh) {
    const f = fixtures.find((x) => x.id === id); if (!f || f.kind === 'sfx') continue;
    const def = baseValues(f, prev), mine = next.levels[id] || def, cue = baseValues(f, live);
    const merged = mine.map((v, i) => (v !== def[i] ? v : cue[i] ?? v));
    levels[id] = merged;
    if (next.vdim[id] == null) vdim[id] = vdimOf(f, live);
    const c = caps(f), setDim = c.intensity.some((i) => mine[i] !== def[i]) || next.vdim[id] != null;
    if (!setDim && getIntensity(f, { levels: { [id]: merged }, vdim }) === 0) lift.push(f);
  }
  let out: Programmer = { ...next, levels, vdim };
  if (lift.length) out = setIntensity(out, lift, 1);
  return out;
}
