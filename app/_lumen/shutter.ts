import { isPulseOpen } from './roles';
import type { ChanRange, Fixture } from './types';

/**
 * What a light's shutter is doing, for the views: open, closed, or flashing (a strobe, a pulse, a random strobe) and
 * how fast. Read from the light's own channel table when it has one — "Open" at 11–20 on one light is a strobe on
 * another — and only guessed from the value when the library gives no table.
 */
export type ShutterNow = { kind: 'open' | 'closed' | 'strobe' | 'pulse' | 'random'; /** Flashes a second (0 when open or closed). */ hz: number };

const OPEN: ShutterNow = { kind: 'open', hz: 0 }, CLOSED: ShutterNow = { kind: 'closed', hz: 0 };
const frac = (x: number) => x - Math.floor(x);

/** How far through a range the value is, 0…1 in the direction the effect speeds up (the label, or its speeds, say which). */
function speedIn(r: ChanRange, value: number): number {
  const t = r.d[1] > r.d[0] ? (value - r.d[0]) / (r.d[1] - r.d[0]) : 0.5;
  if (r.s) return Math.max(0, Math.min(1, Math.abs(r.s[0] + (r.s[1] - r.s[0]) * t)));
  return /fast\W*(>|-|to|→)\W*slow/i.test(r.l) ? 1 - t : t;
}

function flashing(r: ChanRange, value: number): ShutterNow {
  const l = r.l.toLowerCase(), k = speedIn(r, value);
  if (/rand|rnd/.test(l)) return { kind: 'random', hz: 2 + k * 10 };
  if (/puls|ramp|lightning|burst/.test(l)) return { kind: 'pulse', hz: 0.5 + k * 4.5 };
  return { kind: 'strobe', hz: 1 + k * 19 };
}

/** What the shutter channel `i` of a light is doing at `value` (0–255). */
export function shutterAt(f: Fixture, i: number, value: number): ShutterNow {
  const rs = f.ranges?.[i];
  if (rs?.length) {
    // The setting the value is on: the narrowest labelled range holding it.
    const hit = rs.filter((r) => value >= r.d[0] && value <= r.d[1]).sort((a, b) => (a.d[1] - a.d[0]) - (b.d[1] - b.d[0]))[0];
    if (!hit) {
      // Between two labelled settings: tables leave gaps ("Closed" at 0, "Open" at 32). A gap after "Closed" is still
      // closed; any other gap is open, which is what the gaps between strobe ranges are on these lights.
      const below = rs.filter((r) => r.d[1] < value).sort((a, b) => b.d[1] - a.d[1])[0];
      return below?.t === 'closed' ? CLOSED : OPEN;
    }
    if (hit.t === 'closed') return CLOSED;
    if (hit.t === 'open') return isPulseOpen(hit) ? flashing(hit, value) : OPEN;
    if (hit.t === 'strobe') return flashing(hit, value);
    const l = hit.l.toLowerCase();
    if (/clos|black ?out|dark/.test(l)) return CLOSED;
    if (/strob|flash|puls|rand|rnd/.test(l) && !/\b(off|no|stop)\b/.test(l)) return flashing(hit, value);
    return OPEN;
  }
  // No table. A shutter (it rests high: open at the top, closed at 0, strobes in between) or a strobe-speed channel
  // (it rests at 0: no strobe at 0, faster the higher it goes).
  const home = f.homeValues?.[i] ?? 0;
  if (Math.abs(value - home) < 3) return OPEN;
  if (value < 8) return home >= 128 ? CLOSED : OPEN;
  return { kind: 'strobe', hz: 2 + (value / 255) * 16 };
}

/** How much light is getting through at `now` (ms): 1 open, 0 closed or between flashes, in between on a pulse. */
export function shutterLevel(s: ShutterNow, now: number, seed = 0): number {
  if (s.kind === 'open') return 1;
  if (s.kind === 'closed') return 0;
  if (!now) return 1;   // a still picture (a look's thumbnail) shows a flashing light lit
  const ph = frac((now / 1000) * s.hz);
  if (s.kind === 'pulse') return 0.5 + 0.5 * Math.cos(ph * Math.PI * 2);
  if (s.kind === 'random') { const n = Math.floor((now / 1000) * s.hz * 2), x = Math.sin((n + 1) * 12.9898 + seed * 78.233) * 43758.5453; return frac(x) > 0.62 ? 1 : 0; }
  return ph <= 0.3 ? 1 : 0;
}
