import { findFormation } from './formation';
import { getMedia, putMedia } from './media';
import { matchToModel, shrinkLook, steady, type Fix, type Flag, type Look, type Removal, type Score } from './steady';
import { tracker, type Person, type PersonTracker } from './tracking';

// Analysing a rehearsal video. Live tracking has to keep up in real time; a rehearsal video doesn't. So Kinelight goes
// through it frame by frame, looking at the whole stage every frame, then smooths each dancer's path both ways (so
// there's no lag at all), fills short gaps where someone was hidden, and works out which formation is when.
// The result is saved with the piece; playing or scrubbing the piece then shows exact, steady tracking instantly.

/** One dancer at one moment: id, floor x z, feet u v, box x y w h, head height, chest height, left hand x y z, right hand x y z, feet hidden. */
export type Row = number[];
export type Frame = { t: number; p: Row[] };
/**
 * `raw`: every reading from every pass (before smoothing). Each pass looks at different moments (in between the
 * last pass's), so analysing again — or "Keep improving" — makes the tracking finer and more exact each time.
 */
export type Analysis = {
  v: 1; fps: number; duration: number; frames: Frame[]; formations: { from: number; to: number; label: string }[]; cast: number; madeAt: string; raw?: Frame[]; passes?: number;
  /** Steady tracking (steady.ts): what everyone was wearing, the places worth checking, how steady it is, and fixes made by hand. */
  steadyV?: number; looks?: Look[]; flags?: Flag[]; score?: Score; fixes?: Fix[]; removals?: Removal[];
  /** The raw readings already carry the model's numbers (joined up once): later work keeps them. */
  resolved?: boolean;
};
const STEADY_V = 1;

/** Work out the steady paths, flags and score from every raw reading (quick — no video needed). */
export function restudy(a: Analysis): Analysis {
  const raw = a.raw || a.frames;
  const s = steady(raw, { looks: a.looks, cast: a.cast, fixes: a.fixes, removals: a.removals, trustIds: a.resolved });
  // Once the numbers are fixed in place, crossings aren't re-decided — but the ones it wasn't sure about stay listed.
  let flags = a.resolved ? [...s.flags, ...(a.flags || []).filter((f) => f.kind === 'crossing')].sort((x, y) => x.t - y.t) : s.flags;
  // A crossing that's been swapped by hand is dealt with.
  flags = flags.filter((f) => f.kind !== 'crossing' || !(a.fixes || []).some((x) => Math.abs(x.t - f.t) < 0.6 && f.ids.includes(x.a) && f.ids.includes(x.b)));
  const score = a.resolved ? { ...s.score, crossings: flags.filter((f) => f.kind === 'crossing').length } : s.score;
  return { ...a, raw, frames: s.frames, flags, score, formations: formationTimeline(s.frames), steadyV: STEADY_V };
}
/**
 * Give every raw reading the number the model has for it at that moment (fixes by hand folded in), so later passes
 * and closer looks can be added in the same numbers. Readings the model doesn't have only stay if they're someone
 * it missed for a second or more (they become a new person).
 */
function bake(a: Analysis): Analysis {
  const before = a.raw || a.frames;
  const model = steady(before, { looks: a.looks, cast: a.cast, fixes: a.fixes, trustIds: a.resolved }).frames;
  let raw = matchToModel(before, model, 20000);
  const looks = mapLooks(a.looks || [], before, raw);
  for (const rm of a.removals || []) raw = raw.map((f) => (f.t >= rm.from && f.t <= rm.to ? { t: f.t, p: f.p.filter((r) => r[0] !== rm.id) } : f));
  return restudy({ ...a, raw, looks, fixes: [], removals: [], resolved: true });
}
/** An analysis from before steady tracking: redo its paths from its readings. */
export function upgrade(a: Analysis): Analysis | null { return a.steadyV === STEADY_V ? null : restudy(a); }

