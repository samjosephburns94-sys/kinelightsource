/**
 * Beat analysis of a whole track: where every beat falls, from the first bar to the last, and the stretches of the
 * track that hold one tempo (a musical number changes tempo as it goes; a fixed BPM laid over it drifts out).
 *
 * The listening itself (onset strength → tempo second by second → beats by dynamic programming) runs in a worker,
 * public/beats/worker.js, so the lights never wait for it. This file turns its beats into tempo sections and answers
 * "which beat is the track on now?".
 */
export type TempoSection = { /** Seconds. */ from: number; to: number; bpm: number; /** How many beats it holds. */ beats: number; /** No BPM here: the beats are uneven (a held note, free time between numbers) or there's no music at all. The BPM given is only the average of what was counted. */ free?: boolean; /** No music in it: a voice on its own, speech, or silence. */ noMusic?: boolean; /** Its beats were put on a dead-even grid (a machine-steady number); otherwise they follow the music beat by beat. */ grid?: boolean; /** Set by hand in Media (a count changed, taps used, marked as having a beat or none): re-analysing leaves it alone. */ yours?: boolean };
export type BeatMap = {
  v: 1; madeAt: string; duration: number;
  /** Every beat, in seconds from the start of the file. */
  beats: number[];
  /** Stretches that hold one tempo, in order, covering the track from its first beat to its last. */
  sections: TempoSection[];
  /** The tempo most of the track is at. */
  bpm: number;
  /** The stretches with no music in them (a voice on its own, speech, silence), [from, to] in seconds. They have no BPM. */
  quiet?: [number, number][];
  /** The stretches whose beats were put on a dead-even grid. */
  grid?: [number, number][];
  /** Stretches marked by hand: 'beat' = there is a beat here (whatever the analysis thought), 'none' = no BPM here. */
  marks?: { from: number; to: number; kind: 'beat' | 'none' }[];
  /** Stretches changed by hand (count, taps, marks): analysing again keeps their beats. */
  locks?: [number, number][];
  /** Which beat is the first of a bar: beat numbers that leave this remainder when divided by 4 (0 = the first beat found). */
  bar1?: number;
};
/** Everything in a map besides its beats and what's worked out from them. */
export type MapExtras = Pick<BeatMap, 'quiet' | 'grid' | 'marks' | 'locks' | 'bar1'>;
const extrasOf = (m: MapExtras): MapExtras => ({ ...(m.quiet?.length ? { quiet: m.quiet } : {}), ...(m.grid?.length ? { grid: m.grid } : {}), ...(m.marks?.length ? { marks: m.marks } : {}), ...(m.locks?.length ? { locks: m.locks } : {}), ...(m.bar1 ? { bar1: m.bar1 } : {}) });

const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * The stretches that hold one tempo. A new one starts where the tempo has moved more than `tolerance` (4%) from the
 * stretch it's in and stays moved for six beats; stretches shorter than eight beats join their nearer neighbour.
 */
