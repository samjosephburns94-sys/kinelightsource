import type { OverrideLayer } from './engine';
import { homeChannels } from './home';
import { editFixtures, setColor, setIntensity } from './prog';
import { caps, fixtureRoles } from './roles';
import type { Fixture, Look, Programmer, Role, ShowState } from './types';

/**
 * What a MIDI control can take over on some lights, over whatever is running: only the parts ticked here, at these
 * values. Everything else on the lights stays as the show has it, and when the control lets go they are back to it.
 */
export type OverPart = 'dimmer' | 'colour' | 'position' | 'gobo' | 'beam';
export type OverrideSpec = {
  /** The parts taken over. */
  parts: OverPart[];
  /** Dimmer 0…1. */ dimmer?: number;
  /** Colour as #rrggbb. */ colour?: string;
  /** Pan and tilt, 0…1 across each light's range. */ pan?: number; tilt?: number;
  /** Beam, 0…1 each (left out: not taken). */ zoom?: number; focus?: number; iris?: number; frost?: number;
  /**
   * Exact values taken from the lights ("Take from the lights as they are now"), per light: channel → value. They win
   * over the plain values above — and they're the only way to set a gobo.
   */
  taken?: Record<number, Record<number, number>>;
  /**
   * Channel by channel, per kind of light (see typeKey): channel → value, for every light of that kind in it. Only the
   * channels listed are taken over. (A spec with `chans` uses these instead of the plain values above.)
   */
  chans?: Record<string, Record<number, number>>;
  /** The dimmer of a kind of light that has no dimmer channel (its virtual dimmer), 0…1. */
  vdims?: Record<string, number>;
};
/** The kind of a light (lights of the same kind share their channel settings). */
export const typeKey = (f: Fixture) => `${f.manufacturer}|${f.model}|${f.mode}|${f.channels}`;
/** How many channels a spec takes over, all kinds of light together. */
export const specChannelCount = (spec: OverrideSpec) => Object.values(spec.chans || {}).reduce((n, m) => n + Object.keys(m).length, 0) + Object.keys(spec.vdims || {}).length;
export const overParts: { part: OverPart; label: string }[] = [
  { part: 'dimmer', label: 'Dimmer' }, { part: 'colour', label: 'Colour' }, { part: 'position', label: 'Position' }, { part: 'gobo', label: 'Gobo & prism' }, { part: 'beam', label: 'Beam (zoom, focus, iris, frost)' },
];
export const beamKeys = ['zoom', 'focus', 'iris', 'frost'] as const;

/** The channels of a light that a part covers. */
export function partChannels(f: Fixture, part: OverPart): number[] {
  if (part === 'dimmer') { const c = caps(f); return [...c.intensity, ...c.intensityFine.filter((x): x is number => x != null)]; }
  if (part === 'colour') return homeChannels(f, 'color');
  return homeChannels(f, part);
}

/** The lights of some groups and single lights, each once, in patch order. */
export function lightsOf(show: ShowState, groups: number[], fixtures: number[] = []): Fixture[] {
  const ids = new Set([...show.groups.filter((g) => groups.includes(g.id)).flatMap((g) => g.fixtureIds), ...fixtures]);
  return show.fixtures.filter((f) => ids.has(f.id) && f.kind !== 'sfx');
}

const hexRgb = (h: string): [number, number, number] => { const n = parseInt(h.replace('#', ''), 16) || 0; return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

/** The layer a spec makes on some lights. */
export function specLayer(show: ShowState, fixtures: Fixture[], spec: OverrideSpec): OverrideLayer {
  const ch = new Map<number, Map<number, number>>(), vdim = new Map<number, number>();
  if (spec.chans || spec.vdims) {
    // Channel by channel: the kind's values, with exact per-light values (positions, taken from stage) on top.
    for (const f of fixtures) {
      const k = typeKey(f), mine = spec.chans?.[k], taken = spec.taken?.[f.id], m = new Map<number, number>();
      if (mine) for (const [i, val] of Object.entries(mine)) { const idx = Number(i); m.set(idx, taken?.[idx] ?? val); }
      if (m.size) ch.set(f.id, m);
      const vd = spec.vdims?.[k]; if (vd != null) vdim.set(f.id, vd);
    }
    return { ch, vdim };
  }
  let p: Programmer = { levels: {}, vdim: {} };
  if (spec.parts.includes('dimmer')) p = setIntensity(p, fixtures, spec.dimmer ?? 1);
  if (spec.parts.includes('colour') && spec.colour) p = setColor(p, fixtures.filter((f) => caps(f).hasColor), hexRgb(spec.colour));
  if (spec.parts.includes('position') && (spec.pan != null || spec.tilt != null)) p = editFixtures(p, fixtures.filter((f) => caps(f).hasPosition), (f, v) => {
    const c = caps(f);
    if (spec.pan != null) { const r = Math.round(spec.pan * 65535); v[c.pan] = r >> 8; if (c.panFine >= 0) v[c.panFine] = r & 255; }
    if (spec.tilt != null) { const r = Math.round(spec.tilt * 65535); v[c.tilt] = r >> 8; if (c.tiltFine >= 0) v[c.tiltFine] = r & 255; }
  });
  if (spec.parts.includes('beam')) p = editFixtures(p, fixtures, (f, v) => fixtureRoles(f).forEach((r, i) => { const k = beamKeys.find((b) => b === (r as Role)); if (k && spec[k] != null) v[i] = Math.round(spec[k]! * 255); }));
  for (const f of fixtures) {
    const vals = p.levels[f.id], taken = spec.taken?.[f.id], m = new Map<number, number>();
    for (const part of spec.parts) {
      for (const i of partChannels(f, part)) {
        if (taken && taken[i] != null) m.set(i, taken[i]);
        else if (vals && part !== 'gobo') {
          // Only what was given a value: a beam part left out (or a light without that channel) isn't taken.
          if (part === 'beam') { const roles = fixtureRoles(f); let j = i; while (j > 0 && roles[j] === 'fine') j--; if (!beamKeys.some((k) => k === roles[j] && spec[k] != null)) continue; }
          if (part === 'position' && spec.pan == null && spec.tilt == null) continue;
          if (part === 'colour' && !spec.colour) continue;
          m.set(i, vals[i]);
        }
      }
    }
    if (spec.parts.includes('dimmer') && !caps(f).intensity.length) vdim.set(f.id, spec.dimmer ?? 1);
    if (m.size) ch.set(f.id, m);
  }
  return { ch, vdim };
}

/** The layer a look makes: every channel it has, on every light in it. */
export function lookLayer(look: Look): OverrideLayer {
  const ch = new Map<number, Map<number, number>>(), vdim = new Map<number, number>();
  for (const [id, vals] of Object.entries(look.levels || {})) ch.set(Number(id), new Map(vals.map((x, i) => [i, x] as [number, number])));
  for (const [id, d] of Object.entries(look.vdim || {})) vdim.set(Number(id), d);
  return { ch, vdim };
}

/** "Take from the lights as they are now": the exact values of the ticked parts, from what is going out. */
export function takeFromStage(fixtures: Fixture[], parts: OverPart[], now: Programmer): Record<number, Record<number, number>> {
  const out: Record<number, Record<number, number>> = {};
  for (const f of fixtures) {
    const vals = now.levels[f.id] || f.homeValues; if (!vals) continue;
    const m: Record<number, number> = {};
    for (const part of parts) for (const i of partChannels(f, part)) m[i] = vals[i] ?? 0;
    if (Object.keys(m).length) out[f.id] = m;
  }
  return out;
}
