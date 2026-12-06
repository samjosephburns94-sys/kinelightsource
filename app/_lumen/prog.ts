import { baseValues, vdimOf } from './engine';
import { aimAt, fixturePosition } from './geometry';
import { caps, fixtureRoles, rgbToHsv } from './roles';
import type { Fixture, Programmer, Role, ShowState, Vec3 } from './types';

// Pure helpers that change programmer values for a selection of fixtures.

type Edit = (f: Fixture, v: number[], index: number, count: number) => void;

export function editFixtures(prog: Programmer, fixtures: Fixture[], edit: Edit): Programmer {
  const levels = { ...prog.levels }, vdim = { ...prog.vdim };
  fixtures.forEach((f, i) => {
    // A light with no dimmer channel coming from home keeps its virtual dimmer where it was (out), like a real dimmer:
    // changing its colour, gobo or position doesn't switch it on.
    if (!prog.levels[f.id] && prog.vdim[f.id] == null && !caps(f).intensity.length && caps(f).hasColor) vdim[f.id] = vdimOf(f, prog);
    const v = [...baseValues(f, prog)];
    edit(f, v, i, fixtures.length);
    levels[f.id] = v.map((x) => Math.max(0, Math.min(255, Math.round(x))));
  });
  return { ...prog, levels, vdim };
}

const colorIdx = (f: Fixture) => Object.values(caps(f).color).flat() as number[];

export function getIntensity(f: Fixture, prog: Programmer): number {
  const c = caps(f), v = baseValues(f, prog);
  if (c.intensity.length) { const i = c.intensity[0], fi = c.intensityFine[0]; return (v[i] * 256 + (fi != null ? v[fi] : 0)) / 65535; }
  return prog.vdim[f.id] != null || !prog.levels[f.id] ? vdimOf(f, prog) : colorIdx(f).some((i) => v[i] > 0) ? 1 : 0;
}

/** Set intensity 0..1. `fan` (-1..1) ramps the value across the selection. */
export function setIntensity(prog: Programmer, fixtures: Fixture[], value: number, fan = 0): Programmer {
  const vdim = { ...prog.vdim };
  const next = editFixtures(prog, fixtures, (f, v, i, n) => {
    const c = caps(f);
    const pos = n > 1 ? i / (n - 1) : 0.5;
    const level = Math.max(0, Math.min(1, value * (1 - Math.abs(fan) * (fan > 0 ? pos : 1 - pos))));
    const colors = colorIdx(f);
    if (level > 0 && c.hasColor && colors.every((k) => !v[k])) writeColor(f, v, [1, 1, 1]);
    if (c.intensity.length) {
      const raw = Math.round(level * 65535);
      c.intensity.forEach((k, j) => { v[k] = raw >> 8; const fi = c.intensityFine[j]; if (fi != null) v[fi] = raw & 255; });
    } else if (c.hasColor) vdim[f.id] = level;
  });
  return { ...next, vdim };
}

function writeColor(f: Fixture, v: number[], [r, g, b]: number[]) {
  const c = caps(f);
  const set = (role: Role, value: number) => c.color[role]?.forEach((i) => (v[i] = value * 255));
  if (c.color.cyan || c.color.magenta || c.color.yellow) { set('cyan', 1 - r); set('magenta', 1 - g); set('yellow', 1 - b); if (!c.hasRGB) return; }
  if (c.hasRGB) {
    if (c.color.white) {
      const w = Math.min(r, g, b);
      set('white', w); set('red', r - w); set('green', g - w); set('blue', b - w);
    } else { set('red', r); set('green', g); set('blue', b); }
    // Amber/lime/UV are left for the operator, but cleared so colours mix cleanly.
    set('amber', 0); set('lime', 0); set('uv', 0);
  } else if (c.color.white) set('white', Math.max(r, g, b));
}

export function setColor(prog: Programmer, fixtures: Fixture[], rgb: [number, number, number]): Programmer {
  return editFixtures(prog, fixtures, (f, v) => writeColor(f, v, rgb));
}

export function setColorRole(prog: Programmer, fixtures: Fixture[], role: Role, value: number): Programmer {
  return editFixtures(prog, fixtures, (f, v) => caps(f).color[role]?.forEach((i) => (v[i] = value)));
}

export function getColor(f: Fixture, prog: Programmer): [number, number, number] {
  const c = caps(f), v = baseValues(f, prog);
  const avg = (r: Role) => { const l = c.color[r]; return l ? l.reduce((s, i) => s + v[i], 0) / l.length / 255 : 0; };
  if (c.hasRGB) { const w = avg('white'); return [Math.min(1, avg('red') + w), Math.min(1, avg('green') + w), Math.min(1, avg('blue') + w)]; }
  if (c.color.cyan) return [1 - avg('cyan'), 1 - avg('magenta'), 1 - avg('yellow')];
  if (c.color.white) { const w = avg('white'); return [w, w, w]; }
  return [1, 1, 1];
}
export function getHsv(f: Fixture, prog: Programmer) { return rgbToHsv(getColor(f, prog)); }