export function tempoSections(beats: number[], tolerance = 0.04, quiet: [number, number][] = []): TempoSection[] {
  if (beats.length < 3) return [];
  const gaps = beats.slice(1).map((t, i) => t - beats[i]);
  const local = gaps.map((_, k) => median(gaps.slice(Math.max(0, k - 2), k + 3)));
  const tol = Math.log(1 + tolerance), HOLD = 6, MIN = 8;
  let cuts = [0], ref = median(local.slice(0, 8)), run = 0;
  for (let k = 1; k < local.length; k++) {
    if (Math.abs(Math.log(local[k] / ref)) > tol) run++; else { run = 0; const from = cuts[cuts.length - 1]; if ((k - from) % 4 === 0) ref = median(gaps.slice(from, k + 1)); }
    if (run >= HOLD) { const at = k - HOLD + 1; cuts.push(at); ref = median(local.slice(at, at + 8)); run = 0; }
  }
  const bpmOf = (a: number, b: number) => 60 / median(gaps.slice(a, b));
  // A stretch's tempo to show: its beats over the time they take (finer than any one gap).
  const meanBpm = (a: number, b: number) => (60 * (b - a)) / (beats[b] - beats[a]);
  // Short stretches (a pause, a couple of rushed bars) join whichever neighbour is closer in tempo.
  for (let again = true; again && cuts.length > 1; ) {
    again = false;
    for (let s = 0; s < cuts.length; s++) {
      const a = cuts[s], b = s + 1 < cuts.length ? cuts[s + 1] : gaps.length;
      if (b - a >= MIN) continue;
      const me = bpmOf(a, b), left = s > 0 ? Math.abs(Math.log(bpmOf(cuts[s - 1], a) / me)) : Infinity, right = s + 1 < cuts.length ? Math.abs(Math.log(bpmOf(b, s + 2 < cuts.length ? cuts[s + 2] : gaps.length) / me)) : Infinity;
      if (left === Infinity && right === Infinity) break;
      if (left <= right) cuts.splice(s, 1); else cuts.splice(s + 1, 1);
      again = true; break;
    }
  }
  // Neighbours that ended up at the same tempo are one stretch.
  for (let s = cuts.length - 1; s > 0; s--) { const a = cuts[s - 1], m = cuts[s], b = s + 1 < cuts.length ? cuts[s + 1] : gaps.length; if (Math.abs(Math.log(bpmOf(a, m) / bpmOf(m, b))) <= tol / 2) cuts.splice(s, 1); }
  cuts = [...new Set(cuts)].sort((x, y) => x - y);
  // A stretch is steady when it lasts (16 beats or more) and its beats are evenly spaced. What's left between the
  // steady stretches — speech, a held note, free time between numbers — is joined up and marked as having no steady beat.
  const steady = (a: number, b: number) => { if (b - a < 16) return false; const g = gaps.slice(a, b), m = median(g); return median(g.map((x) => Math.abs(x - m))) / m < 0.035; };
  const parts = cuts.map((a, s) => { const b = s + 1 < cuts.length ? cuts[s + 1] : gaps.length; return { a, b, free: !steady(a, b) }; });
  const joined: typeof parts = [];
  for (const p of parts) { const last = joined[joined.length - 1]; if (last && last.free && p.free) last.b = p.b; else joined.push({ ...p }); }
  const byBeat: TempoSection[] = joined.map(({ a, b, free }, s) => ({ from: beats[a], to: s + 1 < joined.length ? beats[b] : beats[beats.length - 1] + gaps[gaps.length - 1], bpm: Math.round(meanBpm(a, b) * 10) / 10, beats: b - a, ...(free ? { free: true } : {}) }));
  if (!quiet.length) return byBeat;
  // Where there's no music (a voice on its own, speech, silence) there's no BPM: those stretches are cut out of the
  // sections they fall in. What's left of a section keeps its tempo if it still lasts 8 beats; otherwise it has none.
  const end = byBeat[byBeat.length - 1].to, start = byBeat[0].from;
  const cut: TempoSection[] = [];
  const count = (from: number, to: number) => { let n = 0; for (const t of beats) if (t >= from && t < to) n++; return n; };
  for (const sc of byBeat) {
    let at = sc.from;
    const push = (to: number, noMusic: boolean) => {
      if (to - at < 0.05) return;
      const n = count(at, to), keep = !noMusic && !sc.free && n >= 8;
      cut.push({ from: at, to, bpm: sc.bpm, beats: n, ...(keep ? {} : { free: true }), ...(noMusic ? { noMusic: true } : {}) });
      at = to;
    };
    for (const [qa, qb] of quiet) { const a = Math.max(qa, start), b = Math.min(qb, end); if (b <= at || a >= sc.to) continue; if (a > at) push(a, false); push(Math.min(b, sc.to), true); }
    push(sc.to, false);
  }
  // Join up what now sits side by side: no-BPM stretches of the same kind, and steady ones at the same tempo.
  const out: TempoSection[] = [];
  for (const sc of cut) {
    const last = out[out.length - 1];
    if (last && ((last.free && sc.free && !!last.noMusic === !!sc.noMusic) || (!last.free && !sc.free && last.bpm === sc.bpm))) { last.to = sc.to; last.beats += sc.beats; }
    else out.push({ ...sc });
  }
  return out;
}

