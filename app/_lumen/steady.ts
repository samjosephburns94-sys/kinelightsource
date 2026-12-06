/**
 * Steady analysed tracking. Turns every raw reading from a rehearsal analysis into calm, believable paths:
 *
 *  1. Clean — duplicates merged, readings far from the dancer's own recent path dropped, nothing faster than a
 *     person can move, and readings whose feet were hidden trusted less for depth.
 *  2. Who is who — every path is cut into clean pieces (at gaps, jumps and wherever two dancers cross), then the
 *     pieces are joined up again over the whole video, by where they were heading, what they're wearing and the
 *     cast size. Crossings come out with the right numbers instead of swapping and sliding.
 *  3. Smooth — a Kalman filter forwards and an RTS smoother backwards (constant speed), each reading weighted by how
 *     much it can be trusted; gaps are filled with real motion; a hard speed limit.
 *  4. Check — compared with what was actually seen: who the model has where nobody was seen (shown as a placement),
 *     who was seen but isn't in the model, and the crossings it wasn't sure about. Flags and a steadiness score.
 *
 * Pure (no browser APIs), so it runs in tests too.
 */

/** One dancer at one moment: id, floor x z, feet u v, box x y w h, head y, chest y, left hand x y z, right hand x y z, feet hidden, (out: how sure 0–1). */
export type Row = number[];
export type Frame = { t: number; p: Row[] };
/** What someone was wearing over about a second: [t, id, ...24 colour values 0–100]. */
export type Look = number[];
export type Flag = { t: number; to: number; kind: 'crossing' | 'missed' | 'gap' | 'jump'; ids: number[]; note: string };
export type Fix = { t: number; a: number; b: number };
export type Removal = { id: number; from: number; to: number };
export type Score = { steadiness: number; jumps: number; tooFast: number; wobble95: number; crossings: number; unsure: number; dropped: number; people: number };
export type SteadyOut = { frames: Frame[]; flags: Flag[]; score: Score };

const MAXV = 6; // m/s — nobody on stage moves faster
const HIDDEN = 17, SURE = 18;

type Rd = { t: number; r: Row; x: number; z: number; hid: boolean; id: number };
type Piece = { rs: Rd[]; id: number; t0: number; t1: number; look: number[] | null };

