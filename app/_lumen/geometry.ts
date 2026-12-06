import type { Fixture, ShowState, Truss, Vec3 } from './types';

// Stage coordinates (metres): x = across (+x is stage left, shown on the right of the plan),
// y = height above the deck, z = depth (0 is the downstage edge, negative is upstage, positive is the audience).
// A fixture hung "down" points straight down at pan 0 / tilt 0; positive tilt swings it towards its front,
// which faces the audience (+z) when yaw = 0. Pan rotates about the vertical axis.

const DEG = Math.PI / 180;

export function panRange(f: Fixture) { return f.panRange || 540; }
export function tiltRange(f: Fixture) { return f.tiltRange || 270; }

export function fixturePosition(f: Fixture, show: ShowState): Vec3 {
  return f.position || { x: 0, y: show.stage.height, z: 2 };
}

// How a fixture is rigged: turned about the vertical (yaw, Y), then tipped forward / back (rotX) and leaned to a side
// (rotZ) — the same order as a three.js 'YXZ' rotation, so the 3D model and the aiming maths agree.
const rotY = (v: Vec3, a: number): Vec3 => ({ x: v.x * Math.cos(a) + v.z * Math.sin(a), y: v.y, z: -v.x * Math.sin(a) + v.z * Math.cos(a) });
const rotX = (v: Vec3, a: number): Vec3 => ({ x: v.x, y: v.y * Math.cos(a) - v.z * Math.sin(a), z: v.y * Math.sin(a) + v.z * Math.cos(a) });
const rotZ = (v: Vec3, a: number): Vec3 => ({ x: v.x * Math.cos(a) - v.y * Math.sin(a), y: v.x * Math.sin(a) + v.y * Math.cos(a), z: v.z });
/** Is the fixture tipped or leaned (rotated on X or Z)? */
export const isTilted = (f: Fixture) => !!(f.rotX || f.rotZ);
/** A direction in the fixture's own frame (before it was turned, tipped and leaned) → in the room. */
export function mountToWorld(f: Fixture, v: Vec3): Vec3 { return rotY(rotX(rotZ(v, (f.rotZ || 0) * DEG), (f.rotX || 0) * DEG), (f.yaw || 0) * DEG); }
/** A direction in the room → in the fixture's own frame. */
export function worldToMount(f: Fixture, v: Vec3): Vec3 { return rotZ(rotX(rotY(v, -(f.yaw || 0) * DEG), -(f.rotX || 0) * DEG), -(f.rotZ || 0) * DEG); }

/** Unit beam direction for normalised pan/tilt (0..1, 0.5 = centre). */
export function directionFor(f: Fixture, pan: number, tilt: number): Vec3 {
  const p = ((f.invertPan ? 1 - pan : pan) - 0.5) * panRange(f) * DEG;
  const t = ((f.invertTilt ? 1 - tilt : tilt) - 0.5) * tiltRange(f) * DEG;
  const up = f.hang === 'up';
  // Tipped or leaned: the direction in the fixture's own frame, then turned the way the fixture is rigged.
  if (isTilted(f)) return mountToWorld(f, { x: Math.sin(t) * Math.sin(p), y: up ? Math.cos(t) : -Math.cos(t), z: Math.sin(t) * Math.cos(p) });
  const phi = (f.yaw || 0) * DEG + p;
  return { x: Math.sin(t) * Math.sin(phi), y: up ? Math.cos(t) : -Math.cos(t), z: Math.sin(t) * Math.cos(phi) };
}

/** Direction of a fixture that has no pan/tilt: it points at its focus point. */
export function staticDirection(f: Fixture, show: ShowState): Vec3 {
  const pos = fixturePosition(f, show);
  const aim = f.aim || defaultAim(f, show);
  const d = normalise({ x: aim.x - pos.x, y: aim.y - pos.y, z: aim.z - pos.z });
  // Tipped or leaned: the whole fixture, and so its beam, turns about its own axes (the ones it has once it's faced).
  if (!isTilted(f)) return d;
  const y = (f.yaw || 0) * DEG;
  return normalise(rotY(rotX(rotZ(rotY(d, -y), (f.rotZ || 0) * DEG), (f.rotX || 0) * DEG), y));
}

export function defaultAim(f: Fixture, show: ShowState): Vec3 {
  const pos = fixturePosition(f, show);
  if (f.hang === 'up') return { x: pos.x * 0.8, y: show.stage.height, z: Math.min(pos.z, -show.stage.depth * 0.6) };
  return { x: pos.x * 0.7, y: 0, z: -show.stage.depth * 0.45 };
}