/** Marks made by hand over the sections: 'none' = no BPM there, 'beat' = there is one (its tempo from the beats in it). */
function applyMarks(sections: TempoSection[], beats: number[], marks: NonNullable<BeatMap['marks']>): TempoSection[] {
  let out = sections;
  const bpmIn = (from: number, to: number) => { const b = beats.filter((t) => t >= from && t < to); return b.length > 1 ? Math.round(((60 * (b.length - 1)) / (b[b.length - 1] - b[0])) * 10) / 10 : 0; };
  for (const mk of marks) {
    const next: TempoSection[] = [];
    for (const sc of out) {
      const a = Math.max(sc.from, mk.from), b = Math.min(sc.to, mk.to);
      if (b - a < 0.05) { next.push(sc); continue; }
      const count = (from: number, to: number) => beats.filter((t) => t >= from && t < to).length;
      if (a - sc.from > 0.05) next.push({ ...sc, to: a, beats: count(sc.from, a) });
      const n = count(a, b);
      next.push(mk.kind === 'none' ? { from: a, to: b, bpm: sc.bpm, beats: n, free: true, noMusic: true, yours: true } : { from: a, to: b, bpm: bpmIn(a, b) || sc.bpm, beats: n, yours: true });
      if (sc.to - b > 0.05) next.push({ ...sc, from: b, beats: count(b, sc.to) });
    }
    out = next;
  }
  const joined: TempoSection[] = [];
  for (const sc of out) { const last = joined[joined.length - 1]; if (last && last.yours && sc.yours && !!last.free === !!sc.free && (sc.free || Math.abs(last.bpm / sc.bpm - 1) < 0.04)) { last.to = sc.to; last.beats += sc.beats; if (!sc.free) last.bpm = bpmIn(last.from, last.to) || last.bpm; } else joined.push({ ...sc }); }
  return joined;
}
const covered = (spans: [number, number][] | undefined, sc: TempoSection, share: number) => { if (!spans?.length) return false; let c = 0; for (const [a, b] of spans) c += Math.max(0, Math.min(b, sc.to) - Math.max(a, sc.from)); return c >= share * (sc.to - sc.from); };

/** A beat map from a list of beat times (and what goes with them: no-music stretches, grids, marks, locks, bar 1). */
export function beatMapFrom(beats: number[], duration: number, extras: MapExtras = {}): BeatMap {
  let sections = tempoSections(beats, undefined, extras.quiet || []);
  if (extras.marks?.length) sections = applyMarks(sections, beats, extras.marks);
  sections = sections.map((sc) => ({ ...sc, ...(!sc.free && covered(extras.grid, sc, 0.8) ? { grid: true } : {}), ...(covered(extras.locks, sc, 0.5) ? { yours: true } : {}) }));
  const longest = [...sections].filter((x) => !x.free).sort((a, b) => b.beats - a.beats)[0];
  const gaps = beats.slice(1).map((t, i) => t - beats[i]);
  return { v: 1, madeAt: new Date().toISOString(), duration, beats, sections, bpm: longest ? longest.bpm : Math.round((60 / median(gaps)) * 10) / 10, ...extrasOf(extras) };
}

let worker: Worker | null = null, nextJob = 1;
const jobs = new Map<number, (beats: number[] | null, quiet: [number, number][], grid: [number, number][]) => void>();
/**
 * Analyse a whole track (mono samples; the array is handed to the worker, so don't use it afterwards). Resolves to
 * null when no beat can be found (speech, silence, a drone).
 */
export function analyseBeats(pcm: Float32Array, sampleRate: number): Promise<BeatMap | null> {
  const duration = pcm.length / sampleRate;
  return new Promise((resolve, reject) => {
    try {
      if (!worker) {
        worker = new Worker('/beats/worker.js?v=4');
        worker.onmessage = (e: MessageEvent<{ id: number; beats: number[] | null; quiet?: [number, number][]; grid?: [number, number][] }>) => { const done = jobs.get(e.data.id); jobs.delete(e.data.id); done?.(e.data.beats, e.data.quiet || [], e.data.grid || []); };
        worker.onerror = () => { for (const done of jobs.values()) done(null, [], []); jobs.clear(); worker?.terminate(); worker = null; };
      }
      const id = nextJob++;
      jobs.set(id, (beats, quiet, grid) => resolve(beats && beats.length >= 8 ? beatMapFrom(beats, duration, { quiet, grid }) : null));
      worker.postMessage({ id, pcm, sampleRate }, [pcm.buffer]);
    } catch (err) { reject(err); }
  });
}