const hyp = (a: number, b: number) => Math.hypot(a, b);
const median = (a: number[]) => { const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Colour signature (48 values from the tracker) → 24 values 0–100 for the analysis file. */
export function shrinkLook(sig: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (const o of [0, 16, 32]) {
    for (let i = 0; i < 12; i += 2) out.push(Math.round(((sig[o + i] || 0) + (sig[o + i + 1] || 0)) * 100));
    out.push(Math.round(((sig[o + 12] || 0) + (sig[o + 13] || 0)) * 100), Math.round(((sig[o + 14] || 0) + (sig[o + 15] || 0)) * 100));
  }
  return out;
}
/** 0 = same clothes, 1 = completely different. */
function lookDist(a: number[] | null, b: number[] | null) {
  if (!a || !b) return 0.35; // unknown: neither helps nor hurts much
  let d = 0; for (let i = 0; i < 24; i++) d += Math.abs(a[i] - b[i]);
  return Math.min(1, d / 600); // three bands, each sums to 100 → max 600
}

// ───────────────────────── 1. clean ─────────────────────────
function readings(frames: Frame[]) {
  const all: Rd[][] = [];
  const count = new Map<number, number>();
  for (const f of frames) for (const r of f.p) count.set(r[0], (count.get(r[0]) || 0) + 1);
  let dropped = 0;
  for (const f of frames) {
    // Duplicates: one person seen twice in the same moment → keep the number seen most overall.
    const rows = [...f.p].sort((a, b) => (count.get(b[0]) || 0) - (count.get(a[0]) || 0));
    const keep: Rd[] = [];
    for (const r of rows) {
      if (keep.some((k) => hyp(k.x - r[1], k.z - r[2]) < 0.35)) { dropped++; continue; }
      keep.push({ t: f.t, r, x: r[1], z: r[2], hid: r[HIDDEN] > 0.5, id: r[0] });
    }
    all.push(keep);
  }
  return { all, dropped };
}

/** Per number, readings far from where that number was a moment before and after are dropped; then cut into pieces. */
function cleanPieces(all: Rd[][]) {
  const byId = new Map<number, Rd[]>();
  for (const f of all) for (const r of f) { const a = byId.get(r.id) || []; a.push(r); byId.set(r.id, a); }
  const pieces: Piece[] = []; let dropped = 0;
  for (const [id, rs0] of byId) {
    rs0.sort((a, b) => a.t - b.t);
    // Hampel: compare each reading with the median of its neighbours (±0.6 s).
    const rs: Rd[] = [];
    let lo = 0, hi = 0;
    for (let i = 0; i < rs0.length; i++) {
      const r = rs0[i];
      while (rs0[lo].t < r.t - 0.6) lo++;
      while (hi < rs0.length && rs0[hi].t <= r.t + 0.6) hi++;
      const nb = rs0.slice(lo, hi).filter((q) => q !== r);
      if (nb.length >= 3) {
        const mx = median(nb.map((q) => q.x)), mz = median(nb.map((q) => q.z));
        // Depth is less sure when the feet are hidden, so allow more there before calling it wrong.
        const dx = Math.abs(r.x - mx), dz = Math.abs(r.z - mz) / (r.hid ? 1.6 : 1);
        if (hyp(dx, dz) > 0.75) { dropped++; continue; }
      }
      rs.push(r);
    }
    // Cut at gaps, and at anything faster than a person (a jump — usually two dancers' numbers mixed up).
    let cur: Rd[] = [];
    let pending: Rd[] = [];
    const flush = () => { if (cur.length) pieces.push({ rs: cur, id, t0: cur[0].t, t1: cur[cur.length - 1].t, look: null }); cur = []; };
    for (const r of rs) {
      const last = cur[cur.length - 1];
      if (!last) { cur.push(r); continue; }
      const dt = r.t - last.t;
      if (dt > 0.7) { flush(); pending = []; cur.push(r); continue; }
      const ok = hyp(r.x - last.x, r.z - last.z) <= MAXV * Math.max(dt, 0.02) + 0.3;
      if (ok) { if (pending.length) { dropped += pending.length; pending = []; } cur.push(r); continue; }
      // Too far: hold it back; if the next few agree with each other (not with before), it's a new piece.
      pending.push(r);
      const p = pending;
      const consistent = p.length >= 3 && p.every((q, k) => !k || hyp(q.x - p[k - 1].x, q.z - p[k - 1].z) <= MAXV * Math.max(q.t - p[k - 1].t, 0.02) + 0.3);
      if (consistent) { flush(); cur = [...p]; pending = []; }
    }
    dropped += pending.length;
    flush();
  }
  return { pieces: pieces.filter((p) => p.rs.length >= 2 || p.t1 - p.t0 > 0), dropped };
}

/** Interpolated position of a piece at time t (null outside it). */
function posAt(p: Piece, t: number): [number, number] | null {
  if (t < p.t0 - 1e-6 || t > p.t1 + 1e-6) return null;
  const rs = p.rs; let lo = 0, hi = rs.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rs[m].t <= t) lo = m; else hi = m; }
  const a = rs[lo], b = rs[hi]; if (b.t - a.t < 1e-6) return [a.x, a.z];
  const k = (t - a.t) / (b.t - a.t); return [a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k];
}
function splitAt(p: Piece, t: number): Piece[] {
  const a = p.rs.filter((r) => r.t < t), b = p.rs.filter((r) => r.t >= t);
  return [a, b].filter((x) => x.length).map((rs) => ({ rs, id: p.id, t0: rs[0].t, t1: rs[rs.length - 1].t, look: null }));
}
/** Wherever two dancers come within half a metre, cut both — who comes out which side is decided by the joining. */
function cutAtCrossings(pieces: Piece[]) {
  const cuts = new Map<Piece, number[]>();
  for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
    const A = pieces[i], B = pieces[j];
    const t0 = Math.max(A.t0, B.t0), t1 = Math.min(A.t1, B.t1); if (t1 - t0 < 0.2) continue;
    let best = Infinity, bt = 0, inside = false;
    const ts = A.rs.filter((r) => r.t >= t0 && r.t <= t1).map((r) => r.t);
    for (const t of ts) {
      const a = posAt(A, t), b = posAt(B, t); if (!a || !b) continue;
      const d = hyp(a[0] - b[0], a[1] - b[1]);
      if (d < 0.5) { inside = true; if (d < best) { best = d; bt = t; } }
      else if (inside) { // left the close stretch: cut both at the closest moment (if not right at an end)
        for (const P of [A, B]) if (bt - P.t0 > 0.3 && P.t1 - bt > 0.3) (cuts.get(P) || cuts.set(P, []).get(P)!).push(bt);
        inside = false; best = Infinity;
      }
    }
  }
  const out: Piece[] = [];
  for (const p of pieces) {
    const cs = [...new Set(cuts.get(p) || [])].sort((a, b) => a - b);
    let rest = [p];
    for (const c of cs) { const last = rest.pop()!; rest.push(...splitAt(last, c)); }
    out.push(...rest);
  }
  return out;
}

