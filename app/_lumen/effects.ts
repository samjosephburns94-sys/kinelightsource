import { caps, fixtureRoles as fixtureRolesOf, hexToRgb, hsvToRgb } from './roles';
import type { BuskLayer, BuskMasters, Effect, EffectCategory, EffectType, Fixture, Role, Tempo, WaveAttr, WaveShape } from './types';

export const effectCatalog: Record<EffectCategory, { label: string; types: [EffectType, string, string][] }> = {
  dimmer: { label: 'Dimmer', types: [['pulse', 'Pulse', 'Smooth breathing up and down'], ['chase', 'Chase', 'One at a time, stepping along'], ['strobe', 'Strobe', 'Sharp flashes'], ['ramp', 'Ramp', 'Snap on, fade out (sawtooth)'], ['flicker', 'Flicker', 'Random sparkle'], ['bounce', 'Bounce', 'Chase there and back'], ['randomStep', 'Random step', 'One light at a time, at random'], ['build', 'Build', 'Lights add up one by one']] },
  color: { label: 'Colour', types: [['rainbow', 'Rainbow', 'Cycle through every hue'], ['twoColor', 'Two colour chase', 'Fade between colour A and colour B'], ['colorChase', 'Two colour step', 'Snap between colour A and colour B']] },
  position: { label: 'Pan / tilt', types: [['circle', 'Circle', 'Circle around the current spot'], ['figure8', 'Figure 8', 'Sideways figure of eight'], ['panSweep', 'Pan sweep', 'Side to side'], ['tiltSweep', 'Tilt nod', 'Up and down'], ['ballyhoo', 'Ballyhoo', 'Random-looking sweeps']] },
};

/** An effect's category, looking at what a wave moves. */
export function fxCategory(e: Pick<Effect, 'type' | 'attr'>): EffectCategory {
  if (e.type === 'wave') return e.attr === 'intensity' || !e.attr ? 'dimmer' : 'position';
  return categoryOf(e.type);
}
/** An effect's busk layer (which master fader it sits under), looking at what a wave moves. */
export function fxLayer(e: Pick<Effect, 'type' | 'attr'>): BuskLayer {
  if (e.type === 'wave') return e.attr === 'intensity' || !e.attr ? 'pulse' : 'pan';
  return layerOf(e.type);
}

/** One cycle of a wave shape: 0..1 at `cycle` (in cycles). `seed` keeps random shapes different per light. */
export function waveValue(shape: WaveShape | undefined, cycle: number, seed = 0): number {
  const f = cycle - Math.floor(cycle);
  switch (shape) {
    case 'pulse': return Math.pow(1 - f, 3);
    case 'square': return f < 0.5 ? 1 : 0;
    case 'saw': return f;
    case 'triangle': return 1 - Math.abs(2 * f - 1);
    case 'random': {
      // Smoothly between random levels, one new level a cycle.
      const k = Math.floor(cycle), a = frac(Math.sin((k + seed * 13.1) * 127.1) * 43758.5453), b = frac(Math.sin((k + 1 + seed * 13.1) * 127.1) * 43758.5453);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * f);
      return a + (b - a) * e;
    }
    default: return 0.5 - 0.5 * Math.cos(2 * Math.PI * cycle);
  }
}
/** The channel role a wave attribute drives (pan / tilt are handled with their fine channels). */
const waveRole: Record<WaveAttr, Role> = { intensity: 'intensity', pan: 'pan', tilt: 'tilt', zoom: 'zoom', focus: 'focus', iris: 'iris', frost: 'frost', goboRotation: 'goboRotation', channel: 'generic' };

export function categoryOf(type: EffectType): EffectCategory {
  for (const [cat, def] of Object.entries(effectCatalog) as [EffectCategory, (typeof effectCatalog)[EffectCategory]][]) if (def.types.some((t) => t[0] === type)) return cat;
  return 'dimmer';
}