/** Which beat the track is on at `t` seconds: the beat's number (0 = the first) and how far through it (0..1), and the tempo there averaged over `over` beats. */
export function beatAt(beats: number[], t: number, over = 4): { index: number; frac: number; bpm: number } | null {
  const n = beats.length; if (n < 2) return null;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (beats[m] <= t) lo = m; else hi = m - 1; }
  const i = Math.max(0, Math.min(n - 2, lo));
  // The average gap over the beats around here (the 4-beat average), which is the tempo the effects run at.
  const a = Math.max(0, Math.min(n - 1 - over, i - Math.floor(over / 2))), b = Math.min(n - 1, a + over);
  const gap = (beats[b] - beats[a]) / Math.max(1, b - a);
  // Before the first beat and after the last, the count carries on at the tempo there.
  if (t < beats[0]) { const g = beats[1] - beats[0]; const x = (t - beats[0]) / g; return { index: Math.floor(x), frac: x - Math.floor(x), bpm: 60 / gap }; }
  if (t >= beats[n - 1]) { const g = beats[n - 1] - beats[n - 2]; const x = (t - beats[n - 1]) / g; return { index: n - 1 + Math.floor(x), frac: x - Math.floor(x), bpm: 60 / gap }; }
  return { index: i, frac: (t - beats[i]) / (beats[i + 1] - beats[i]), bpm: 60 / gap };
}

/** The same map at half or double time (every other beat, or a beat added halfway between each pair). */
export function scaleBeats(map: BeatMap, how: 'half' | 'double'): BeatMap {
  const b = map.beats;
  const beats = how === 'half' ? b.filter((_, i) => i % 2 === 0) : b.flatMap((t, i) => (i + 1 < b.length ? [t, Math.round(((t + b[i + 1]) / 2) * 1000) / 1000] : [t]));
  return { ...beatMapFrom(beats, map.duration, { ...extrasOf(map), grid: undefined }), madeAt: map.madeAt };
}

/**
 * The beat maps of the show on screen, for code outside React (the player, snapping, drawing loops): the page keeps
 * `beatStore.maps` pointing at the show's `beatMaps`.
 */
export const beatStore: { maps: Record<string, BeatMap> | undefined } = { maps: undefined };
/** The beat map of a piece's track (its song, or its video when it has no song), if it's been analysed. */
export function beatMapOf(track: { audio?: { mediaId: string } | null; video?: { mediaId: string } | null } | null | undefined): BeatMap | null {
  const id = track?.audio?.mediaId || track?.video?.mediaId;
  const m = id ? beatStore.maps?.[id] : undefined;
  return m && m.beats.length >= 2 ? m : null;
}
/** The section the track is in at `t` seconds (null before the first beat and after the last). */
export function sectionAt(map: BeatMap, t: number): TempoSection | null {
  for (const sc of map.sections) if (t >= sc.from && t < sc.to) return sc;
  return null;
}
const blanks = new WeakMap<BeatMap, Uint8Array>();
/** For every beat of the map, whether it falls in a stretch with no BPM (no music, or no steady beat): 1 = it does. */
export function blankBeats(map: BeatMap): Uint8Array {
  let m = blanks.get(map);
  if (!m) { m = new Uint8Array(map.beats.length); let k = 0; map.beats.forEach((t, i) => { while (k < map.sections.length - 1 && t >= map.sections[k].to) k++; const sc = map.sections[k]; if (sc && sc.free && t >= sc.from && t < sc.to) m![i] = 1; }); blanks.set(map, m); }
  return m;
}
/** The nearest beat (or, with `every` 4, the nearest bar line counted from the first beat) to `t`. */
export function nearestBeat(beats: number[], t: number, every = 1): number {
  let best = beats[0], d = Infinity;
  let lo = 0, hi = beats.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (beats[m] < t) lo = m + 1; else hi = m; }
  for (let i = Math.max(0, lo - every - 1); i <= Math.min(beats.length - 1, lo + every); i++) { if (i % every) continue; const x = Math.abs(beats[i] - t); if (x < d) { d = x; best = beats[i]; } }
  return best;
}