// ───────────────────────── 2. who is who ─────────────────────────
type Chain = { pieces: Piece[]; t1: number; end: [number, number]; vel: [number, number]; look: number[] | null; looks: number };
const ends = (p: Piece, atEnd: boolean): { pos: [number, number]; vel: [number, number] } => {
  const rs = atEnd ? p.rs.filter((r) => r.t >= p.t1 - 0.5) : p.rs.filter((r) => r.t <= p.t0 + 0.5);
  const a = rs[0], b = rs[rs.length - 1], dt = b.t - a.t;
  const vel: [number, number] = dt > 0.15 ? [(b.x - a.x) / dt, (b.z - a.z) / dt] : [0, 0];
  const s = hyp(vel[0], vel[1]); if (s > 3) { vel[0] *= 3 / s; vel[1] *= 3 / s; }
  const r = atEnd ? b : a; return { pos: [r.x, r.z], vel };
};

function lookOf(looks: Look[], id: number, t0: number, t1: number): number[] | null {
  const ls = looks.filter((l) => l[1] === id && l[0] >= t0 - 0.5 && l[0] <= t1 + 0.5);
  if (!ls.length) return null;
  const out = new Array(24).fill(0); for (const l of ls) for (let i = 0; i < 24; i++) out[i] += l[2 + i] / ls.length;
  return out;
}

