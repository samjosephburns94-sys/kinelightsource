import { bladeCuts, type BladeCut } from './framing';
import { fixtureRoles, neutralValue } from './roles';
import { spinRate } from './spin';
import type { ChanRange, Fixture } from './types';

/**
 * What a light's beam looks like beyond colour and size, read from its channels for the visualiser:
 *  - the gobo it's on (the wheel slot's name and picture), turning (gobo rotation: speed, or a fixed index angle)
 *    or shaking,
 *  - the prism: how many copies (its facets, e.g. "3-facet", "5 facet", "linear 4") laid round in a ring or along
 *    a line, and how fast the prism turns,
 *  - iris (smaller beam), frost and focus (softer edge),
 *  - the framing blades that are in, as straight cuts across the beam (as the Framing card draws them).
 * A prism splits the beam into one image per facet, each pushed out from the middle; a circular prism lays them
 * round the beam, a linear one along a line; turning the prism turns the pattern round the middle.
 */
export type BeamLook = {
  /** `channel` is the wheel it's on (the channel's name): a light's own gobo pictures are kept per wheel. */
  gobo: { label: string; res?: string; seed: number; channel: string } | null;
  /** Gobo angle, degrees. */ goboAngle: number;
  prism: { n: number; linear: boolean; angle: number } | null;
  /** 0 = sharp … 1 = very soft. */ soft: number;
  /** 1 = open … small = closed down. */ iris: number;
  /** A profile / spot (it has a gobo, focus or iris) throws a hard edge; a wash or par a soft one. */ hardEdge: boolean;
  /** The framing blades that cut the beam (see `bladeCuts`), or null. */ blades: BladeCut[] | null;
};

type State = { gobo: number; prism: number; t: number };
const state = new Map<number, State>();

/** The setting a value is on: the narrowest labelled range holding it (so a catch-all range never wins). */
const inRange = (rs: ChanRange[] | undefined, v: number) => rs?.filter((r) => v >= r.d[0] && v <= r.d[1]).sort((a, b) => (a.d[1] - a.d[0]) - (b.d[1] - b.d[0]))[0];

/** Facets and layout of a prism from its label ("3-facet prism", "Prism 2 (linear 4)", "6 Facet Prism"). */
function prismShape(label: string): { n: number; linear: boolean } {
  const l = label.toLowerCase();
  const n = Number(l.match(/(\d+)\s*-?\s*(?:facets?|fold|faces?|x\b|way)/)?.[1] || l.match(/(?:facets?|prism)\s*(\d+)/)?.[1] || 3);
  return { n: Math.max(2, Math.min(8, n || 3)), linear: /linear|line|bar\b|row/.test(l) };
}

export function beamLook(f: Fixture, v: number[], now: number): BeamLook {
  const roles = fixtureRoles(f);
  let st = state.get(f.id);
  if (!st) { st = { gobo: 0, prism: 0, t: now }; state.set(f.id, st); }
  const dt = Math.max(0, Math.min(0.1, (now - st.t) / 1000)); st.t = now;
  let gobo: BeamLook['gobo'] = null, shake = 0, index: number | null = null, goboRate = 0;
  let prismIn: { n: number; linear: boolean } | null = null, prismRate = 0;
  let iris = 1, frost = 0, focus = 0.5, hardEdge = false;
  // A channel the library files under "other" whose settings include a prism or frost (a Clay Paky "Effect" wheel).
  let effectChan = '';
  f.channelNames.forEach((name, i) => {
    const r = roles[i], value = v[i] || 0, rs = f.ranges?.[i];
    const isPrismName = /prism/i.test(name);
    if (r === 'gobo' || r === 'iris' || (r === 'focus' && !/auto/i.test(name))) hardEdge = true;
    if (r === 'gobo' && !isPrismName && !gobo) {
      const hit = inRange(rs, value);
      if (hit && (hit.t === 'slot' || hit.t === 'shake') && !/^open/i.test(hit.l)) {
        gobo = { label: hit.l.replace(/\s*shake.*$/i, ''), res: hit.g, seed: hit.n ?? Math.round(hit.d[0] / 8), channel: name };
        if (hit.t === 'shake') shake = 0.4 + 0.6 * (hit.s ? (hit.s[0] + hit.s[1]) / 2 : 0.5);
      } else if (!rs?.length && value > 10) gobo = { label: `Gobo ${Math.round(value / 32) + 1}`, seed: Math.round(value / 32), channel: name };
    } else if (r === 'goboRotation' && !isPrismName) {
      const hit = inRange(rs, value);
      if (hit?.t === 'index' && hit.a) index = hit.a[0] + (hit.a[1] - hit.a[0]) * ((value - hit.d[0]) / Math.max(1, hit.d[1] - hit.d[0]));
      else if (hit?.t === 'index') index = ((value - hit.d[0]) / Math.max(1, hit.d[1] - hit.d[0])) * 360;
      else goboRate += spinRate(f, i, value);
    } else if (r === 'prism' || (isPrismName && (r === 'gobo' || r === 'generic' || r === 'goboRotation'))) {
      const hit = inRange(rs, value), rotating = /rot|spin|index/i.test(name) && !/^prism\s*\d*$/i.test(name.trim());
      if (rotating) { prismRate += spinRate(f, i, value); return; }
      if (hit) { if (hit.t === 'prism' || (/prism|facet/i.test(hit.l) && hit.t !== 'open' && neutralValue([hit]) == null)) prismIn = prismShape(`${hit.l} ${name}`); }
      else if (value > 20) prismIn = prismShape(name);
    } else if (r === 'iris') iris = 1 - (value / 255) * 0.8;
    else if (r === 'frost') frost = Math.max(frost, value / 255);
    else if (r === 'focus' && !/auto/i.test(name)) focus = value / 255;
    else if (r === 'generic' && rs?.length) {
      // An effect wheel: the setting it's on says what is in the beam.
      const hit = inRange(rs, value);
      if (hit && (hit.t === 'prism' || (hit.t === 'shake' && /prism/i.test(hit.l)))) { prismIn = prismShape(`${hit.l} ${name}`); effectChan = name; }
      else if (hit && hit.t !== 'open' && /frost/i.test(hit.l)) frost = Math.max(frost, 1);
    }
  });
  // …and the channel that turns that effect ("Effect Rot" beside "Effect") turns the prism.
  if (effectChan) f.channelNames.forEach((name, i) => { if (roles[i] === 'generic' && name !== effectChan && name.toLowerCase().startsWith(effectChan.toLowerCase() + ' ') && /rot|spin|index/i.test(name)) prismRate += spinRate(f, i, v[i] || 0); });
  const blades = bladeCuts(f, v);
  if (blades) hardEdge = true;
  if (index != null) st.gobo = index; else st.gobo = (st.gobo + goboRate * 360 * dt) % 360;
  st.prism = (st.prism + prismRate * 360 * dt) % 360;
  const wobble = shake ? Math.sin(now / 1000 * Math.PI * 2 * (1 + shake * 3)) * 12 * shake : 0;
  const soft = Math.min(1, frost + Math.abs(focus - 0.5) * 0.5);
  return { gobo, goboAngle: st.gobo + wobble, prism: prismIn ? { ...(prismIn as { n: number; linear: boolean }), angle: st.prism } : null, soft, iris, hardEdge, blades };
}
