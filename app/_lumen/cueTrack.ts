import { effectsAfter } from './looks';
import { fixtureRoles, roleLabels } from './roles';
import type { Cue, CueVersion, Effect, Fixture, PaletteRefs, Role, ShowState, Vec3 } from './types';

export type CueState = { levels: Record<number, number[]>; vdim: Record<number, number>; aims: Record<number, Vec3>; refs: PaletteRefs; effects: Effect[] };

/**
 * The stage a cue leaves in tracking mode: every cue from the top of the list up to and including `upto`, each laid
 * over the one before (a cue only holds the lights it changed). `upto` −1 = nothing run yet.
 */
export function trackedState(cues: Cue[], upto: number): CueState {
  const st: CueState = { levels: {}, vdim: {}, aims: {}, refs: {}, effects: [] };
  for (let i = 0; i <= upto && i < cues.length; i++) {
    const c = cues[i];
    Object.assign(st.levels, c.levels || {}); Object.assign(st.vdim, c.vdim || {}); Object.assign(st.aims, c.aims || {});
    for (const id of Object.keys(c.levels || {})) delete st.refs[Number(id)];
    Object.assign(st.refs, c.refs || {});
    st.effects = effectsAfter(st.effects, c);
  }
  return st;
}

const fxKey = (e: Effect) => { const { id: _i, fixtureIds: _f, ...rest } = e; void _i; void _f; return JSON.stringify(rest); };

/**
 * The lights whose state differs between `snap` and `base` (levels, virtual dimmer or the effects on them). Lights
 * `base` doesn't have are compared with their home values.
 */
export function changedFixtures(show: ShowState, snap: Pick<CueState, 'levels' | 'vdim' | 'effects'>, base: Pick<CueState, 'levels' | 'vdim' | 'effects'>): number[] {
  const out: number[] = [];
  const fxOf = (list: Effect[], id: number) => list.filter((e) => e.fixtureIds.includes(id)).map(fxKey).sort().join('|');
  for (const [k, v] of Object.entries(snap.levels)) {
    const id = Number(k), f = show.fixtures.find((x) => x.id === id); if (!f) continue;
    const was = base.levels[id] || f.homeValues || Array(f.channels).fill(0);
    const vs = snap.vdim[id], vb = base.vdim[id] ?? (base.levels[id] ? 1 : 0);
    const differs = v.some((x, i) => x !== (was[i] ?? 0)) || (vs != null && Math.abs(vs - vb) > 0.001) || fxOf(snap.effects, id) !== fxOf(base.effects, id);
    if (differs) out.push(id);
  }
  return out;
}

/** Only these lights of a captured state (and only the effects on them). */
export function pick<T extends { levels: Record<number, number[]>; vdim?: Record<number, number>; aims?: Record<number, Vec3>; refs?: PaletteRefs; effects?: Effect[]; fixtureIds: number[] }>(snap: T, ids: number[]): T {
  const keep = new Set(ids);
  const sub = <V,>(r: Record<number, V> | undefined) => Object.fromEntries(Object.entries(r || {}).filter(([k]) => keep.has(Number(k)))) as Record<number, V>;
  return { ...snap, levels: sub(snap.levels), vdim: sub(snap.vdim), aims: sub(snap.aims), refs: sub(snap.refs), effects: (snap.effects || []).map((e) => ({ ...e, fixtureIds: e.fixtureIds.filter((id) => keep.has(id)) })).filter((e) => e.fixtureIds.length), fixtureIds: ids };
}

/** The cue with its current lights saved as a version (the last 12 are kept). */
export function withHistory(c: Cue): Cue {
  // Each version's time is unique (it's how a version is picked to put back), even two updates in the same millisecond.
  const last = c.history?.length ? Math.max(...c.history.map((x) => x.at)) : 0;
  const v: CueVersion = { at: Math.max(Date.now(), last + 1), levels: c.levels, vdim: c.vdim, aims: c.aims, effects: c.effects, refs: c.refs, fixtureIds: c.fixtureIds };
  return { ...c, history: [...(c.history || []), v].slice(-12) };
}

/** Put a cue back to one of its earlier versions (the version it had becomes the newest in its history). */
export function restoreVersion(c: Cue, at: number): Cue {
  const v = (c.history || []).find((x) => x.at === at); if (!v) return c;
  const saved = withHistory(c);
  return { ...saved, history: (saved.history || []).filter((x) => x.at !== at), levels: v.levels, vdim: v.vdim, aims: v.aims, effects: v.effects, refs: v.refs, fixtureIds: v.fixtureIds };
}

const attrName = (r: Role) => (['red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cyan', 'magenta', 'yellow', 'cto', 'colorWheel'].includes(r) ? 'Colour'
  : ['pan', 'tilt', 'panFine', 'tiltFine', 'spin', 'speed'].includes(r) ? 'Position'
  : ['intensity', 'intensityFine'].includes(r) ? 'Dimmer'
  : ['gobo', 'goboRotation', 'prism'].includes(r) ? 'Gobo' : ['zoom', 'focus', 'iris', 'frost', 'strobe', 'blade', 'bladeAngle'].includes(r) ? 'Beam' : roleLabels[r] || 'Other');

/** What's different between two states of the stage: per light, which attributes (Dimmer, Colour, Position…) changed. */
export function compareStates(show: ShowState, a: { levels: Record<number, number[]>; vdim?: Record<number, number> }, b: { levels: Record<number, number[]>; vdim?: Record<number, number> }): { f: Fixture; attrs: string[] }[] {
  const ids = [...new Set([...Object.keys(a.levels), ...Object.keys(b.levels)].map(Number))];
  const out: { f: Fixture; attrs: string[] }[] = [];
  for (const id of ids) {
    const f = show.fixtures.find((x) => x.id === id); if (!f) continue;
    const home = f.homeValues || Array(f.channels).fill(0), x = a.levels[id] || home, y = b.levels[id] || home, roles = fixtureRoles(f);
    const attrs = new Set<string>();
    for (let i = 0; i < f.channels; i++) if ((x[i] ?? 0) !== (y[i] ?? 0) && roles[i] !== 'fine') attrs.add(attrName(roles[i]));
    if ((a.vdim?.[id] ?? 1) !== (b.vdim?.[id] ?? 1)) attrs.add('Dimmer');
    if (attrs.size) out.push({ f, attrs: [...attrs] });
  }
  return out.sort((p, q) => p.f.fid - q.f.fid);
}