/** Where in between the frames each pass looks: 0, ½, ¼, ¾, ⅛ … of a frame. */
const phaseOf = (pass: number) => { if (pass <= 0) return 0; const k = Math.floor(Math.log2(pass)); const d = 2 ** (k + 1); return (2 * (pass - 2 ** k) + 1) / d; };

const r3 = (v: number) => Math.round(v * 1000) / 1000;

// What everyone is wearing, a second at a time (helps tell dancers apart when the paths are joined up).
const lookAcc = new Map<string, { t: number; id: number; v: number[]; n: number }>();
function collectLooks(T: PersonTracker, people: Person[], t: number) {
  for (const p of people) {
    const sig = T.signatureOf(p.id); if (!sig) continue;
    const k = `${Math.floor(t)}:${p.id}`, L = lookAcc.get(k) || { t: Math.floor(t) + 0.5, id: p.id, v: new Array(24).fill(0), n: 0 };
    shrinkLook(sig).forEach((x, i) => (L.v[i] += x)); L.n++; lookAcc.set(k, L);
  }
}
function flushLooks(): Look[] { const out = [...lookAcc.values()].map((L) => [L.t, L.id, ...L.v.map((x) => Math.round(x / L.n))]); lookAcc.clear(); return out; }
/** Give a pass's looks the numbers its readings got matched to. */
function mapLooks(looks: Look[], before: Frame[], after: Frame[]): Look[] {
  const votes = new Map<number, Map<number, number>>();
  before.forEach((f, i) => f.p.forEach((r, j) => { const to = after[i]?.p[j]?.[0]; if (to == null) return; const m = votes.get(r[0]) || new Map(); m.set(to, (m.get(to) || 0) + 1); votes.set(r[0], m); }));
  const map = new Map([...votes.entries()].map(([id, m]) => [id, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]]));
  return looks.map((l) => [l[0], map.get(l[1]) ?? -1, ...l.slice(2)]).filter((l) => l[1] >= 0);
}
function row(p: Person): Row | null {
  if (p.x == null || p.z == null) return null;
  const s = p.stage, h = s.head, b = s.body, l = s.leftHand, r = s.rightHand;
  return [p.id, p.x, p.z, p.u, p.v, p.box.x, p.box.y, p.box.w, p.box.h, h?.y ?? 1.6, b?.y ?? 1.2, l?.x ?? p.x, l?.y ?? 1, l?.z ?? p.z, r?.x ?? p.x, r?.y ?? 1, r?.z ?? p.z, p.feetHidden ? 1 : 0].map((v, i) => (i === 0 ? v : r3(v)));
}