function link(pieces: Piece[], looks: Look[], cast: number) {
  for (const p of pieces) p.look = lookOf(looks, p.id, p.t0, p.t1);
  const order = [...pieces].sort((a, b) => a.t0 - b.t0);
  const chains: Chain[] = [];
  const unsure: { t: number; ids: Chain[] }[] = [];
  const cost = (c: Chain, p: Piece) => {
    const gap = p.t0 - c.t1; if (gap < -0.05) return Infinity;
    const g = Math.max(0, gap), s = ends(p, false);
    const k = Math.min(g, 0.8), pred: [number, number] = [c.end[0] + c.vel[0] * k, c.end[1] + c.vel[1] * k];
    const d = hyp(pred[0] - s.pos[0], pred[1] - s.pos[1]);
    if (g < 3 && d > 0.8 + 4 * g) return Infinity; // can't have got there
    const place = g < 3 ? d / (0.45 + 1.5 * g) : 0.6 + d / 8; // after a long time away, anywhere is possible
    return place + 1.6 * lookDist(c.look, p.look) + 0.12 * Math.min(g, 10) + (c.pieces[c.pieces.length - 1].id === p.id ? -0.25 : 0);
  };
  const add = (c: Chain, p: Piece) => {
    c.pieces.push(p); c.t1 = Math.max(c.t1, p.t1);
    const e = ends(p, true); c.end = e.pos; c.vel = e.vel;
    if (p.look) { const n = c.looks + 1; c.look = c.look ? c.look.map((v, i) => v + (p.look![i] - v) / n) : [...p.look]; c.looks = n; }
  };
  let i = 0;
  while (i < order.length) {
    // Pieces that start at about the same time are matched together (a crossing ends two and starts two).
    const batch: Piece[] = [];
    const t0 = order[i].t0; while (i < order.length && order[i].t0 - t0 < 0.4) batch.push(order[i++]);
    const pairs: { c: Chain; p: Piece; v: number }[] = [];
    for (const p of batch) for (const c of chains) { const v = cost(c, p); if (v < 4) pairs.push({ c, p, v }); }
    pairs.sort((a, b) => a.v - b.v);
    const usedC = new Set<Chain>(), usedP = new Set<Piece>();
    for (const pr of pairs) {
      if (usedC.has(pr.c) || usedP.has(pr.p)) continue;
      const full = cast > 0 && chains.length >= cast;
      const fresh = full ? 2.6 : pr.p.rs.length < 4 ? 1.6 : 1.15;
      if (pr.v > fresh) continue;
      // Not sure: another chain was nearly as good.
      const alt = pairs.filter((q) => q.p === pr.p && q.c !== pr.c && !usedC.has(q.c)).sort((a, b) => a.v - b.v)[0];
      if (alt && alt.v - pr.v < 0.25 && pr.c.t1 > pr.p.t0 - 0.6 && alt.c.t1 > pr.p.t0 - 0.6) unsure.push({ t: pr.p.t0, ids: [pr.c, alt.c] });
      usedC.add(pr.c); usedP.add(pr.p); add(pr.c, pr.p);
    }
    for (const p of batch) if (!usedP.has(p)) {
      // A brand-new person — unless that's more than the cast, or it's a scrap (then it's dropped as noise).
      if (cast > 0 && chains.length >= cast) { const best = chains.filter((c) => c.t1 < p.t0).sort((a, b) => cost(a, p) - cost(b, p))[0]; if (best && cost(best, p) < 2.6) { add(best, p); continue; } }
      if (p.rs.length < 3 && p.t1 - p.t0 < 0.3) continue;
      const c: Chain = { pieces: [], t1: -Infinity, end: [0, 0], vel: [0, 0], look: null, looks: 0 }; add(c, p); chains.push(c);
    }
  }
  // Second look over the whole piece: two people who are never on stage at the same time, where one ends about
  // where the other begins, are the same person (the first pass can't see that when a scrap got in the way).
  const t0Of = (c: Chain) => Math.min(...c.pieces.map((p) => p.t0));
  for (let round = 0; round < 50; round++) {
    let best: { a: Chain; b: Chain; v: number } | null = null;
    for (const A of chains) for (const B of chains) {
      if (A === B) continue;
      const bt0 = t0Of(B); if (bt0 < A.t1 - 0.3) continue;
      const first = B.pieces.reduce((x, y) => (y.t0 < x.t0 ? y : x));
      const v = cost({ ...A, t1: Math.min(A.t1, bt0) }, first);
      if (v < 1.7 && (!best || v < best.v)) best = { a: A, b: B, v };
    }
    if (!best) break;
    for (const p of [...best.b.pieces].sort((x, y) => x.t0 - y.t0)) add(best.a, p);
    chains.splice(chains.indexOf(best.b), 1);
  }
  // Numbers: each chain keeps the number it had most of the time (so names and earlier fixes still apply).
  const votes: { c: Chain; id: number; n: number }[] = [];
  for (const c of chains) { const m = new Map<number, number>(); for (const p of c.pieces) m.set(p.id, (m.get(p.id) || 0) + p.rs.length); for (const [id, n] of m) votes.push({ c, id, n }); }
  votes.sort((a, b) => b.n - a.n);
  const idOf = new Map<Chain, number>(), taken = new Set<number>();
  for (const v of votes) if (!idOf.has(v.c) && !taken.has(v.id) && v.id < 10000) { idOf.set(v.c, v.id); taken.add(v.id); }
  let free = 1; for (const c of chains) if (!idOf.has(c)) { while (taken.has(free)) free++; idOf.set(c, free); taken.add(free); }
  return { chains, idOf, unsure: unsure.map((u) => ({ t: u.t, ids: u.ids.map((c) => idOf.get(c)!) })) };
}

