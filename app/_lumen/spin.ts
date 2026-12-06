import { fixtureRoles, neutralValue } from './roles';
import type { ChanRange, Fixture } from './types';

/** Fastest endless pan / tilt shown in the views, in turns a second. */
const MAX_TURNS = 0.75;

/** How fast a spin channel's value turns the head: turns a second, + one way, − the other, 0 stopped. */
export function spinRate(f: Fixture, i: number, value: number): number {
  const rs: ChanRange[] | undefined = f.ranges?.[i];
  if (rs?.length) {
    const stop = neutralValue(rs);
    const r = rs.filter((x) => value >= x.d[0] && value <= x.d[1]).sort((a, b) => (a.d[1] - a.d[0]) - (b.d[1] - b.d[0]))[0];
    if (!r || (stop != null && stop >= r.d[0] && stop <= r.d[1])) return 0;
    const t = r.d[1] > r.d[0] ? (value - r.d[0]) / (r.d[1] - r.d[0]) : 0;
    if (r.s) return MAX_TURNS * (r.s[0] + (r.s[1] - r.s[0]) * t);
    const l = r.l.toLowerCase();
    const dir = /ccw|counter|anti|left|reverse|backward|\bl\b/.test(l) ? -1 : /cw|right|forward|rot|spin|turn|\br\b/.test(l) ? 1 : 0;
    if (!dir) return 0;
    const mag = /fast\W*(>|-|to|→)\W*slow/.test(l) ? 1 - t * 0.93 : /slow\W*(>|-|to|→)\W*fast/.test(l) ? 0.07 + t * 0.93 : 0.5;
    return dir * mag * MAX_TURNS;
  }
  // No labelled ranges: its home is "stop", one side turns one way, the other side the other, faster further out.
  const home = f.homeValues?.[i] ?? 0, dv = value - home;
  if (Math.abs(dv) < 4) return 0;
  const room = dv > 0 ? 255 - home : home;
  return Math.sign(dv) * Math.min(1, Math.abs(dv) / Math.max(1, room)) * MAX_TURNS;
}

/** Keeps each light's endless pan / tilt turning in the views: extra degrees of pan and tilt to add to where it points. */
export class SpinSim {
  private s = new Map<number, { pan: number; tilt: number; t: number }>();
  step(f: Fixture, v: number[], now: number): { pan: number; tilt: number } {
    const roles = fixtureRoles(f);
    let ratePan = 0, rateTilt = 0;
    roles.forEach((r, i) => {
      if (r !== 'spin') return;
      const rate = spinRate(f, i, v[i] || 0);
      if (/tilt/i.test(f.channelNames[i] || '')) rateTilt += rate; else ratePan += rate;
    });
    let st = this.s.get(f.id);
    if (!ratePan && !rateTilt) { if (st) this.s.delete(f.id); return { pan: 0, tilt: 0 }; }
    if (!st) { st = { pan: 0, tilt: 0, t: now }; this.s.set(f.id, st); }
    const dt = Math.max(0, Math.min(0.1, (now - st.t) / 1000)); st.t = now;
    st.pan = (st.pan + ratePan * 360 * dt) % 360; st.tilt = (st.tilt + rateTilt * 360 * dt) % 360;
    return { pan: st.pan, tilt: st.tilt };
  }
}
