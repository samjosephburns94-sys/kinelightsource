// Working with a channel's labelled DMX ranges: turning "rotate slow CW → fast CW", "index 0–360°", "gobo 3 shake"
// into controls (direction + speed, angle, shake speed) and back into the exact DMX value for each fixture.
import type { ChanRange } from './types';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * A rotation range's speed at its start and end (−1…1: + clockwise, − anticlockwise). From the library's numbers
 * when it has them, otherwise read from the label ("fast CW → slow CW", "CCW slow-fast", "stop").
 */
export function speedOf(r: ChanRange): [number, number] | null {
  if (r.s) return r.s;
  if (r.t !== 'rotate' && r.t !== 'shake') return null;
  const l = r.l.toLowerCase();
  if (/stop|no rot|static/.test(l) && !/fast|slow/.test(l)) return [0, 0];
  const dir = /ccw|anti|counter|reverse|\bleft\b|backward/.test(l) ? -1 : 1;
  const sign = r.t === 'shake' ? 1 : dir;
  const f = l.indexOf('fast'), s = l.indexOf('slow');
  if (f >= 0 && s >= 0) return f < s ? [sign, sign * 0.05] : [sign * 0.05, sign];
  if (f >= 0 || s >= 0 || r.t === 'shake' || /rot|spin|turn/.test(l)) return [sign * 0.05, sign]; // usual: slow → fast
  return null;
}

/** An index range's angles (degrees), from the library or the label ("0-360°", "index 0 → 540deg"). */
export function angleOf(r: ChanRange): [number, number] | null {
  if (r.a) return r.a;
  if (r.t !== 'index' && !/index|angle|position|deg|°/i.test(r.l)) return null;
  const m = r.l.match(/(-?\d+)\s*(?:°|deg)?\s*(?:→|-|–|to)\s*(-?\d+)\s*(?:°|deg)/i);
  if (m) return [Number(m[1]), Number(m[2])];
  return r.t === 'index' ? [0, 360] : null;
}

export type RotationParts = { cw: ChanRange[]; ccw: ChanRange[]; stop: ChanRange | null; index: ChanRange[] };

/** Split a channel's ranges into clockwise, anticlockwise, stop and index (fixed angle) ranges. */
export function rotationParts(ranges: ChanRange[]): RotationParts | null {
  const out: RotationParts = { cw: [], ccw: [], stop: null, index: [] };
  for (const r of ranges) {
    if (r.t === 'index' || (r.t !== 'rotate' && angleOf(r))) { out.index.push(r); continue; }
    if (r.t !== 'rotate') continue;
    const s = speedOf(r);
    if (!s) continue;
    if (s[0] === 0 && s[1] === 0) { if (!out.stop || r.d[1] - r.d[0] > out.stop.d[1] - out.stop.d[0]) out.stop = r; }
    else if (s[0] + s[1] > 0) out.cw.push(r); else out.ccw.push(r);
  }
  return out.cw.length || out.ccw.length || out.index.length ? out : null;
}

/** The DMX value that gives `speed` (0…1 of the fastest) in one of these same-direction ranges. */
export function dmxForSpeed(rs: ChanRange[], speed: number): number | null {
  if (!rs.length) return null;
  const want = clamp01(speed);
  let best: { v: number; miss: number } | null = null;
  for (const r of rs) {
    const s = speedOf(r)!.map(Math.abs) as [number, number];
    const lo = Math.min(...s), hi = Math.max(...s);
    const target = Math.max(lo, Math.min(hi, want)), miss = Math.abs(target - want);
    const t = s[1] === s[0] ? 0.5 : (target - s[0]) / (s[1] - s[0]);
    const v = Math.round(lerp(r.d[0], r.d[1], clamp01(t)));
    if (!best || miss < best.miss) best = { v, miss };
  }
  return best!.v;
}

/** The speed (0…1) a DMX value gives in a rotation or shake range. */
export function speedAt(r: ChanRange, v: number): number {
  const s = speedOf(r); if (!s) return 0;
  const t = r.d[1] === r.d[0] ? 0.5 : (v - r.d[0]) / (r.d[1] - r.d[0]);
  return Math.abs(lerp(s[0], s[1], clamp01(t)));
}

/** The DMX value for an angle (degrees) in index ranges, and the angle a value gives. */
export function dmxForAngle(rs: ChanRange[], deg: number): number | null {
  let best: { v: number; miss: number } | null = null;
  for (const r of rs) {
    const a = angleOf(r); if (!a) continue;
    const lo = Math.min(...a), hi = Math.max(...a), target = Math.max(lo, Math.min(hi, deg));
    const t = a[1] === a[0] ? 0 : (target - a[0]) / (a[1] - a[0]);
    const v = Math.round(lerp(r.d[0], r.d[1], clamp01(t)));
    const miss = Math.abs(target - deg);
    if (!best || miss < best.miss) best = { v, miss };
  }
  return best?.v ?? null;
}
export function angleAt(r: ChanRange, v: number): number {
  const a = angleOf(r); if (!a) return 0;
  const t = r.d[1] === r.d[0] ? 0 : (v - r.d[0]) / (r.d[1] - r.d[0]);
  return Math.round(lerp(a[0], a[1], clamp01(t)));
}

/** The shake ranges for a slot on a wheel (by slot number, or by the slot's name in the label). */
export function shakesFor(ranges: ChanRange[], slot: ChanRange): ChanRange[] {
  return ranges.filter((r) => r.t === 'shake' && ((slot.n != null && r.n === slot.n) || (r.n == null && r.l.toLowerCase().startsWith(slot.l.toLowerCase() + ' '))));
}

/**
 * Read a DMX table pasted from a fixture manual, one range per line — "0-9 Open", "10 – 19: Gobo 1",
 * "128-189 Rotate fast CW → slow CW", "190-193 Stop", "194-255 index 0-360°" — into labelled ranges.
 */
export function parseRangeTable(text: string): ChanRange[] {
  const out: ChanRange[] = [];
  for (const raw of text.split(/\n/)) {
    const m = raw.trim().match(/^(\d{1,3})\s*(?:-|–|—|to|…|\.\.)\s*(\d{1,3})\s*[:\t,;|-]*\s*(.*)$/i) || raw.trim().match(/^(\d{1,3})()\s*[:\t,;|-]+\s*(.*)$/);
    if (!m) continue;
    const a = Math.min(255, Number(m[1])), b = m[2] === '' ? a : Math.min(255, Number(m[2])), l = (m[3] || '').trim() || `${a}–${b}`;
    const lc = l.toLowerCase();
    const t: ChanRange['t'] = /shake|wobble|scratch/.test(lc) ? 'shake'
      : /index|angle|position|°|deg/.test(lc) && !/rot.*(fast|slow)|(fast|slow).*rot/.test(lc) ? 'index'
      : /rot|spin|stop|turn|cw|ccw/.test(lc) ? 'rotate'
      : /^open|no gobo|white/.test(lc) ? 'open'
      : /strobe|pulse|flash/.test(lc) ? 'strobe'
      : /closed|blackout/.test(lc) ? 'closed'
      : /prism|facet/.test(lc) ? 'prism'
      : /gobo|slot|colou?r|frost|effect|anim/.test(lc) ? 'slot' : 'other';
    const r: ChanRange = { d: [Math.min(a, b), Math.max(a, b)], t, l: l.slice(0, 48) };
    const n = lc.match(/(?:gobo|slot)\s*(\d+)/);
    if (n && (t === 'slot' || t === 'shake' || t === 'rotate')) r.n = Number(n[1]);
    out.push(r);
  }
  return out;
}