// ───────────────────────── 3. smooth ─────────────────────────
/** Constant-speed Kalman forwards, RTS backwards, on one axis. Returns position at each output time. */
function rts(ms: { t: number; v: number; r: number }[], outT: number[], q = 4): number[] {
  const times = [...new Set([...ms.map((m) => m.t), ...outT])].sort((a, b) => a - b);
  const byT = new Map<number, number[]>(); ms.forEach((m, i) => (byT.get(m.t) || byT.set(m.t, []).get(m.t)!).push(i));
  const n = times.length;
  const xf: [number, number][] = [], Pf: number[][] = [], xp: [number, number][] = [], Pp: number[][] = [];
  let x: [number, number] = [ms[0].v, 0], P = [1, 0, 0, 4]; // [p00 p01 p10 p11]
  let prevT = times[0];
  for (let k = 0; k < n; k++) {
    const dt = times[k] - prevT; prevT = times[k];
    // predict
    const x1: [number, number] = [x[0] + dt * x[1], x[1]];
    const d2 = dt * dt, d3 = d2 * dt, d4 = d3 * dt;
    const a = P[0] + dt * (P[1] + P[2]) + d2 * P[3], b = P[1] + dt * P[3], c = P[2] + dt * P[3], d = P[3];
    let Pk = [a + q * d4 / 4, b + q * d3 / 2, c + q * d3 / 2, d + q * d2];
    xp.push(x1); Pp.push(Pk);
    let xk = x1;
    for (const i of byT.get(times[k]) || []) {
      const z = ms[i].v, R = ms[i].r, S = Pk[0] + R, K0 = Pk[0] / S, K1 = Pk[2] / S, y = z - xk[0];
      xk = [xk[0] + K0 * y, xk[1] + K1 * y];
      Pk = [(1 - K0) * Pk[0], (1 - K0) * Pk[1], Pk[2] - K1 * Pk[0], Pk[3] - K1 * Pk[1]];
    }
    x = xk; P = Pk; xf.push(xk); Pf.push(Pk);
  }
  // backward
  const xs: [number, number][] = new Array(n); xs[n - 1] = xf[n - 1];
  let Ps = Pf[n - 1];
  for (let k = n - 2; k >= 0; k--) {
    const dt = times[k + 1] - times[k];
    const Pf_ = Pf[k], Pp1 = Pp[k + 1];
    // C = Pf F^T inv(Pp1)
    const FT = [Pf_[0] + dt * Pf_[1], Pf_[1], Pf_[2] + dt * Pf_[3], Pf_[3]]; // Pf * F^T
    const det = Pp1[0] * Pp1[3] - Pp1[1] * Pp1[2] || 1e-12;
    const inv = [Pp1[3] / det, -Pp1[1] / det, -Pp1[2] / det, Pp1[0] / det];
    const C = [FT[0] * inv[0] + FT[1] * inv[2], FT[0] * inv[1] + FT[1] * inv[3], FT[2] * inv[0] + FT[3] * inv[2], FT[2] * inv[1] + FT[3] * inv[3]];
    const e0 = xs[k + 1][0] - xp[k + 1][0], e1 = xs[k + 1][1] - xp[k + 1][1];
    xs[k] = [xf[k][0] + C[0] * e0 + C[1] * e1, xf[k][1] + C[2] * e0 + C[3] * e1];
    void Ps; Ps = Pf_;
  }
  const at = new Map(times.map((t, k) => [t, xs[k][0]]));
  return outT.map((t) => at.get(t)!);
}

/** Gaussian average of the other fields (picture box, hands, head) — those only draw the overlay. */
function others(rs: Rd[], t: number, sigma = 0.15): Row {
  let ws = 0; const acc = new Array(rs[0].r.length).fill(0);
  for (const r of rs) { const dt = r.t - t; if (Math.abs(dt) > 3 * sigma) continue; const w = Math.exp(-(dt * dt) / (2 * sigma * sigma)); ws += w; for (let n = 1; n < acc.length; n++) acc[n] += r.r[n] * w; }
  if (ws > 1e-3) return acc.map((v) => v / ws);
  // nearest either side, joined
  let a = rs[0], b = rs[rs.length - 1];
  for (const r of rs) { if (r.t <= t) a = r; if (r.t >= t) { b = r; break; } }
  const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
  return a.r.map((v, n) => v + ((b.r[n] ?? v) - v) * k);
}

