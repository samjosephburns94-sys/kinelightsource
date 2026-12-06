import { editFixtures } from './prog';
import { baseValues } from './engine';
import { fixtureRoles } from './roles';
import type { Fixture, Programmer } from './types';

/**
 * Framing shutters: four blades round the gate, each pushed in from its side. A fixture either has two channels per
 * blade (its A and B ends, like the Ayrton Diablo: 0 = out, 255 = in) or one for how far in and one for its angle
 * (128 = straight), plus one turning the whole system (128 = straight).
 */
export type Blade = { n: number; a?: number; b?: number; ins?: number; ang?: number };
export type Framing = { blades: Blade[]; rot: number | null };

export function framingOf(f: Fixture): Framing | null {
  const roles = fixtureRoles(f), blades = new Map<number, Blade>();
  let rot: number | null = null;
  roles.forEach((r, i) => {
    if (r !== 'blade' && r !== 'bladeAngle') return;
    const name = (f.channelNames[i] || '').toLowerCase();
    const m = name.match(/(\d)\s*([ab](?![a-z]))?(?!\d)/);
    if (!m) { if (r === 'bladeAngle' && rot == null) rot = i; return; }
    const n = Number(m[1]); if (n < 1 || n > 4) return;
    const b = blades.get(n) || { n }; blades.set(n, b);
    if (r === 'bladeAngle') b.ang = i;
    else if (m[2] === 'a') b.a = i;
    else if (m[2] === 'b') b.b = i;
    else b.ins = i;
  });
  if (!blades.size) return null;
  return { blades: [...blades.values()].sort((x, y) => x.n - y.n), rot };
}

/** How far each end of a blade is in (0 = out, 1 = fully in). */
export function bladeEnds(v: number[], b: Blade): [number, number] {
  if (b.a != null || b.b != null) { const a = (v[b.a ?? b.b!] || 0) / 255, bb = (v[b.b ?? b.a!] || 0) / 255; return [a, bb]; }
  const ins = (v[b.ins ?? -1] || 0) / 255, tilt = b.ang != null ? ((v[b.ang] ?? 128) - 128) / 255 : 0;
  return [Math.max(0, Math.min(1, ins - tilt)), Math.max(0, Math.min(1, ins + tilt))];
}

/**
 * The Framing card's picture, in its own units (a 240-wide drawing): the gate is the square from G0 to G1 round the
 * centre C, the beam the circle of radius BEAM in it. A blade at 0 sits on the gate's edge and at 100% has come REACH
 * in; its edge is drawn OVER past the gate each side. The Rotate slider turns the whole system TURN degrees each way.
 * The 3D view cuts the beam from these same numbers, so it shows what the card shows.
 */
export const FRAME = { G0: 24, G1: 216, C: 120, REACH: 132, BEAM: 92, OVER: 14, TURN: 45 } as const;

/**
 * A straight cut across the beam: light is kept where nx·x + ny·y < o. In the Framing card's picture: x to the right,
 * y down, the middle of the beam at 0,0 and its edge (iris open) at 1.
 */
export type BladeCut = [nx: number, ny: number, o: number];

/**
 * The blades that are in, as cuts across the beam — exactly as the Framing card draws them: blade 1 comes in from the
 * top of the picture, 2 from the right, 3 from the bottom, 4 from the left; end A is the left end of a blade as it
 * comes in and end B its right; the whole system turns clockwise as Rotate goes up. Null when the light has no blades
 * or none of them reaches the beam.
 */