// ---------- changes made by hand (Media › a file › its sections) ----------
const overlaps = (a: [number, number], from: number, to: number) => a[1] > from && a[0] < to;
/** Add [from, to] to a list of stretches, joining it with any it touches. */
function addSpan(spans: [number, number][] | undefined, from: number, to: number): [number, number][] {
  let a = from, b = to; const rest: [number, number][] = [];
  for (const sp of spans || []) { if (sp[1] >= a && sp[0] <= b) { a = Math.min(a, sp[0]); b = Math.max(b, sp[1]); } else rest.push(sp); }
  return [...rest, [a, b] as [number, number]].sort((x, y) => x[0] - y[0]);
}
/** A map with the beats between `from` and `to` replaced, that stretch locked (analysing again keeps it) and any grid over it forgotten. */
export function withBeats(map: BeatMap, from: number, to: number, inside: number[]): BeatMap {
  const beats = [...map.beats.filter((t) => t < from || t >= to), ...inside.filter((t) => t >= from && t < to)].sort((a, b) => a - b).filter((t, i, arr) => !i || t - arr[i - 1] > 0.05).map((t) => Math.round(t * 1000) / 1000);
  return { ...beatMapFrom(beats, map.duration, { ...extrasOf(map), grid: (map.grid || []).flatMap(([a, b]): [number, number][] => (b <= from || a >= to ? [[a, b]] : [...(a < from ? [[a, from] as [number, number]] : []), ...(b > to ? [[to, b] as [number, number]] : [])])), locks: addSpan(map.locks, from, to) }), madeAt: map.madeAt };
}
/**
 * Count a stretch at another level: `factor` times as many beats (2 = double, 0.5 = half, 4/3 and 3/4 for music felt
 * in threes, 3/2 and 2/3). The new beats run from the stretch's first beat (or `anchor`, a beat to keep), spaced
 * evenly through the old ones, so they keep following the music.
 */
export function recount(map: BeatMap, from: number, to: number, factor: number, anchor?: number): BeatMap {
  const old = map.beats.filter((t) => t >= from && t < to); if (old.length < 3) return map;
  // The old beats as a line through time (beat number → seconds); the new ones are read off it at steps of 1/factor.
  const at = (x: number) => { const i = Math.max(0, Math.min(old.length - 2, Math.floor(x))); return old[i] + (old[i + 1] - old[i]) * (x - i); };
  let start = 0;
  if (anchor != null) { let k = 0; old.forEach((t, i) => { if (Math.abs(t - anchor) < Math.abs(old[k] - anchor)) k = i; }); start = k - Math.floor(k * factor + 1e-9) / factor; }  // so that beat stays a beat
  const fresh: number[] = [];
  for (let j = 0; ; j++) { const x = start + j / factor; if (x > old.length - 1 + 1e-9) break; if (x >= 0) fresh.push(at(x)); }
  return withBeats(map, from, to, fresh);
}
/** Mark a stretch as having no BPM ('none'), as having a beat ('beat'), or take the mark off (null). */
export function markSpan(map: BeatMap, from: number, to: number, kind: 'beat' | 'none' | null): BeatMap {
  const marks = (map.marks || []).filter((m) => !(m.to > from && m.from < to));
  if (kind) marks.push({ from, to, kind });
  marks.sort((a, b) => a.from - b.from);
  // "There is a beat here" also lifts the no-music finding off the stretch.
  const quiet = kind === 'beat' ? (map.quiet || []).flatMap(([a, b]): [number, number][] => (b <= from || a >= to ? [[a, b]] : [...(a < from ? [[a, from] as [number, number]] : []), ...(b > to ? [[to, b] as [number, number]] : [])])) : map.quiet;
  return { ...beatMapFrom(map.beats, map.duration, { ...extrasOf(map), quiet, marks, locks: kind ? addSpan(map.locks, from, to) : (map.locks || []).filter((l) => !overlaps(l, from, to)) }), madeAt: map.madeAt };
}
/** Bar 1 starts on the beat nearest `t`. */
export function setBarOne(map: BeatMap, t: number): BeatMap {
  let k = 0; map.beats.forEach((b, i) => { if (Math.abs(b - t) < Math.abs(map.beats[k] - t)) k = i; });
  return { ...map, bar1: k % 4 || undefined };
}
/** Is beat number `i` the first of a bar? */
export const isBarStart = (map: Pick<BeatMap, 'bar1'>, i: number) => (((i - (map.bar1 || 0)) % 4) + 4) % 4 === 0;
/** After analysing again: the stretches changed by hand keep their old beats, and the marks, locks and bar 1 carry over. */
export function keepLocked(fresh: BeatMap, old: BeatMap | null | undefined): BeatMap {
  if (!old || (!old.locks?.length && !old.marks?.length && !old.bar1)) return fresh;
  let beats = fresh.beats;
  for (const [a, b] of old.locks || []) beats = [...beats.filter((t) => t < a || t >= b), ...old.beats.filter((t) => t >= a && t < b)];
  beats = beats.sort((x, y) => x - y).filter((t, i, arr) => !i || t - arr[i - 1] > 0.05);
  const locks = old.locks || [];
  const quiet = (fresh.quiet || []).filter((q) => !(old.marks || []).some((m) => m.kind === 'beat' && q[1] > m.from && q[0] < m.to));
  return { ...beatMapFrom(beats, fresh.duration, { quiet, grid: (fresh.grid || []).filter((g) => !locks.some((l) => overlaps(g, l[0], l[1]))), marks: old.marks, locks, bar1: old.bar1 }), madeAt: fresh.madeAt };
}
/**
 * Taps against the beats over the stretch that was tapped: how many taps there are for each beat (1 = the same count;
 * 1.33 = four taps for every three beats…), and how far the taps land from the beats (seconds; + = after) with the
 * spread. People tap a little ahead of the beat (20–50 ms is normal), so a small steady lead is the tapper, not the map.
 */
