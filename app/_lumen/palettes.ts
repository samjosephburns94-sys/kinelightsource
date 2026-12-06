import { aimSelection, getColor, getPanTilt, setColor, setPanTilt, setRole } from './prog';
import { baseValues } from './engine';
import { caps } from './roles';
import type { Fixture, Palette, PaletteKind, PaletteRefs, Programmer, ShowState, Vec3 } from './types';

export const paletteKinds: Record<PaletteKind, string> = { color: 'Colour', position: 'Position', beam: 'Beam' };

const relevant = (kind: PaletteKind, f: Fixture) => {
  const c = caps(f);
  return kind === 'color' ? c.hasColor : kind === 'position' ? c.hasPosition || !!f.position : c.zoom.length > 0 || c.strobe.length > 0;
};

/** Save the selection's current colour / position / beam as a palette. */
export function recordPalette(kind: PaletteKind, name: string, show: ShowState, prog: Programmer, fixtures: Fixture[], target: Vec3 | null, id = Date.now()): Palette {
  const list = fixtures.filter((f) => relevant(kind, f));
  const p: Palette = { id, name, kind };
  if (kind === 'color') p.rgb = list.length ? getColor(list[0], prog) : [1, 1, 1];
  if (kind === 'position') {
    p.pantilt = {}; p.aims = {}; p.target = target;
    for (const f of list) {
      if (caps(f).hasPosition) { const pt = getPanTilt(f, prog); p.pantilt[f.id] = [pt.pan, pt.tilt]; }
      else if (f.aim) p.aims[f.id] = { ...f.aim };
    }
  }
  if (kind === 'beam') {
    const z = list.find((f) => caps(f).zoom.length), s = list.find((f) => caps(f).strobe.length);
    p.zoom = z ? baseValues(z, prog)[caps(z).zoom[0]] : null;
    p.strobe = s ? baseValues(s, prog)[caps(s).strobe[0]] : null;
  }
  return p;
}

function withRef(prog: Programmer, fixtures: Fixture[], kind: PaletteKind, id: number | null): Programmer {
  const refs: PaletteRefs = { ...(prog.refs || {}) };
  for (const f of fixtures) {
    const r = { ...(refs[f.id] || {}) };
    if (id == null) delete r[kind]; else r[kind] = id;
    if (Object.keys(r).length) refs[f.id] = r; else delete refs[f.id];
  }
  return { ...prog, refs };
}

/** Forget palette links when the operator changes that attribute by hand. */
export function clearRefs(prog: Programmer, fixtures: Fixture[], kind: PaletteKind): Programmer {
  if (!prog.refs || !fixtures.some((f) => prog.refs?.[f.id]?.[kind] != null)) return prog;
  return withRef(prog, fixtures, kind, null);
}

/** Apply a palette to fixtures; they stay linked to it so later updates follow through. */
export function applyPalette(show: ShowState, prog: Programmer, fixtures: Fixture[], p: Palette): { prog: Programmer; show: ShowState } {
  const list = fixtures.filter((f) => relevant(p.kind, f));
  let next = prog, nextShow = show;
  if (p.kind === 'color' && p.rgb) next = setColor(next, list, p.rgb);
  if (p.kind === 'beam') {
    if (p.zoom != null) next = setRole(next, list, 'zoom', p.zoom);
    if (p.strobe != null) next = setRole(next, list, 'strobe', p.strobe);
  }
  if (p.kind === 'position') {
    for (const f of list) {
      const pt = p.pantilt?.[f.id];
      if (pt) next = setPanTilt(next, [f], pt[0], pt[1]);
    }
    const rest = list.filter((f) => !p.pantilt?.[f.id] && !p.aims?.[f.id]);
    if (rest.length && p.target) { const r = aimSelection(nextShow, next, rest, () => p.target!); next = r.prog; nextShow = r.show; }
    const statics = list.filter((f) => p.aims?.[f.id]);
    if (statics.length) nextShow = { ...nextShow, fixtures: nextShow.fixtures.map((f) => (p.aims?.[f.id] ? { ...f, aim: p.aims[f.id] } : f)) };
  }
  return { prog: withRef(next, list, p.kind, p.id), show: nextShow };
}

/** Re-apply every palette a programmer (or a look/cue target) refers to. */
export function resolveRefs(show: ShowState, prog: Programmer, palettes: Palette[] = show.palettes || []): { prog: Programmer; show: ShowState } {
  if (!prog.refs) return { prog, show };
  let next = prog, nextShow = show;
  for (const p of palettes) {
    const ids = Object.entries(prog.refs).filter(([, r]) => r[p.kind] === p.id).map(([id]) => Number(id));
    if (!ids.length) continue;
    const fx = show.fixtures.filter((f) => ids.includes(f.id));
    const r = applyPalette(nextShow, next, fx, p);
    next = r.prog; nextShow = r.show;
  }
  return { prog: next, show: nextShow };
}