// ───────────────────────── the whole thing ─────────────────────────
export function steady(raw: Frame[], opts: { looks?: Look[]; cast?: number; fixes?: Fix[]; removals?: Removal[]; grid?: number[]; /** The numbers were already worked out (a later pass, matched to the model): keep them. */ trustIds?: boolean } = {}): SteadyOut {
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  if (!raw.length) return { frames: [], flags: [], score: { steadiness: 100, jumps: 0, tooFast: 0, wobble95: 0, crossings: 0, unsure: 0, dropped: 0, people: 0 } };
  const grid = opts.grid || [...new Set(raw.map((f) => f.t))].sort((a, b) => a - b);
  const { all, dropped: dupes } = readings(raw);
  const { pieces, dropped } = cleanPieces(all);
  let chains: Chain[], idOf: Map<Chain, number>, unsure: { t: number; ids: number[] }[];
  if (opts.trustIds) {
    // One chain per number — they were joined up already; only cleaning and smoothing left to do.
    const by = new Map<number, Chain>();
    for (const p of pieces) { const c = by.get(p.id) || { pieces: [], t1: -Infinity, end: [0, 0] as [number, number], vel: [0, 0] as [number, number], look: null, looks: 0 }; c.pieces.push(p); c.t1 = Math.max(c.t1, p.t1); by.set(p.id, c); }
    chains = [...by.values()]; idOf = new Map([...by.entries()].map(([id, c]) => [c, id]));
    // Someone new from a later pass (a number from 20000 up) gets the next free number.
    const used = new Set([...idOf.values()].filter((v) => v < 20000)); let free = 1;
    for (const [c, id] of idOf) if (id >= 20000) { while (used.has(free)) free++; idOf.set(c, free); used.add(free); }
    unsure = [];
  } else ({ chains, idOf, unsure } = link(cutAtCrossings(pieces), opts.looks || [], opts.cast || 0));

  const out = new Map<number, Map<number, Row>>(); // grid index → id → row
  const gi = new Map(grid.map((t, i) => [t, i]));
  const flags: Flag[] = [];
  for (const c of chains) {
    const id = idOf.get(c)!;
    const rs = c.pieces.flatMap((p) => p.rs).sort((a, b) => a.t - b.t);
    if (!rs.length) continue;
    // Stretches: a chain away for more than 2.5 s (off stage, or hidden a long time) isn't drawn in between.
    const runs: Rd[][] = []; for (const r of rs) { const l = runs[runs.length - 1]; if (l && r.t - l[l.length - 1].t <= 2.5) l.push(r); else runs.push([r]); }
    for (const run of runs) {
      const t0 = Math.max(grid[0], run[0].t - 0.25), t1 = run[run.length - 1].t;
      const outT = grid.filter((t) => t >= t0 && t <= t1);
      if (!outT.length) continue;
      const mx = run.map((r) => ({ t: r.t, v: r.x, r: 0.09 ** 2 }));
      const mz = run.map((r) => ({ t: r.t, v: r.z, r: (r.hid ? 0.55 : 0.13) ** 2 }));
      const X = rts(mx, outT), Z = rts(mz, outT);
      // Speed limit, both ways.
      for (const dir of [1, -1]) for (let k = dir > 0 ? 1 : outT.length - 2; dir > 0 ? k < outT.length : k >= 0; k += dir) {
        const j = k - dir, dt = Math.abs(outT[k] - outT[j]), dx = X[k] - X[j], dz = Z[k] - Z[j], d = hyp(dx, dz), m = MAXV * dt;
        if (d > m && d > 1e-6) { X[k] = X[j] + dx * m / d; Z[k] = Z[j] + dz * m / d; }
      }
      // How sure: how close in time the nearest real reading is.
      let ri = 0;
      outT.forEach((t, k) => {
        while (ri + 1 < run.length && Math.abs(run[ri + 1].t - t) <= Math.abs(run[ri].t - t)) ri++;
        const away = Math.abs(run[ri].t - t), sure = Math.exp(-((away / 0.45) ** 2));
        const o = others(run, t);
        const row = o.map((v, n) => (n === 0 ? id : n === 1 ? X[k] : n === 2 ? Z[k] : n === HIDDEN ? (v > 0.5 ? 1 : 0) : v));
        row[0] = id; row[1] = X[k]; row[2] = Z[k]; row[SURE] = sure;
        const g = gi.get(t)!; if (!out.has(g)) out.set(g, new Map()); out.get(g)!.set(id, row.map((v, n) => (n === 0 ? v : r3(v))));
      });
      // Long filled gaps mid-stage: worth a look.
      for (let k = 1; k < run.length; k++) if (run[k].t - run[k - 1].t > 0.9) flags.push({ t: run[k - 1].t, to: run[k].t, kind: 'gap', ids: [id], note: `${id} not seen for ${(run[k].t - run[k - 1].t).toFixed(1)} s — placed where they were heading` });
    }
  }
  let frames: Frame[] = grid.map((t, i) => ({ t, p: [...(out.get(i)?.values() || [])].sort((a, b) => a[0] - b[0]) }));

  // Fixes by hand: swap two numbers from a moment on; "not a person" removes a number for a stretch.
  for (const f of [...(opts.fixes || [])].sort((a, b) => a.t - b.t)) for (const fr of frames) if (fr.t >= f.t - 1e-6) for (const r of fr.p) { if (r[0] === f.a) r[0] = f.b; else if (r[0] === f.b) r[0] = f.a; }
  for (const rm of opts.removals || []) for (const fr of frames) if (fr.t >= rm.from - 1e-6 && fr.t <= rm.to + 1e-6) fr.p = fr.p.filter((r) => r[0] !== rm.id);
  frames = frames.map((f) => ({ t: f.t, p: [...f.p].sort((a, b) => a[0] - b[0]) }));

  // ── 4. check against what was seen ──
  const rawAt = new Map<number, Rd[]>(); all.forEach((f, i) => { const t = raw[i].t; rawAt.set(t, [...(rawAt.get(t) || []), ...f]); });
  // Someone seen in the same place for half a second or more that the model doesn't have.
  let run: { t: number; to: number; x: number; z: number; n: number; of: number } | null = null;
  const endRun = () => { if (run && run.to - run.t >= 0.5 && run.n >= run.of * 0.6) flags.push({ t: run.t, to: run.to, kind: 'missed', ids: [], note: "Someone was seen here but isn't in the tracking" }); run = null; };
  for (const f of frames) {
    const seen = rawAt.get(f.t); if (!seen) continue;
    const miss = seen.filter((s) => !f.p.some((r) => hyp(r[1] - s.x, r[2] - s.z) < 0.8));
    if (run) {
      run.of++;
      const m = miss.find((s) => hyp(s.x - run!.x, s.z - run!.z) < 0.7);
      if (m) { run.n++; run.to = f.t; run.x = m.x; run.z = m.z; } else if (f.t - run.to > 0.35) endRun();
    }
    if (!run && miss.length) run = { t: f.t, to: f.t, x: miss[0].x, z: miss[0].z, n: 1, of: 1 };
  }
  endRun();
  for (const u of unsure) flags.push({ t: u.t, to: u.t + 0.5, kind: 'crossing', ids: u.ids, note: `${u.ids[0]} and ${u.ids[1]} crossed — check they kept the right numbers` });
  flags.sort((a, b) => a.t - b.t);

  // ── score ──
  let jumps = 0, tooFast = 0, rows = 0, sure = 0; const wob: number[] = [];
  const last = new Map<number, { t: number; x: number; z: number; vx: number; vz: number }>();
  let lastT = -Infinity;
  for (const f of frames) {
    for (const r of f.p) { rows++; if (r[SURE] >= 0.5) sure++; }
    if (f.t - lastT < 0.075) continue; // (score steps of about 1/12 s, however finely it was looked at)
    lastT = f.t;
    for (const r of f.p) {
    const l = last.get(r[0]);
    if (l && f.t - l.t < 0.5) {
      const dt = f.t - l.t, d = hyp(r[1] - l.x, r[2] - l.z);
      if (d > 1) jumps++; if (dt > 0 && d / dt > MAXV + 0.01) tooFast++;
      const vx = dt > 0 ? (r[1] - l.x) / dt : 0, vz = dt > 0 ? (r[2] - l.z) / dt : 0;
      if (dt > 0 && (l.vx || l.vz)) wob.push((hyp(vx - l.vx, vz - l.vz) / dt) / 36); // change of step, for a 1/6 s step (m)
      last.set(r[0], { t: f.t, x: r[1], z: r[2], vx, vz });
    } else last.set(r[0], { t: f.t, x: r[1], z: r[2], vx: 0, vz: 0 });
    }
  }
  wob.sort((a, b) => a - b);
  const flagged = flags.filter((f) => f.kind !== 'gap').reduce((s, f) => s + Math.max(0.5, f.to - f.t), 0);
  const dur = Math.max(1, grid[grid.length - 1] - grid[0]);
  const steadiness = Math.round(Math.max(0, (rows ? sure / rows : 1) * 100 - (flagged / dur) * 100));
  return { frames, flags, score: { steadiness, jumps, tooFast, wobble95: r3(wob[Math.floor(wob.length * 0.95)] || 0), crossings: unsure.length, unsure: rows - sure, dropped: dupes + dropped, people: chains.length } };
}