/** Smooth every dancer's path (centred, so no lag) and fill gaps of up to `gap` seconds by joining the ends. */
export function smoothFrames(frames: Frame[], sigma = 0.18, gap = 2): Frame[] {
  const byId = new Map<number, { t: number; r: Row }[]>();
  for (const f of frames) for (const r of f.p) { const a = byId.get(r[0]) || []; a.push({ t: f.t, r }); byId.set(r[0], a); }
  const out = new Map<number, Map<number, Row>>(); // frame index → id → row
  for (const [id, pts] of byId) {
    // Split into stretches where they were seen (gaps longer than `gap` end a stretch).
    const runs: { t: number; r: Row }[][] = [];
    for (const p of pts) { const last = runs.at(-1); if (last && p.t - last[last.length - 1].t <= gap) last.push(p); else runs.push([p]); }
    for (const run of runs) {
      // Someone is only numbered once they've been seen twice, so they first appear a frame or two late — start each
      // stretch a little earlier (they were standing there already).
      const t0 = Math.max(0, run[0].t - 0.4), t1 = run[run.length - 1].t;
      // Every frame in the stretch (gaps filled by joining the two ends).
      const fis = frames.map((f, i) => [f.t, i] as const).filter(([t]) => t >= t0 && t <= t1);
      // (Only sightings within 3σ count — a sliding window, so long pieces with many passes stay quick.)
      let lo = 0;
      for (const [t, fi] of fis) {
        while (lo < run.length && run[lo].t < t - 3 * sigma) lo++;
        let ws = 0; const acc = new Array(run[0].r.length).fill(0);
        for (let i = lo; i < run.length && run[i].t <= t + 3 * sigma; i++) { const w = Math.exp(-((run[i].t - t) ** 2) / (2 * sigma * sigma)); ws += w; for (let n = 1; n < acc.length; n++) acc[n] += run[i].r[n] * w; }
        let rr: Row;
        if (ws < 1e-3) {
          const j = run.findIndex((p) => p.t > t);
          if (j <= 0) { rr = run[0].r.map((v, n) => (n === 0 ? id : v)); if (!out.has(fi)) out.set(fi, new Map()); out.get(fi)!.set(id, rr); continue; }
          const A = run[j - 1], B = run[j], k = (t - A.t) / (B.t - A.t);
          rr = A.r.map((v, n) => (n === 0 ? id : v + (B.r[n] - v) * k));
        } else rr = acc.map((v, n) => (n === 0 ? id : n === 17 ? (v / ws > 0.5 ? 1 : 0) : r3(v / ws)));
        if (!out.has(fi)) out.set(fi, new Map());
        out.get(fi)!.set(id, rr);
      }
    }
  }
  return frames.map((f, i) => ({ t: f.t, p: [...(out.get(i)?.values() || [])].sort((a, b) => a[0] - b[0]) }));
}

/** Which formation is when: stretches of at least a second with the same shape. */
export function formationTimeline(frames: Frame[]) {
  const segs: { from: number; to: number; label: string }[] = [];
  let cur: { from: number; to: number; label: string } | null = null;
  frames.forEach((f, i) => {
    if (i % 2) return; // every other frame is plenty
    const fit = findFormation(f.p.map((r) => ({ id: r[0], x: r[1], z: r[2] })));
    const label = fit.label.split(' ·')[0] || '';
    if (cur && cur.label === label) cur.to = f.t;
    else { if (cur && cur.label && cur.to - cur.from >= 1) segs.push(cur); cur = { from: f.t, to: f.t, label }; }
  });
  if (cur && (cur as { label: string }).label && (cur as { to: number; from: number }).to - (cur as { from: number }).from >= 1) segs.push(cur);
  return segs;
}

/**
 * Analyse a rehearsal video. `fps`: frames looked at per second of video (more = finer, slower).
 * onProgress gets 0..1 and the estimated seconds left. Stop it with the signal.
 */