export function normalise(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/**
 * Pan/tilt (0..1) that aims the fixture at a point. Picks whichever of the two equivalent solutions
 * fits the fixture's range and is closest to its current pan.
 */
export function aimAt(f: Fixture, pos: Vec3, target: Vec3, currentPan = 0.5): { pan: number; tilt: number } | null {
  const w = normalise({ x: target.x - pos.x, y: target.y - pos.y, z: target.z - pos.z });
  // Tipped or leaned: work in the fixture's own frame (the turn about the vertical is then already taken off).
  const tilted = isTilted(f), v = tilted ? worldToMount(f, w) : w;
  const up = f.hang === 'up';
  const theta = Math.acos(Math.max(-1, Math.min(1, up ? v.y : -v.y)));
  const phi = Math.atan2(v.x, v.z) - (tilted ? 0 : (f.yaw || 0) * DEG);
  const P = panRange(f) * DEG, T = tiltRange(f) * DEG;
  const curP = ((f.invertPan ? 1 - currentPan : currentPan) - 0.5) * P;
  let best: { p: number; t: number; cost: number } | null = null;
  for (const [t, base] of [[theta, phi], [-theta, phi + Math.PI]] as const) {
    if (Math.abs(t) > T / 2 + 1e-6) continue;
    for (let k = -3; k <= 3; k++) {
      const p = base + k * 2 * Math.PI;
      if (Math.abs(p) > P / 2 + 1e-6) continue;
      const cost = Math.abs(p - curP);
      if (!best || cost < best.cost) best = { p, t, cost };
    }
  }
  if (!best) return null;
  let pan = best.p / P + 0.5, tilt = best.t / T + 0.5;
  if (f.invertPan) pan = 1 - pan;
  if (f.invertTilt) tilt = 1 - tilt;
  return { pan: Math.max(0, Math.min(1, pan)), tilt: Math.max(0, Math.min(1, tilt)) };
}

/** Where a beam meets the floor (y = 0), or a point far along the beam if it never does. */
export function floorHit(pos: Vec3, dir: Vec3, maxLength = 30): { point: Vec3; length: number; hits: boolean } {
  if (dir.y < -1e-3) {
    const t = Math.min(maxLength, -pos.y / dir.y);
    return { point: { x: pos.x + dir.x * t, y: pos.y + dir.y * t, z: pos.z + dir.z * t }, length: t, hits: t < maxLength };
  }
  const t = Math.min(maxLength, 12);
  return { point: { x: pos.x + dir.x * t, y: pos.y + dir.y * t, z: pos.z + dir.z * t }, length: t, hits: false };
}

/** A point `s` metres along a bar from its centre (bars can be angled on the plan). */
export function trussPoint(t: Truss, s: number): { x: number; z: number } {
  const a = (t.angle || 0) * DEG;
  return { x: t.x + s * Math.cos(a), z: t.z - s * Math.sin(a) };
}
/** A floor point in a bar's own frame: `s` along it from the centre, `d` off it. */
export function trussLocal(t: Truss, x: number, z: number): { s: number; d: number } {
  const a = (t.angle || 0) * DEG, dx = x - t.x, dz = z - t.z;
  return { s: dx * Math.cos(a) - dz * Math.sin(a), d: dx * Math.sin(a) + dz * Math.cos(a) };
}
/** The bar under a floor point, if any (within `reach` metres of its line and `slack` past its ends). */
export function trussAt(trusses: Truss[], x: number, z: number, reach = 0.45, slack = 0.3): Truss | null {
  return trusses.find((t) => { const l = trussLocal(t, x, z); return Math.abs(l.d) < reach && Math.abs(l.s) <= t.length / 2 + slack; }) || null;
}
/** Rotate a point about a bar's centre when the bar is turned by `delta` degrees. */
export function rotateAbout(cx: number, cz: number, x: number, z: number, delta: number) {
  const a = delta * DEG, dx = x - cx, dz = z - cz;
  return { x: cx + dx * Math.cos(a) + dz * Math.sin(a), z: cz - dx * Math.sin(a) + dz * Math.cos(a) };
}

/** Where the video wall is: on its bar (centred, turned with it) or standing where it was put. */
export function wallPlacement(show: ShowState) {
  const w = show.videoWall;
  if (!w) return null;
  const t = w.trussId ? show.trusses.find((x) => x.id === w.trussId) : null;
  return { x: t ? t.x : w.x, z: t ? t.z - 0.15 : w.z, angle: t?.angle || 0, width: w.width, height: w.height, bottom: w.bottom, bar: t || null };
}

/** Outline of the apron: straight back edge on the stage line, angled sides, narrower straight front. */
export function apronOutline(show: ShowState): { x: number; z: number }[] {
  const { width, apronDepth = 0, apronWidth, apronFront } = show.stage;
  if (apronDepth <= 0) return [];
  const back = Math.max(0.5, apronWidth || width), front = Math.max(0.2, Math.min(back, apronFront ?? back));
  return [{ x: -back / 2, z: 0 }, { x: back / 2, z: 0 }, { x: front / 2, z: apronDepth }, { x: -front / 2, z: apronDepth }];
}

/** The floor area the stage covers, including the apron. */
export function stageExtent(show: ShowState) {
  const { width, depth, apronDepth = 0, apronWidth = 0 } = show.stage;
  return { xMin: -Math.max(width, apronDepth ? apronWidth : 0) / 2, xMax: Math.max(width, apronDepth ? apronWidth : 0) / 2, zMin: -depth, zMax: apronDepth };
}

/** Named focus targets on the stage. `index`/`total` are the fixture's place in left-to-right order. */
export function focusTarget(name: string, show: ShowState, index: number, total: number, fixtureX: number): Vec3 {
  const { width, depth } = show.stage;
  switch (name) {
    case 'centre': return { x: 0, y: 0, z: -depth / 2 };
    case 'downstage': return { x: 0, y: 0, z: show.stage.apronDepth ? show.stage.apronDepth * 0.5 : -depth * 0.15 };
    case 'left': return { x: width * 0.3, y: 0, z: -depth / 2 };
    case 'right': return { x: -width * 0.3, y: 0, z: -depth / 2 };
    // Cross: each fixture lands on the mirror-image spot on the other side, so beams cross at centre.
    case 'cross': {
      const side = Math.abs(fixtureX) > 0.25 ? -Math.sign(fixtureX) : index % 2 ? -1 : 1;
      return { x: side * Math.max(width * 0.2, Math.min(width * 0.4, Math.abs(fixtureX))), y: 0, z: -depth / 2 };
    }
    // Crisscross: neighbours alternate sides, making a row of X shapes across the stage.
    case 'crisscross': return { x: (index % 2 ? -1 : 1) * width * 0.3, y: 0, z: -depth * 0.45 };
    case 'fan': return { x: total < 2 ? 0 : (index / (total - 1) - 0.5) * width * 0.9, y: 0, z: -depth * 0.3 };
    case 'audience': return { x: total < 2 ? 0 : (index / (total - 1) - 0.5) * width * 1.4, y: 1.6, z: 8 };
    case 'sky': return { x: fixtureX * 1.5, y: 40, z: -depth };
    default: return { x: 0, y: 0, z: -depth / 2 };
  }
}

/**
 * Rings and other closed shapes built from bars that meet end to end (a circular truss is a ring of short bars).
 * For each bar in one: the way its lights face when they are rigged square to the bar, pointing out of the ring —
 * add 180 for pointing in. Lights rigged like this all tilt out and in together, as they do on a real circle.
 */
export function ringFacing(trusses: Truss[]): Map<string, number> {
  const ends = (t: Truss) => [trussPoint(t, -t.length / 2), trussPoint(t, t.length / 2)];
  const meet = (a: Truss, b: Truss) => ends(a).some((p) => ends(b).some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 0.75)) && Math.abs(a.y - b.y) < 1.5;
  const seen = new Set<string>(), out = new Map<string, number>();
  for (const t of trusses) {
    if (seen.has(t.id)) continue;
    const group: Truss[] = [], todo = [t]; seen.add(t.id);
    while (todo.length) { const a = todo.pop()!; group.push(a); for (const b of trusses) if (!seen.has(b.id) && meet(a, b)) { seen.add(b.id); todo.push(b); } }
    // A ring: at least three bars, and every one of them meets two others.
    if (group.length < 3 || !group.every((a) => group.filter((b) => b !== a && meet(a, b)).length >= 2)) continue;
    const cx = group.reduce((s, a) => s + a.x, 0) / group.length, cz = group.reduce((s, a) => s + a.z, 0) / group.length;
    for (const a of group) {
      const r = (a.angle || 0) * DEG, outward = Math.sin(r) * (a.x - cx) + Math.cos(r) * (a.z - cz) >= 0;
      let yaw = (a.angle || 0) + (outward ? 0 : 180); yaw = ((yaw + 180) % 360 + 360) % 360 - 180;
      out.set(a.id, yaw);
    }
  }
  return out;
}