/** Readings from a closer look (or another pass) given the numbers of the model at that moment: nearest, within 0.7 m. */
export function matchToModel(frames: Frame[], model: Frame[], others: number | null = null): Frame[] {
  if (!model.length) return frames;
  const at = (t: number) => { let lo = 0, hi = model.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (model[m].t <= t) lo = m; else hi = m; } return [model[lo], model[hi]] as const; };
  const res = frames.map((f) => {
    const [a, b] = at(f.t), k = b.t > a.t ? Math.max(0, Math.min(1, (f.t - a.t) / (b.t - a.t))) : 0;
    const bm = new Map(b.p.map((r) => [r[0], r]));
    const ref = a.p.map((r) => { const q = bm.get(r[0]) || r; return { id: r[0], x: r[1] + (q[1] - r[1]) * k, z: r[2] + (q[2] - r[2]) * k }; });
    const pairs: { i: number; id: number; d: number }[] = [];
    f.p.forEach((r, i) => ref.forEach((q) => { const d = hyp(r[1] - q.x, r[2] - q.z); if (d < 0.7) pairs.push({ i, id: q.id, d }); }));
    pairs.sort((x, y) => x.d - y.d);
    const ui = new Set<number>(), uid = new Set<number>(), map = new Map<number, number>();
    for (const p of pairs) if (!ui.has(p.i) && !uid.has(p.id)) { ui.add(p.i); uid.add(p.id); map.set(p.i, p.id); }
    return { t: f.t, p: f.p.flatMap((r, i) => (map.has(i) ? [[map.get(i)!, ...r.slice(1)]] : others != null ? [[others + r[0], ...r.slice(1)]] : [])) };
  });
  if (others == null) return res;
  // Readings the model didn't have only count when they're someone it missed for a while (a second or more,
  // seen steadily) — not the odd stray reading.
  const runs = new Map<number, { t: number; i: number; j: number }[][]>();
  res.forEach((f, i) => f.p.forEach((r, j) => { if (r[0] < others) return; const rs = runs.get(r[0]) || [[]]; let cur = rs[rs.length - 1]; const last = cur[cur.length - 1]; if (last && f.t - last.t > 0.3) { cur = []; rs.push(cur); } cur.push({ t: f.t, i, j }); runs.set(r[0], rs); }));
  const drop = new Set<string>();
  for (const rs of runs.values()) for (const run of rs) if (run.length < 8 || run[run.length - 1].t - run[0].t < 1) for (const x of run) drop.add(`${x.i}:${x.j}`);
  return res.map((f, i) => ({ t: f.t, p: f.p.filter((_, j) => !drop.has(`${i}:${j}`)) }));
}
