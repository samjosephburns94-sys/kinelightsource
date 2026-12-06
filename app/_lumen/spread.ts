/**
 * Selection patterns (odd / even / thirds / halves) and fan & mirror for moving lights.
 */
import { fixturePosition } from './geometry';
import { editFixtures, getPanTilt } from './prog';
import { caps } from './roles';
import type { Fixture, Programmer, ShowState } from './types';

export type Pattern = 'all' | 'odd' | 'even' | 'third1' | 'third2' | 'third3' | 'left' | 'right' | 'reverse';
export const patternNames: [Pattern, string, string][] = [
  ['odd', 'Odd', '1st, 3rd, 5th…'], ['even', 'Even', '2nd, 4th, 6th…'],
  ['third1', '1/3', '1st, 4th, 7th…'], ['third2', '2/3', '2nd, 5th, 8th…'], ['third3', '3/3', '3rd, 6th, 9th…'],
  ['left', 'Left half', 'The first half'], ['right', 'Right half', 'The second half'], ['reverse', 'Reverse', 'The same lights, in the opposite order'],
  ['all', 'All', 'Back to every light you started with'],
];

/** Pick from `ids` (in their order) by a pattern. */
export function pickPattern(ids: number[], kind: Pattern): number[] {
  const n = ids.length, half = Math.ceil(n / 2);
  switch (kind) {
    case 'odd': return ids.filter((_, i) => i % 2 === 0);
    case 'even': return ids.filter((_, i) => i % 2 === 1);
    case 'third1': return ids.filter((_, i) => i % 3 === 0);
    case 'third2': return ids.filter((_, i) => i % 3 === 1);
    case 'third3': return ids.filter((_, i) => i % 3 === 2);
    case 'left': return ids.slice(0, half);
    case 'right': return ids.slice(n - half);
    case 'reverse': return [...ids].reverse();
    default: return [...ids];
  }
}

/** Moving lights in stage order, left to right as you look from the audience (then by fixture number). */
export function stageOrder(show: ShowState, fixtures: Fixture[]): Fixture[] {
  return fixtures.filter((f) => caps(f).hasPosition).map((f) => ({ f, x: fixturePosition(f, show).x })).sort((a, b) => a.x - b.x || a.f.fid - b.f.fid).map((o) => o.f);
}

export type FanShape = 'line' | 'middle';
/** Where a light sits in the fan: -1 at one end, +1 at the other ('line'), or 0 in the middle rising to 1 at both ends ('middle', a V). */
export function fanWeight(i: number, n: number, shape: FanShape): number {
  if (n < 2) return 0;
  const t = (i / (n - 1)) * 2 - 1;
  return shape === 'middle' ? Math.abs(t) : t;
}

export type PanTilt = { pan: number; tilt: number };
/** Each light's pan / tilt (0..1) right now. */
export function panTilts(prog: Programmer, fixtures: Fixture[]): Map<number, PanTilt> {
  return new Map(fixtures.map((f) => [f.id, getPanTilt(f, prog)]));
}

const write = (f: Fixture, v: number[], pan: number, tilt: number) => {
  const c = caps(f);
  const p = Math.round(Math.max(0, Math.min(1, pan)) * 65535), t = Math.round(Math.max(0, Math.min(1, tilt)) * 65535);
  v[c.pan] = p >> 8; if (c.panFine >= 0) v[c.panFine] = p & 255;
  v[c.tilt] = t >> 8; if (c.tiltFine >= 0) v[c.tiltFine] = t & 255;
};

/**
 * Fan from a starting point: each light moves away from where it was by its place in the fan. `pan` and `tilt` are
 * amounts (-1..1); a full amount spreads the ends by about a quarter of the light's travel each way.
 */
export function fanFrom(prog: Programmer, ordered: Fixture[], base: Map<number, PanTilt>, pan: number, tilt: number, shape: FanShape): Programmer {
  const n = ordered.length;
  return editFixtures(prog, ordered, (f, v, i) => {
    const b = base.get(f.id) || getPanTilt(f, prog), w = fanWeight(i, n, shape);
    write(f, v, b.pan + pan * 0.25 * w, b.tilt + tilt * 0.25 * w);
  });
}

/**
 * Mirror: the lights on one side copy the other side, flipped (pan turns the other way, tilt stays). Pairs go
 * outside-in: the far left with the far right, and so on; an odd one in the middle points straight.
 */
export function mirror(prog: Programmer, ordered: Fixture[], from: 'left' | 'right'): Programmer {
  const n = ordered.length, now = panTilts(prog, ordered);
  return editFixtures(prog, ordered, (f, v, i) => {
    const j = n - 1 - i;
    const source = from === 'left' ? i < j : i > j;
    if (source) return;
    if (i === j) { const own = now.get(f.id)!; write(f, v, 0.5, own.tilt); return; }
    const src = now.get(ordered[j].id)!;
    write(f, v, 1 - src.pan, src.tilt);
  });
}

/** Every light takes the first light's pan and tilt. */
export function alignAll(prog: Programmer, ordered: Fixture[]): Programmer {
  if (!ordered.length) return prog;
  const first = getPanTilt(ordered[0], prog);
  return editFixtures(prog, ordered, (f, v) => write(f, v, first.pan, first.tilt));
}
