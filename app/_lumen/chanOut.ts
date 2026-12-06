/**
 * Channel corrections (Fixture window → Channels): flip, limits and nudge, applied to what's sent — and so to the 3D
 * view, which draws what's sent. 16-bit channels (with a fine channel) are corrected as one value.
 */
import { caps, fixtureRoles } from './roles';
import type { ChanOut, Fixture, Role } from './types';

/** Channels where flipping / limiting / nudging makes sense (smooth ranges, not wheels or slot pickers). */
export const correctable = new Set<Role>(['intensity', 'red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cyan', 'magenta', 'yellow', 'cto', 'zoom', 'focus', 'iris', 'frost', 'speed', 'blade', 'bladeAngle', 'generic', 'control']);

/** The fine channel that goes with channel i, if any. */
export function fineOf(f: Fixture, i: number): number {
  const roles = fixtureRoles(f), c = caps(f);
  if (roles[i + 1] === 'fine') return i + 1;
  if (i === c.pan && c.panFine >= 0) return c.panFine;
  if (i === c.tilt && c.tiltFine >= 0) return c.tiltFine;
  const k = c.intensity.indexOf(i); if (k >= 0 && c.intensityFine[k] != null && c.intensityFine[k]! >= 0) return c.intensityFine[k]!;
  return -1;
}

export const hasCorrection = (o?: ChanOut) => !!o && (!!o.flip || (o.min != null && o.min > 0) || (o.max != null && o.max < 255) || !!o.nudge);

/** One channel's value after its correction (0..65535 when it has a fine channel, else 0..255 × 257). */
function correct16(x: number, o: ChanOut): number {
  let y = o.flip ? 65535 - x : x;
  if (o.nudge) y += Math.round(o.nudge * 257);
  const lo = Math.round((o.min ?? 0) * 257), hi = Math.round((o.max ?? 255) * 257);
  return Math.max(Math.min(lo, hi), Math.min(Math.max(lo, hi), y));
}

/** The values with this fixture's corrections applied (the same array, changed, when it has any). */
export function applyOut(f: Fixture, v: number[]): number[] {
  const out = f.out; if (!out) return v;
  for (const key of Object.keys(out)) {
    const i = Number(key), o = out[i]; if (!hasCorrection(o) || i >= v.length) continue;
    const fi = fineOf(f, i);
    if (fi >= 0 && fi < v.length) { const x = correct16(v[i] * 256 + v[fi], o); v[i] = x >> 8; v[fi] = x & 255; }
    else v[i] = Math.round(correct16(Math.round(v[i] * 257), o) / 257);
  }
  return v;
}

/** Parked channels, put over the values last of all (the same array, changed): they're sent whatever else is going on. */
export function applyPark(f: Fixture, v: number[]): number[] {
  const park = f.park; if (!park) return v;
  for (const key of Object.keys(park)) { const i = Number(key); if (i >= 0 && i < v.length) v[i] = Math.max(0, Math.min(255, Math.round(park[i]))); }
  return v;
}

/** Park channel i at `value`, or unpark it (null). Its fine channel, if it has one, is parked (at 0) and unparked with it. */
export function parkChannel(f: Fixture, i: number, value: number | null): Fixture {
  const park = { ...(f.park || {}) }, fi = fineOf(f, i);
  if (value == null) { delete park[i]; if (fi >= 0) delete park[fi]; }
  else { park[i] = Math.max(0, Math.min(255, Math.round(value))); if (fi >= 0) park[fi] = 0; }
  return { ...f, park: Object.keys(park).length ? park : undefined };
}

/** Channels that only go along with another one (the fine half of a 16-bit channel). */
export function fineChannels(f: Fixture): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i < f.channels; i++) { const fi = fineOf(f, i); if (fi >= 0) out.add(fi); }
  return out;
}

/** How many channels a light has parked (a 16-bit channel counts once). */
export function parkedCount(f: Fixture): number {
  if (!f.park) return 0;
  const fines = fineChannels(f);
  return Object.keys(f.park).filter((k) => !fines.has(Number(k))).length;
}
