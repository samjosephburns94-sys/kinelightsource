import { panRange, tiltRange } from './geometry';
import type { Fixture } from './types';

// Moving heads have motors: they can't jump to a new position, they accelerate, travel at their top speed and slow
// down again. Small, light fixtures (beams, minis) are quick; big, heavy ones (1200 W spots, profiles) are slow.
// The stage view uses this so what you see moves the way the real lights will.

export type MotorClass = 'fast' | 'medium' | 'slow';
export const motorClasses: [MotorClass, string][] = [['fast', 'Fast (small, light)'], ['medium', 'Medium'], ['slow', 'Slow (big, heavy)']];
/** Top speed (degrees a second) and acceleration (degrees a second²) for pan and tilt. */
const specs: Record<MotorClass, { pan: number; tilt: number; acc: number }> = {
  fast: { pan: 380, tilt: 320, acc: 1500 },
  medium: { pan: 240, tilt: 200, acc: 750 },
  slow: { pan: 150, tilt: 125, acc: 380 },
};

/** A fixture's motor class: what you set, else from its weight, else a guess from its name. */
export function motorClass(f: Fixture): MotorClass {
  if (f.motorSpeed) return f.motorSpeed;
  if (f.weight) return f.weight <= 9 ? 'fast' : f.weight <= 20 ? 'medium' : 'slow';
  const n = `${f.manufacturer} ${f.model} ${f.name}`.toLowerCase();
  if (/\b(beam|mini|micro|nano|pico|tiny|scan|led ?beam|5r|7r|sharpy|pointe|spiider|b-eye|ray|zoom ?wash ?mini|pixel)\b|\b(60|75|90|100|150|200|230|250)\s?w?\b/.test(n)) return 'fast';
  if (/\b(1200|1500|1700|2000|2500|bmfl|viper|mega|tarrantula|forte|esprite|t1|t2|ellipsoidal|profile|framing)\b/.test(n)) return 'slow';
  return 'medium';
}

type State = { pan: number; tilt: number; vp: number; vt: number; t: number };
/** Follows each fixture's pan / tilt target the way its motors would. Values in and out are 0..1 like DMX. */
export class MotorSim {
  private s = new Map<number, State>();
  step(f: Fixture, pan: number, tilt: number, now: number): { pan: number; tilt: number } {
    const P = panRange(f), T = tiltRange(f), sp = specs[motorClass(f)];
    const tp = pan * P, tt = tilt * T;
    let st = this.s.get(f.id);
    if (!st) { st = { pan: tp, tilt: tt, vp: 0, vt: 0, t: now }; this.s.set(f.id, st); }
    const dt = Math.max(0, Math.min(0.1, (now - st.t) / 1000)); st.t = now;
    const axis = (pos: number, vel: number, target: number, vmax: number) => {
      const err = target - pos;
      // Fastest speed from which it can still stop on the target, capped at the motor's top speed.
      const want = Math.sign(err) * Math.min(vmax, Math.sqrt(2 * sp.acc * Math.abs(err)));
      const dv = want - vel, nv = vel + Math.sign(dv) * Math.min(Math.abs(dv), sp.acc * dt);
      const np = pos + nv * dt;
      // Reaching (or passing) the target this step: stop on it.
      return Math.abs(target - np) < 0.05 || Math.sign(target - np) !== Math.sign(err) ? [target, 0] : [np, nv];
    };
    [st.pan, st.vp] = axis(st.pan, st.vp, tp, sp.pan);
    [st.tilt, st.vt] = axis(st.tilt, st.vt, tt, sp.tilt);
    return { pan: st.pan / P, tilt: st.tilt / T };
  }
}