export async function analyseRehearsal(url: string, opts: { fps?: number; cast?: number; onProgress?: (done: number, secondsLeft: number) => void; signal?: AbortSignal; previous?: Analysis | null; using?: PersonTracker } = {}): Promise<Analysis> {
  const prev = opts.previous && opts.previous.frames.length ? opts.previous : null;
  const fps = prev?.fps || opts.fps || 6;
  const pass = prev ? (prev.passes || 1) : 0, phase = phaseOf(pass);
  const T = opts.using || tracker;
  await T.beginBatch();
  if (opts.cast != null) T.setCast(opts.cast);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';
  document.body.appendChild(v);
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('Could not open the rehearsal video')); v.src = url; });
    const duration = v.duration || 0;
    const frames: Frame[] = [];
    const started = performance.now();
    const n = Math.max(1, Math.floor(duration * fps));
    const scale = Math.min(1, 1920 / (v.videoWidth || 1920));
    const timeOf = (i: number) => Math.min(duration, (i + phase) / fps);
    const seek = (t: number) => new Promise<void>((res) => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = t; setTimeout(done, 3000); });
    // The video moves on to the next moment while the tracker is still looking at this one (both at once).
    let ready = seek(timeOf(0));
    for (let i = 0; i <= n; i++) {
      if (opts.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      const t = timeOf(i);
      await ready;
      const bm = await createImageBitmap(v, { resizeWidth: Math.round(v.videoWidth * scale), resizeHeight: Math.round(v.videoHeight * scale) });
      ready = i < n ? seek(timeOf(i + 1)) : Promise.resolve();
      const people = await T.analyseFrame(bm, t * 1000);
      const seen = people.filter((p) => !p.held && p.fade > 0.3);
      frames.push({ t: r3(t), p: seen.map(row).filter((r): r is Row => !!r) });
      collectLooks(T, seen, t);
      const el = (performance.now() - started) / 1000, done = ((i + 1) / (n + 1)) * 0.88;
      opts.onProgress?.(done, (el / done) * (1 - done));
    }
    let a: Analysis;
    if (prev) {
      // Earlier readings and this pass's, all in the model's numbers (nearest, within 0.7 m), then together.
      const base = bake(prev);
      const looks0 = flushLooks(), mine = matchToModel(frames, base.frames, 30000 + pass * 1000);
      a = restudy({ ...base, fps, duration, madeAt: new Date().toISOString(), passes: pass + 1, raw: [...(base.raw || []), ...mine].sort((x, y) => x.t - y.t), looks: [...(base.looks || []), ...mapLooks(looks0, frames, mine)] });
    } else {
      // First pass: join everyone up from scratch, then fix those numbers in place.
      a = bake(restudy({ v: 1, fps, duration, frames: [], formations: [], cast: T.cast, madeAt: new Date().toISOString(), raw: frames, passes: 1, looks: flushLooks() }));
    }
    // Look more closely where it was hard (crossings, someone missed, long gaps, jumps): 25 a second there.
    const hard = (a.flags || []).filter((f) => f.kind !== 'gap' || f.to - f.t > 1.2).slice(0, 14);
    if (hard.length && !opts.signal?.aborted) {
      const extra: Frame[] = [];
      for (const [k, fl] of hard.entries()) {
        if (opts.signal?.aborted) break;
        const from = Math.max(0, fl.t - 0.6), to = Math.min(duration, fl.to + 0.6);
        await T.beginBatch(); if (opts.cast != null) T.setCast(opts.cast);
        const win: Frame[] = [];
        for (let t = from; t <= to; t += 1 / 25) {
          await seek(t);
          const bm = await createImageBitmap(v, { resizeWidth: Math.round(v.videoWidth * scale), resizeHeight: Math.round(v.videoHeight * scale) });
          const people = await T.analyseFrame(bm, t * 1000);
          win.push({ t: r3(t), p: people.filter((p) => !p.held && p.fade > 0.3).map(row).filter((r): r is Row => !!r) });
        }
        // (The first few frames of a window only get the tracker going.)
        extra.push(...matchToModel(win.slice(3), a.frames));
        opts.onProgress?.(0.88 + 0.12 * ((k + 1) / hard.length), 0);
      }
      if (extra.length) a = restudy({ ...a, raw: [...(a.raw || []), ...extra].sort((x, y) => x.t - y.t) });
    }
    return a;
  } finally {
    v.remove();
  }
}