export function compareTaps(beats: number[], taps: number[]): { perBeat: number; factor: number | null; offset: number; spread: number; n: number } | null {
  if (taps.length < 6) return null;
  const a = taps[0], b = taps[taps.length - 1], inside = beats.filter((t) => t >= a - 0.001 && t <= b + 0.001);
  if (inside.length < 3) return null;
  const tapGap = (b - a) / (taps.length - 1), beatGap = (inside[inside.length - 1] - inside[0]) / (inside.length - 1), perBeat = beatGap / tapGap;
  const near = [1, 2, 0.5, 4 / 3, 3 / 4, 3 / 2, 2 / 3].find((f) => Math.abs(perBeat / f - 1) < 0.07) ?? null;
  const d = taps.map((t) => { let best = Infinity; for (const x of beats) { const v = t - x; if (Math.abs(v) < Math.abs(best)) best = v; else if (x > t + 1) break; } return best; }).filter(Number.isFinite);
  const offset = median(d), spread = median(d.map((x) => Math.abs(x - offset)));
  return { perBeat, factor: near, offset, spread, n: taps.length };
}
/** Count the tapped stretch the way it was tapped: the map's beats at the tapped level, lined up on the taps. */
export function recountToTaps(map: BeatMap, taps: number[], factor: number): BeatMap {
  const from = taps[0] - 0.2, to = taps[taps.length - 1] + 0.2, old = map.beats.filter((t) => t >= from && t < to);
  let best = map, score = Infinity;
  // Try starting from each of the first few beats and keep the version the taps sit closest to.
  for (const anchor of old.slice(0, 4)) {
    const m = recount(map, from, to, factor, anchor), c = compareTaps(m.beats, taps);
    const s = c ? Math.abs(c.offset) + c.spread : Infinity; if (s < score) { score = s; best = m; }
  }
  return best;
}
/** Use the taps themselves as the beats over the stretch that was tapped (each moved onto the smooth line through its neighbours, to take out the wobble of a finger). */
export function tapsAsBeats(map: BeatMap, taps: number[]): BeatMap {
  const n = taps.length; if (n < 4) return map;
  const smooth = taps.map((_, k) => { const a = Math.max(0, k - 3), b = Math.min(n - 1, k + 3); let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0; for (let j = a; j <= b; j++) { sx += j; sy += taps[j]; sxx += j * j; sxy += j * taps[j]; m++; } const den = m * sxx - sx * sx; if (!den) return taps[k]; const slope = (m * sxy - sx * sy) / den; return (sy - slope * sx) / m + slope * k; });
  const gap = (smooth[n - 1] - smooth[0]) / (n - 1);
  return withBeats(map, smooth[0] - gap / 2, smooth[n - 1] + gap / 2, smooth);
}