export function getPanTilt(f: Fixture, prog: Programmer): { pan: number; tilt: number } {
  const c = caps(f), v = baseValues(f, prog);
  if (!c.hasPosition) return { pan: 0.5, tilt: 0.5 };
  return { pan: (v[c.pan] * 256 + (c.panFine >= 0 ? v[c.panFine] : 0)) / 65535, tilt: (v[c.tilt] * 256 + (c.tiltFine >= 0 ? v[c.tiltFine] : 0)) / 65535 };
}

function writePanTilt(f: Fixture, v: number[], pan: number, tilt: number) {
  const c = caps(f);
  if (!c.hasPosition) return;
  const p = Math.round(Math.max(0, Math.min(1, pan)) * 65535), t = Math.round(Math.max(0, Math.min(1, tilt)) * 65535);
  v[c.pan] = p >> 8; if (c.panFine >= 0) v[c.panFine] = p & 255;
  v[c.tilt] = t >> 8; if (c.tiltFine >= 0) v[c.tiltFine] = t & 255;
}

/** Absolute pan/tilt with an optional pan fan across the selection. */
export function setPanTilt(prog: Programmer, fixtures: Fixture[], pan: number, tilt: number, fan = 0): Programmer {
  return editFixtures(prog, fixtures, (f, v, i, n) => writePanTilt(f, v, pan + (n > 1 ? (i / (n - 1) - 0.5) * fan : 0), tilt));
}

export function setRole(prog: Programmer, fixtures: Fixture[], role: 'zoom' | 'strobe', value: number): Programmer {
  return editFixtures(prog, fixtures, (f, v) => caps(f)[role].forEach((i) => (v[i] = value)));
}
/** Set every channel with this role (focus, iris, frost…) on the selection; with `fine`, a 0..1 value fills the fine channel after it too. */
export function setRoleLevel(prog: Programmer, fixtures: Fixture[], role: Role, level: number): Programmer {
  return editFixtures(prog, fixtures, (f, v) => {
    const roles = fixtureRoles(f), raw = Math.round(Math.max(0, Math.min(1, level)) * 65535);
    roles.forEach((r, i) => { if (r !== role || /auto/i.test(f.channelNames[i] || '')) return; v[i] = raw >> 8; if (roles[i + 1] === 'fine') v[i + 1] = raw & 255; });
  });
}
export function openShutter(prog: Programmer, fixtures: Fixture[]): Programmer {
  return editFixtures(prog, fixtures, (f, v) => caps(f).strobe.forEach((i) => { const open = f.ranges?.[i]?.find((r) => r.t === 'open'); v[i] = open ? Math.round((open.d[0] + open.d[1]) / 2) : f.homeValues?.[i] ?? 0; }));
}

export function setChannelByName(prog: Programmer, fixtures: Fixture[], name: string, value: number): Programmer {
  return editFixtures(prog, fixtures, (f, v) => { const i = f.channelNames.indexOf(name); if (i >= 0) v[i] = value; });
}

export function release(prog: Programmer, fixtures: Fixture[]): Programmer {
  const levels = { ...prog.levels }, vdim = { ...prog.vdim };
  fixtures.forEach((f) => { delete levels[f.id]; delete vdim[f.id]; });
  return { levels, vdim };
}

/** Aim a selection at a point. Movers get new pan/tilt; fixed fixtures get a new focus point. */
export function aimSelection(show: ShowState, prog: Programmer, fixtures: Fixture[], target: (f: Fixture, i: number, n: number) => Vec3): { prog: Programmer; show: ShowState; missed: number } {
  let missed = 0;
  const statics = new Map<number, Vec3>();
  const nextProg = editFixtures(prog, fixtures, (f, v, i, n) => {
    const t = target(f, i, n);
    if (!caps(f).hasPosition) { statics.set(f.id, t); return; }
    const pos = fixturePosition(f, show);
    const cur = getPanTilt(f, { levels: { [f.id]: v }, vdim: {} });
    const pt = aimAt(f, pos, t, cur.pan);
    if (!pt) { missed++; return; }
    writePanTilt(f, v, pt.pan, pt.tilt);
  });
  const nextShow = statics.size ? { ...show, fixtures: show.fixtures.map((f) => (statics.has(f.id) ? { ...f, aim: statics.get(f.id)! } : f)) } : show;
  return { prog: nextProg, show: nextShow, missed };
}