/** Where analyses get saved back to the show (set up once by the app). */
let saver: ((pieceId: number, a: Analysis) => void) | null = null;
export function setAnalysisSaver(fn: (pieceId: number, a: Analysis) => void) { saver = fn; }
/** The analysis being replayed right now (for the steadiness card and its fixes). */
export const replaying = { a: null as Analysis | null, pieceId: 0, url: '', clock: null as null | (() => { time: number; playing: boolean }), listeners: new Set<() => void>() };
const tellReplay = () => replaying.listeners.forEach((f) => f());
/** Replay an analysis for a piece; number fixes made while replaying are saved back (a moment after the last one). */
export async function replayAnalysis(pieceId: number, url: string, a0: Analysis, clock: () => { time: number; playing: boolean }) {
  // Made before steady tracking: redo its paths from its readings (quick) and keep that.
  const up = upgrade(a0), a = up || a0;
  if (up) saver?.(pieceId, a);
  let timer = 0;
  Object.assign(replaying, { a, pieceId, url, clock });
  await tracker.startReplay(url, a.frames, clock,
    () => { clearTimeout(timer); timer = window.setTimeout(() => saver?.(pieceId, a), 1200); },
    (t, x, y) => { a.fixes = [...(a.fixes || []), { t, a: x, b: y }]; });
  tellReplay();
}
/** A fix from the steadiness card: swap two numbers from a moment on, or take someone out for a stretch. */
export function fixAnalysis(change: { swap?: Fix; remove?: Removal }) {
  const R = replaying; if (!R.a) return;
  const a = restudy({ ...R.a, fixes: [...(R.a.fixes || []), ...(change.swap ? [change.swap] : [])], removals: [...(R.a.removals || []), ...(change.remove ? [change.remove] : [])] });
  R.a = a; saver?.(R.pieceId, a);
  tracker.setReplayFrames(a.frames);
  tellReplay();
}
/** Undo the fixes made by hand. */
export function clearFixes() {
  const R = replaying; if (!R.a) return;
  const a = restudy({ ...R.a, fixes: [], removals: [] });
  R.a = a; saver?.(R.pieceId, a); tracker.setReplayFrames(a.frames); tellReplay();
}

/** Save an analysis (it's too big for the show file, so it's stored like a video — and backed up with them). */
export async function saveAnalysis(a: Analysis) {
  return putMedia(new Blob([JSON.stringify(a)], { type: 'application/json' }));
}
export async function loadAnalysis(id: string): Promise<Analysis | null> {
  const b = await getMedia(id);
  if (!b) return null;
  try { return JSON.parse(await b.text()) as Analysis; } catch { return null; }
}

/** "Keep improving": after a piece's analysis is shown, another pass is made in the background (up to 6). */
export const keepImproving = {
  get on() { try { return localStorage.getItem('lumen-keep-improving') !== '0'; } catch { return true; } },
  set on(v: boolean) { try { localStorage.setItem('lumen-keep-improving', v ? '1' : '0'); } catch { /* ignore */ } },
  busy: null as null | { pieceId: number; done: number; pass: number; stop: AbortController },
  listeners: new Set<() => void>(),
};
const told = () => keepImproving.listeners.forEach((f) => f());
export async function improveInBackground(pieceId: number, url: string, a: Analysis, clock: () => { time: number; playing: boolean }) {
  if (!keepImproving.on || keepImproving.busy || (a.passes || 1) >= 6) return;
  const stop = new AbortController();
  keepImproving.busy = { pieceId, done: 0, pass: (a.passes || 1) + 1, stop };
  told();
  const spare = tracker.spare();
  try {
    // Only while that piece's tracking is being shown (stops if the camera goes live or another piece is loaded).
    const watch = window.setInterval(() => { if (tracker.source !== 'rehearsal' || tracker.rehearsalUrl !== url) stop.abort(); }, 1000);
    try {
      const b = await analyseRehearsal(url, { previous: a, cast: a.cast, signal: stop.signal, using: spare, onProgress: (done) => { if (keepImproving.busy) { keepImproving.busy.done = done; told(); } } });
      saver?.(pieceId, b);
      // Show the better version straight away.
      if (tracker.source === 'rehearsal' && tracker.rehearsalUrl === url) { if (replaying.pieceId === pieceId) { replaying.a = b; tracker.setReplayFrames(b.frames); tellReplay(); } else await replayAnalysis(pieceId, url, b, clock); }
    } finally { clearInterval(watch); }
  } catch { /* stopped */ } finally { spare.dispose(); keepImproving.busy = null; told(); }
}
if (typeof window !== 'undefined') (window as unknown as { lumenRehearsal: unknown }).lumenRehearsal = { replayAnalysis, fixAnalysis, restudy, replaying };