export const beatChoices: [number, string][] = [[0.25, '¼'], [0.5, '½'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16']];

export function defaultEffect(type: EffectType, fixtureIds: number[]): Effect {
  const cat = categoryOf(type);
  return {
    id: Date.now() + Math.floor(Math.random() * 1000), type, fixtureIds,
    speed: type === 'strobe' ? 4 : cat === 'color' ? 0.15 : cat === 'position' ? 0.25 : 0.6,
    size: cat === 'position' ? 0.5 : 1, spread: type === 'strobe' || type === 'flicker' ? 0 : 1,
    blocks: 1, wings: 1, beats: null, direction: 1, colors: ['#ff0040', '#0040ff'],
  };
}

const frac = (x: number) => x - Math.floor(x);
const hash = (a: number, b: number) => frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);

/** Busk layers: which effects belong to which. */
export const layerTypes: Record<BuskLayer, EffectType[]> = {
  pulse: ['pulse', 'ramp', 'strobe', 'flicker'],
  chase: ['chase', 'bounce', 'randomStep', 'build'],
  colour: ['rainbow', 'twoColor', 'colorChase', 'colorFlicker'],
  pan: ['circle', 'figure8', 'panSweep', 'tiltSweep', 'ballyhoo'],
};
export function layerOf(type: EffectType): BuskLayer {
  if (type === 'wave') return 'pulse';
  for (const k of Object.keys(layerTypes) as BuskLayer[]) if (layerTypes[k].includes(type)) return k;
  return 'pulse';
}
export const defaultMasters = (): BuskMasters => ({ fx: 1, size: 1, spread: 1, speed: 1, dim: 1, layers: { pulse: { level: 1, on: true }, chase: { level: 1, on: true }, colour: { level: 1, on: true }, pan: { level: 1, on: true } } });

/**
 * Phase offset (in cycles) for the i-th of n fixtures, honouring groups (blocks), the pattern (straight across with
 * wings, centre out, outside in, odd / even, random) and direction. `pos` is the light's step (0..slots-1).
 */
export function phaseOf(fx: Effect, i: number, n: number): { phase: number; slots: number; pos: number } {
  const blocks = Math.max(1, fx.blocks || 1);
  const bi = Math.floor(i / blocks), bn = Math.ceil(n / blocks);
  const pat = fx.pattern || 'linear';
  let pos: number, len: number;
  if (pat === 'centre' || pat === 'edges') {
    len = Math.ceil(bn / 2);
    pos = Math.min(len - 1, Math.floor(Math.abs(bi - (bn - 1) / 2)));
    if (pat === 'edges') pos = len - 1 - pos;
  } else if (pat === 'oddEven') { len = Math.min(2, bn); pos = bi % 2; }
  else if (pat === 'random') {
    len = bn; const key = (k: number) => hash(k + 1, (fx.seed || 1) * 7.13);
    const mine = key(bi); pos = 0; for (let k = 0; k < bn; k++) if (key(k) < mine || (key(k) === mine && k < bi)) pos++;
  } else {
    const wings = Math.max(1, fx.wings || 1);
    len = Math.ceil(bn / wings);
    const seg = Math.floor(bi / len);
    pos = bi % len;
    if (seg % 2 === 1) pos = len - 1 - pos;
  }
  const phase = len > 1 ? (pos / len) * fx.spread : 0;
  // Step effects run backwards too when the direction is reversed.
  return { phase: (fx.direction || 1) * phase, slots: len, pos: (fx.direction || 1) < 0 ? len - 1 - pos : pos };
}

/** Where we are in the effect's cycle: by the clock, or by the beat count when synced (`beat`, or else the show tempo's own count). */
export function cycleAt(fx: Effect, now: number, tempo: Tempo, beat?: number): number {
  if (fx.beats) return (beat ?? ((now - tempo.anchor) / 60000) * tempo.bpm) / fx.beats;
  return (now / 1000) * fx.speed;
}

type Ctx = { v: number[]; f: Fixture; cycle: number; slots: number; i: number; pos?: number; phase?: number };

/** Applies one effect to a fixture's values. Returns an intensity multiplier for dimmer effects. */
export function applyEffect(fx: Effect, { v, f, cycle, slots, i, pos = 0, phase = 0 }: Ctx): number {
  const c = caps(f);
  // Step effects count steps on the shared clock (cycle + phase), so every light sees the same step.
  const base = cycle + phase, together = fx.spread <= 0.001 || slots < 2;
  const stepOn = (on: boolean) => (on ? 1 : 1 - fx.size);
  switch (fx.type) {
    case 'bounce': { if (together) return stepOn(frac(base) < 0.5); const L = 2 * (slots - 1), s = Math.floor(frac(base) * L); return stepOn((s < slots - 1 ? s : L - s) === pos); }
    case 'randomStep': { if (together) return stepOn(frac(base) < 0.5); return stepOn(Math.floor(hash(Math.floor(base * slots), (fx.seed || 1) + 0.37) * slots) === pos); }
    case 'build': { if (together) return stepOn(frac(base) < 0.5); return stepOn(pos < Math.floor(frac(base) * (slots + 1))); }
    case 'pulse': return 1 - fx.size * (0.5 - 0.5 * Math.cos(2 * Math.PI * cycle));
    case 'wave': {
      const w = waveValue(fx.shape, cycle, f.id);
      const attr = fx.attr || 'intensity';
      if (attr === 'intensity') return 1 - fx.size * (1 - w);
      if (attr === 'pan' || attr === 'tilt') {
        const ch = attr === 'pan' ? c.pan : c.tilt, fine = attr === 'pan' ? c.panFine : c.tiltFine;
        if (ch < 0) return 1;
        const v16 = v[ch] * 256 + (fine >= 0 ? v[fine] : 0) + (w - 0.5) * 2 * fx.size * 8000;
        const q = Math.round(Math.max(0, Math.min(65535, v16)));
        v[ch] = q >> 8; if (fine >= 0) v[fine] = q & 255;
        return 1;
      }
      // Your own effect: the chosen channel swings between its two values (size shrinks the swing towards the first).
      if (attr === 'channel') {
        const [a, b] = fx.between || [0, 255];
        f.channelNames.forEach((n, k) => { if (n === fx.channel) v[k] = Math.round(Math.max(0, Math.min(255, a + (b - a) * fx.size * w))); });
        return 1;
      }
      // Beam attributes: swing across a band of the channel, centred on where it's set (kept inside 0..255).
      const role = waveRole[attr];
      const roles = fixtureRolesOf(f);
      roles.forEach((r, k) => {
        if (r !== role) return;
        const width = fx.size * 255;
        let lo = v[k] - width / 2;
        lo = Math.max(0, Math.min(255 - width, lo));
        v[k] = Math.round(lo + width * w);
      });
      return 1;
    }
    case 'chase': return frac(cycle) < 1 / Math.max(2, fx.spread ? slots : 2) ? 1 : 1 - fx.size;
    case 'strobe': return frac(cycle) < 0.2 ? 1 : 1 - fx.size;
    case 'ramp': return 1 - fx.size * frac(cycle);
    case 'flicker': return hash(Math.floor(cycle * 3), f.id + i) > 0.5 ? 1 : 1 - fx.size;
    case 'rainbow': case 'twoColor': case 'colorChase': case 'colorFlicker': {
      if (!c.hasColor) return 1;
      let rgb: [number, number, number];
      if (fx.type === 'rainbow') rgb = hsvToRgb(frac(cycle), 1, 1);
      else {
        const [a, b] = (fx.colors || ['#ff0000', '#0000ff']).map(hexToRgb);
        const w = fx.type === 'twoColor' ? 0.5 - 0.5 * Math.cos(2 * Math.PI * cycle) : fx.type === 'colorFlicker' ? (hash(Math.floor(cycle * 3), f.id + i) > 0.5 ? 1 : 0) : frac(cycle) < 0.5 ? 0 : 1;
        rgb = [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];
      }
      const set = (role: Role, val: number) => c.color[role]?.forEach((k) => (v[k] = Math.round(v[k] + (val * 255 - v[k]) * fx.size)));
      if (c.hasRGB && c.color.white) { const w = Math.min(...rgb); set('white', w); set('red', rgb[0] - w); set('green', rgb[1] - w); set('blue', rgb[2] - w); }
      else { set('red', rgb[0]); set('green', rgb[1]); set('blue', rgb[2]); set('white', c.hasRGB ? 0 : Math.max(...rgb)); }
      set('amber', 0); set('uv', 0); set('lime', 0);
      set('cyan', 1 - rgb[0]); set('magenta', 1 - rgb[1]); set('yellow', 1 - rgb[2]);
      return 1;
    }
    default: {
      if (!c.hasPosition) return 1;
      const a = 2 * Math.PI * cycle, amp = fx.size * 8000;
      let dp = 0, dt = 0;
      if (fx.type === 'circle') { dp = Math.cos(a); dt = Math.sin(a); }
      if (fx.type === 'figure8') { dp = Math.sin(a); dt = Math.sin(2 * a) / 2; }
      if (fx.type === 'panSweep') dp = Math.sin(a);
      if (fx.type === 'tiltSweep') dt = Math.sin(a);
      if (fx.type === 'ballyhoo') { const k = f.id % 7; dp = (Math.sin(a + k) + Math.sin(a * 1.7 + k * 2)) / 2; dt = (Math.sin(a * 1.3 + k * 3) + Math.sin(a * 0.7 + k)) / 2; }
      const pan16 = v[c.pan] * 256 + (c.panFine >= 0 ? v[c.panFine] : 0) + dp * amp;
      const tilt16 = v[c.tilt] * 256 + (c.tiltFine >= 0 ? v[c.tiltFine] : 0) + dt * amp;
      const p = Math.round(Math.max(0, Math.min(65535, pan16))), q = Math.round(Math.max(0, Math.min(65535, tilt16)));
      v[c.pan] = p >> 8; if (c.panFine >= 0) v[c.panFine] = p & 255;
      v[c.tilt] = q >> 8; if (c.tiltFine >= 0) v[c.tiltFine] = q & 255;
      return 1;
    }
  }
}


const cellCache = new WeakMap<Fixture, { cells: number[][]; minis: Fixture[] } | null>();
/**
 * A pixel fixture's cells: the colour channels of each numbered cell ("Red 1, Green 1, Blue 1, … Red 16"), so effects
 * can run across the cells (all the reds as one row, then the greens…) instead of on the bar as a whole. Null for a
 * light with one cell.
 */
export function cellsOf(f: Fixture): { cells: number[][]; minis: Fixture[] } | null {
  if (cellCache.has(f)) return cellCache.get(f)!;
  const roles = fixtureRolesOf(f), byCell = new Map<number, number[]>();
  const colour = new Set<Role>(['red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cyan', 'magenta', 'yellow']);
  f.channelNames.forEach((n, i) => {
    if (!colour.has(roles[i])) return;
    const m = n.trim().match(/(\d+)\s*$/) || n.match(/(?:cell|pixel|px|seg(?:ment)?|zone|section)\s*(\d+)/i);
    if (!m) return;
    const k = Number(m[1]); if (!byCell.has(k)) byCell.set(k, []); byCell.get(k)!.push(i);
  });
  const keys = [...byCell.keys()].sort((a, b) => a - b);
  let out: { cells: number[][]; minis: Fixture[] } | null = null;
  if (keys.length > 1) {
    const cells = keys.map((k) => byCell.get(k)!);
    // A small stand-in light for each cell: just its colour channels, so the effect code works on it as on any light.
    const minis = cells.map((idx, c) => ({ ...f, id: f.id * 1000 + c, channels: idx.length, channelNames: idx.map((i) => f.channelNames[i].replace(/\s*\d+\s*$/, '')), roles: idx.map((i) => roles[i]), ranges: {}, homeValues: idx.map((i) => f.homeValues?.[i] ?? 0) }));
    out = { cells, minis };
  }
  cellCache.set(f, out);
  return out;
}