export function bladeCuts(f: Fixture, v: number[]): BladeCut[] | null {
  const fr = framingOf(f); if (!fr) return null;
  const turn = fr.rot != null ? (((v[fr.rot] ?? 128) - 128) / 127) * FRAME.TURN : 0;
  const reach = ((FRAME.G1 - FRAME.G0) / 2 + FRAME.OVER) / FRAME.BEAM;
  const edge = (depth: number) => (FRAME.G0 + depth * FRAME.REACH - FRAME.C) / FRAME.BEAM;
  const out: BladeCut[] = [];
  for (const b of fr.blades) {
    const [a, bb] = bladeEnds(v, b);
    // The blade's edge runs from its A end (left, at -reach) to its B end (right, at +reach); the blade is above it.
    const ya = edge(a), yb = edge(bb), slope = (yb - ya) / (2 * reach), len = Math.hypot(slope, 1);
    const nx = slope / len, ny = -1 / len, o = nx * -reach + ny * ya;
    if (o >= 1) continue;   // its edge doesn't reach the beam
    const ang = ((((b.n - 1) % 4) * 90 + turn) * Math.PI) / 180, c = Math.cos(ang), s = Math.sin(ang);
    out.push([nx * c - ny * s, nx * s + ny * c, o]);
  }
  return out.length ? out : null;
}

/**
 * The beam's shape with the blades in: the circle (1 = its edge) cut by each blade, as the corners of a polygon going
 * round once. `gate` is how far the iris has closed the beam (1 = open): the blades sit in the full gate, so a smaller
 * beam is cut less. Empty when the blades let nothing through.
 */
export function framedOutline(cuts: BladeCut[], gate = 1, steps = 48): [number, number][] {
  let poly: [number, number][] = Array.from({ length: steps }, (_, k) => { const a = (k / steps) * Math.PI * 2; return [Math.cos(a), Math.sin(a)] as [number, number]; });
  for (const [nx, ny, o0] of cuts) {
    const o = o0 / Math.max(0.05, gate), next: [number, number][] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const dp = nx * p[0] + ny * p[1] - o, dq = nx * q[0] + ny * q[1] - o;
      if (dp < 0) next.push(p);
      if ((dp < 0) !== (dq < 0)) { const t = dp / (dp - dq); next.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
    if (next.length < 3) return [];
    poly = next;
  }
  return poly;
}

const clamp255 = (x: number) => Math.max(0, Math.min(255, Math.round(x)));

/** Put blade `n`'s ends at `ends` (0..1) on every selected fixture that has it. */
export function setBlade(prog: Programmer, fixtures: Fixture[], n: number, ends: [number, number]): Programmer {
  const fx = fixtures.filter((f) => framingOf(f)?.blades.some((b) => b.n === n));
  return editFixtures(prog, fx, (f, v) => {
    const b = framingOf(f)!.blades.find((x) => x.n === n)!;
    const [a, bb] = ends;
    if (b.a != null || b.b != null) { if (b.a != null) v[b.a] = clamp255(a * 255); if (b.b != null) v[b.b] = clamp255(bb * 255); return; }
    if (b.ins != null) v[b.ins] = clamp255(((a + bb) / 2) * 255);
    if (b.ang != null) v[b.ang] = clamp255(128 + ((bb - a) / 2) * 255);
  });
}

/** Turn the whole framing system: −1 … 1 (0 = straight). */
export function setFramingRotation(prog: Programmer, fixtures: Fixture[], amount: number): Programmer {
  const fx = fixtures.filter((f) => framingOf(f)?.rot != null);
  return editFixtures(prog, fx, (f, v) => { v[framingOf(f)!.rot!] = clamp255(128 + amount * 127); });
}

/** All blades out and straight, the system straight. */
export function openFraming(prog: Programmer, fixtures: Fixture[]): Programmer {
  const fx = fixtures.filter((f) => framingOf(f));
  return editFixtures(prog, fx, (f, v) => {
    const fr = framingOf(f)!;
    for (const b of fr.blades) { for (const i of [b.a, b.b, b.ins]) if (i != null) v[i] = 0; if (b.ang != null) v[b.ang] = 128; }
    if (fr.rot != null) v[fr.rot] = 128;
  });
}

/** Where the first framed fixture's blades are now. */
export function framingState(f: Fixture, prog: Programmer) {
  const fr = framingOf(f); if (!fr) return null;
  const v = baseValues(f, prog);
  return { blades: fr.blades.map((b) => ({ n: b.n, ends: bladeEnds(v, b) })), rot: fr.rot != null ? ((v[fr.rot] ?? 128) - 128) / 127 : null };
}
