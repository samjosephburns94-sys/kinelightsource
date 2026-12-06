// Formations. Dancers mostly stand in shapes — rows (lines across the stage), a grid of rows and columns, a straight
// line at any angle (a diagonal), or a circle / arc. Knowing the shape makes the tracking steadier and lets Kinelight
// place people it can only half see: someone whose feet are hidden behind the front row is almost certainly in the
// next row back, and someone in a line is on that line, not wobbling half a metre either side of it.
//
// findFormation() looks at where everyone is standing on stage (metres) and says which shape fits, if any, and where
// each person would be if they were exactly in it. The tracker then pulls each person part of the way there.

export type Pt = { id: number; x: number; z: number };
export type Formation =
  | { kind: 'rows'; rows: { z: number; ids: number[] }[]; cols: { x: number; ids: number[] }[] }
  | { kind: 'line'; cx: number; cz: number; dx: number; dz: number; length: number; ids: number[] }
  | { kind: 'circle'; cx: number; cz: number; r: number; ids: number[] }
  /** A V, an M / W, or a zig-zag: straight arms meeting at corners (the corner points, in order). */
  | { kind: 'shape'; name: string; corners: { x: number; z: number }[]; ids: number[] }
  /** Pairs or small groups dotted round the stage. */
  | { kind: 'clusters'; groups: number[][] }
  | { kind: 'none' };
export type Fit = { formation: Formation; target: Map<number, { x: number; z: number }>; label: string };

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const sd = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };

/** Split values into groups wherever there's a gap bigger than `gap` (sorted 1-D clustering). */
function clusters(pts: Pt[], key: 'x' | 'z', gap: number) {
  const s = [...pts].sort((a, b) => a[key] - b[key]);
  const out: Pt[][] = [];
  for (const p of s) {
    const last = out[out.length - 1];
    if (last && p[key] - last[last.length - 1][key] <= gap) last.push(p); else out.push([p]);
  }
  return out;
}

/** Rows across the stage (people at about the same depth), and columns if they line up front-to-back too. */
function fitRows(pts: Pt[]) {
  // Depth is less certain the further upstage someone is (the camera sees the stage at a shallow angle), so rows
  // further back are allowed to be more ragged: depths are squeezed by distance before grouping into rows.
  const byId = new Map(pts.map((p) => [p.id, p]));
  const squeezed = pts.map((p) => ({ ...p, z: p.z / (1 + 0.07 * Math.abs(p.z)) }));
  const groups = clusters(squeezed, 'z', 0.5).map((g) => g.map((q) => byId.get(q.id)!));
  const rows = groups.filter((g) => g.length >= 3 && sd(g.map((p) => p.z)) < 0.28 * (1 + 0.07 * Math.abs(mean(g.map((p) => p.z)))));
  const inRows = rows.reduce((n, r) => n + r.length, 0);
  if (!rows.length || inRows < Math.max(3, pts.length * 0.7)) return null;
  const cols = rows.length >= 2 ? clusters(pts.filter((p) => rows.some((r) => r.includes(p))), 'x', 0.45).filter((g) => g.length >= 2 && sd(g.map((p) => p.x)) < 0.25) : [];
  const err = mean(rows.flatMap((r) => { const m = mean(r.map((p) => p.z)); return r.map((p) => Math.abs(p.z - m)); }));
  return { rows: rows.map((r) => ({ z: mean(r.map((p) => p.z)), ids: r.map((p) => p.id) })), cols: cols.map((c) => ({ x: mean(c.map((p) => p.x)), ids: c.map((p) => p.id) })), score: inRows / pts.length - err };
}

/** One straight line at any angle (a diagonal, or a line up- / downstage). */
function fitLine(pts: Pt[]) {
  if (pts.length < 4) return null;
  const cx = mean(pts.map((p) => p.x)), cz = mean(pts.map((p) => p.z));
  let sxx = 0, szz = 0, sxz = 0;
  for (const p of pts) { const a = p.x - cx, b = p.z - cz; sxx += a * a; szz += b * b; sxz += a * b; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), dx = Math.cos(th), dz = Math.sin(th);
  const along = pts.map((p) => (p.x - cx) * dx + (p.z - cz) * dz), off = pts.map((p) => -(p.x - cx) * dz + (p.z - cz) * dx);
  const length = Math.max(...along) - Math.min(...along), err = sd(off);
  if (length < 2 || err > 0.3) return null;
  return { cx, cz, dx, dz, length, err };
}

/** A circle or arc (least-squares circle through everyone). */
function fitCircle(pts: Pt[]) {
  if (pts.length < 5) return null;
  // Kåsa fit: x² + z² + D x + E z + F = 0.
  let sx = 0, sz = 0, sxx = 0, szz = 0, sxz = 0, sxr = 0, szr = 0, sr = 0;
  for (const p of pts) { const r = p.x * p.x + p.z * p.z; sx += p.x; sz += p.z; sxx += p.x * p.x; szz += p.z * p.z; sxz += p.x * p.z; sxr += p.x * r; szr += p.z * r; sr += r; }
  const n = pts.length;
  const A = [[sxx, sxz, sx], [sxz, szz, sz], [sx, sz, n]], B = [-sxr, -szr, -sr];
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(A); if (Math.abs(d) < 1e-9) return null;
  const col = (i: number) => A.map((row, j) => row.map((v, k) => (k === i ? B[j] : v)));
  const D = det(col(0)) / d, E = det(col(1)) / d, F = det(col(2)) / d;
  const cx = -D / 2, cz = -E / 2, r = Math.sqrt(Math.max(0, cx * cx + cz * cz - F));
  if (r < 0.8 || r > 7) return null;
  const err = sd(pts.map((p) => Math.hypot(p.x - cx, p.z - cz) - r));
  // Needs to go a fair way round (at least about a third of a circle) to be a circle rather than a gentle line.
  const ang = pts.map((p) => Math.atan2(p.z - cz, p.x - cx)).sort((a, b) => a - b);
  let maxGap = 0; for (let i = 0; i < ang.length; i++) maxGap = Math.max(maxGap, ((ang[(i + 1) % ang.length] - ang[i]) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI);
  const covered = 2 * Math.PI - maxGap;
  if (err > 0.28 || covered < 2.1) return null;
  return { cx, cz, r, err };
}

/** Least-squares line through some points: centre, direction, and the squared error. */
function lineOf(pts: Pt[]) {
  const cx = mean(pts.map((p) => p.x)), cz = mean(pts.map((p) => p.z));
  let sxx = 0, szz = 0, sxz = 0;
  for (const p of pts) { const a = p.x - cx, b = p.z - cz; sxx += a * a; szz += b * b; sxz += a * b; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), dx = Math.cos(th), dz = Math.sin(th);
  const sse = pts.reduce((s, p) => s + (-(p.x - cx) * dz + (p.z - cz) * dx) ** 2, 0);
  return { cx, cz, dx, dz, sse };
}
const meet = (a: ReturnType<typeof lineOf>, b: ReturnType<typeof lineOf>) => {
  const det = a.dx * -b.dz - a.dz * -b.dx;
  if (Math.abs(det) < 1e-6) return { x: (a.cx + b.cx) / 2, z: (a.cz + b.cz) / 2 };
  const t = ((b.cx - a.cx) * -b.dz - (b.cz - a.cz) * -b.dx) / det;
  return { x: a.cx + a.dx * t, z: a.cz + a.dz * t };
};

/**
 * V, M / W and zig-zags: the dancers, in order along the shape, split into 2–4 straight arms (best split found by
 * dynamic programming). Only accepted when every arm is genuinely straight, has enough dancers, and turns a real
 * corner into the next — so a loose crowd isn't called an M.
 */
function fitBent(pts: Pt[]) {
  if (pts.length < 5) return null;
  const orders: Pt[][] = [[...pts].sort((a, b) => a.x - b.x), [...pts].sort((a, b) => a.z - b.z)];
  const l = lineOf(pts); orders.push([...pts].sort((a, b) => (a.x * l.dx + a.z * l.dz) - (b.x * l.dx + b.z * l.dz)));
  let best: { name: string; segs: Pt[][]; lines: ReturnType<typeof lineOf>[]; rms: number } | null = null;
  for (const o of orders) {
    const n = o.length;
    for (const K of [2, 3, 4]) {
      const minLen = 3;
      if (n < K * (minLen - 1) + 1) continue;
      // Arms either share their corner dancer (someone standing on the point of the V) or don't (the corner
      // falls between two dancers) — try both. dp[k][j]: best error for k arms covering dancers up to j.
      const variants: Pt[][][] = [];
      for (const shared of [true, false]) {
        const end = shared ? n - 1 : n;
        const cost = (i: number, j: number) => lineOf(o.slice(i, shared ? j + 1 : j)).sse;
        const dp = Array.from({ length: K + 1 }, () => new Array(n + 1).fill(Infinity)), cut = Array.from({ length: K + 1 }, () => new Array(n + 1).fill(0));
        dp[0][0] = 0;
        const step = shared ? minLen - 1 : minLen;
        for (let k = 1; k <= K; k++) for (let j = k * step; j <= end; j++) for (let i = (k - 1) * step; i <= j - step; i++) {
          const c = dp[k - 1][i] + cost(i, j);
          if (c < dp[k][j]) { dp[k][j] = c; cut[k][j] = i; }
        }
        if (!Number.isFinite(dp[K][end])) continue;
        const sg: Pt[][] = []; let j = end;
        for (let k = K; k >= 1; k--) { const i = cut[k][j]; sg.unshift(o.slice(i, shared ? j + 1 : j)); j = i; }
        variants.push(sg);
      }
      if (!variants.length) continue;
      const score = (sg: Pt[][]) => sg.reduce((t, x) => t + lineOf(x).sse, 0) / n;
      const segs = variants.sort((a, b) => score(a) - score(b))[0];
      const lines = segs.map(lineOf), rms = Math.sqrt(score(segs));
      // Every arm straight, at least ~1 m long, and a real corner (25°+) between neighbours.
      const len = (sg: Pt[], ln: ReturnType<typeof lineOf>) => { const t = sg.map((p) => p.x * ln.dx + p.z * ln.dz); return Math.max(...t) - Math.min(...t); };
      // Each arm's own wobble is checked too (one messy arm can hide in a good average).
      if (rms > 0.2 || segs.some((sg, i) => len(sg, lines[i]) < 0.9 || Math.sqrt(lines[i].sse / sg.length) > 0.25)) continue;
      let ok = true;
      for (let i = 1; i < K; i++) { const c = Math.abs(lines[i - 1].dx * lines[i].dx + lines[i - 1].dz * lines[i].dz); if (c > Math.cos((25 * Math.PI) / 180)) ok = false; }
      if (!ok) continue;
      // Fewer arms win unless more arms fit clearly better.
      const pen = rms + K * 0.03 + segs.filter((sg) => sg.length < 3).length * 0.05; // two-dancer arms are weak evidence
      const name = K === 2 ? 'V' : K === 3 ? 'Zig-zag' : 'M / W';
      if (!best || pen < best.rms) best = { name, segs, lines, rms: pen };
      if (best && best.segs.length === K) break;
    }
  }
  if (!best) return null;
  // Name a V / M by which way it points.
  const corners = best.lines.slice(1).map((ln, i) => meet(best!.lines[i], ln));
  if (best.segs.length === 2) {
    const ends = [best.segs[0][0], best.segs[1][best.segs[1].length - 1]];
    best.name = corners[0].z > mean(ends.map((p) => p.z)) ? 'V (point downstage)' : corners[0].z < mean(ends.map((p) => p.z)) ? 'V (point upstage)' : 'V';
  }
  // (Seen from the audience, upstage is "up": an M's middle corner dips downstage of its two peaks.)
  if (best.segs.length === 4) best.name = corners[1].z > corners[0].z ? 'M' : 'W';
  return { ...best, corners };
}

/** Which shape the dancers are in, and where each would stand if exactly in it. */
export function findFormation(pts: Pt[]): Fit {
  const none: Fit = { formation: { kind: 'none' }, target: new Map(), label: '' };
  if (pts.length < 3) return none;
  const target = new Map<number, { x: number; z: number }>();
  const circle = fitCircle(pts), rows = fitRows(pts), line = fitLine(pts);
  if (circle && (!rows || circle.err < 0.15)) {
    for (const p of pts) { const a = Math.atan2(p.z - circle.cz, p.x - circle.cx); target.set(p.id, { x: circle.cx + Math.cos(a) * circle.r, z: circle.cz + Math.sin(a) * circle.r }); }
    return { formation: { kind: 'circle', cx: circle.cx, cz: circle.cz, r: circle.r, ids: pts.map((p) => p.id) }, target, label: `Circle · ${circle.r.toFixed(1)} m radius · ${pts.length} dancers` };
  }
  // V, M / W, zig-zag — when it isn't neat rows.
  // Rows vs a bent line: whichever explains everyone better (dancers not in any row count as badly explained).
  let bent = !line ? fitBent(pts) : null;
  if (bent && rows) {
    const inRows = new Set(rows.rows.flatMap((r) => r.ids));
    const rowErr = mean(pts.map((p) => { const r = rows.rows.find((q) => q.ids.includes(p.id)); return r ? Math.abs(p.z - r.z) : 0.6; })) + rows.rows.length * 0.03 + (inRows.size === pts.length ? 0 : 0.02);
    if (rowErr <= bent.rms || (inRows.size === pts.length && rows.rows.length >= 2 && bent.rms > rowErr * 0.5)) bent = null;
  }
  if (bent) {
    bent.segs.forEach((sg, i) => { const ln = bent.lines[i]; for (const p of sg) { const t = (p.x - ln.cx) * ln.dx + (p.z - ln.cz) * ln.dz; target.set(p.id, { x: ln.cx + t * ln.dx, z: ln.cz + t * ln.dz }); } });
    const first = bent.segs[0], last = bent.segs[bent.segs.length - 1];
    const proj = (p: Pt, ln: ReturnType<typeof lineOf>) => { const t = (p.x - ln.cx) * ln.dx + (p.z - ln.cz) * ln.dz; return { x: ln.cx + t * ln.dx, z: ln.cz + t * ln.dz }; };
    const corners = [proj(first[0], bent.lines[0]), ...bent.corners, proj(last[last.length - 1], bent.lines[bent.lines.length - 1])];
    return { formation: { kind: 'shape', name: bent.name, corners, ids: pts.map((p) => p.id) }, target, label: `${bent.name} · ${pts.length} dancers` };
  }
  // A single straight row across the stage is "rows"; any other single line (a diagonal) is "line".
  const lineIsAcross = line && Math.abs(line.dz) < 0.26;
  if (line && !lineIsAcross && (!rows || rows.rows.length === 1)) {
    for (const p of pts) { const t = (p.x - line.cx) * line.dx + (p.z - line.cz) * line.dz; target.set(p.id, { x: line.cx + t * line.dx, z: line.cz + t * line.dz }); }
    return { formation: { kind: 'line', ...line, ids: pts.map((p) => p.id) }, target, label: `Diagonal line · ${pts.length} dancers` };
  }
  if (rows) {
    for (const r of rows.rows) for (const id of r.ids) { const p = pts.find((q) => q.id === id)!; target.set(id, { x: p.x, z: r.z }); }
    for (const c of rows.cols) for (const id of c.ids) { const t = target.get(id); if (t) t.x = c.x; }
    const n = rows.rows.length;
    // Name the kind of rows: a grid (columns line up), staggered "windows" (each row fills the gaps of the one in
    // front), a wedge (rows growing 1, 2, 3… towards the back or the front), or just rows.
    const xsOf = (r: { ids: number[] }) => r.ids.map((id) => pts.find((p) => p.id === id)!.x).sort((a, b) => a - b);
    const byDepth = [...rows.rows].sort((a, b) => b.z - a.z);
    const counts = byDepth.map((r) => r.ids.length);
    const growing = n >= 2 && counts.every((c, i) => i === 0 || c === counts[i - 1] + 1);
    const shrinking = n >= 2 && counts.every((c, i) => i === 0 || c === counts[i - 1] - 1);
    // A grid: columns that run through (nearly) every row. Rows 1 and 3 lining up with row 2 in the gaps is
    // staggered "windows", not a grid.
    const through = rows.cols.filter((c) => c.ids.length >= Math.max(2, Math.ceil(n * 0.75)));
    const isGrid = n >= 2 && through.length >= 2 && through.reduce((t, c) => t + c.ids.length, 0) >= pts.length * 0.6;
    let staggered = n >= 2 && !isGrid;
    for (let i = 1; staggered && i < byDepth.length; i++) {
      const a = xsOf(byDepth[i - 1]), b = xsOf(byDepth[i]);
      // Each dancer in the row behind sits between two in front (not behind one).
      staggered = b.every((x) => { const d = Math.min(...a.map((y) => Math.abs(y - x))); const gap = a.length > 1 ? (a[a.length - 1] - a[0]) / (a.length - 1) : 2; return d > gap * 0.3; });
    }
    const label = isGrid ? `Grid · ${n} rows × ${through.length} columns`
      : (growing && counts[0] <= 2) || (shrinking && counts[counts.length - 1] <= 2) ? `Wedge · ${counts.join(' / ')} dancers`
      : staggered ? `Staggered rows · ${n} rows`
      : `${n} ${n === 1 ? 'row' : 'rows'} · ${rows.rows.map((r) => r.ids.length).join(' + ')} dancers`;
    return { formation: { kind: 'rows', rows: rows.rows, cols: isGrid ? through : [] }, target, label };
  }
  // Pairs / small groups: most dancers within arm's reach of one or two others, in several separate clumps.
  const groups: Pt[][] = [];
  for (const p of pts) {
    const g = groups.find((gr) => gr.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.9));
    if (g) g.push(p); else groups.push([p]);
  }
  for (let merged = true; merged;) { merged = false; for (let i = 0; i < groups.length && !merged; i++) for (let j = i + 1; j < groups.length && !merged; j++) if (groups[i].some((p) => groups[j].some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.9))) { groups[i].push(...groups[j]); groups.splice(j, 1); merged = true; } }
  const small = groups.filter((g) => g.length >= 2 && g.length <= 4);
  if (small.length >= 3 && small.reduce((n, g) => n + g.length, 0) >= pts.length * 0.75) {
    const pairs = small.every((g) => g.length === 2);
    return { formation: { kind: 'clusters', groups: small.map((g) => g.map((p) => p.id)) }, target, label: pairs ? `Pairs · ${small.length}` : `Small groups · ${small.length}` };
  }
  return none;
}

/** For someone whose depth is a guess (feet hidden): the row they're most likely in, if the dancers are in rows. */
export function nearestRow(f: Formation, z: number, behindZ?: number) {
  if (f.kind !== 'rows') return null;
  // Hidden behind someone means further upstage (more negative z) than the person in front.
  const cands = f.rows.filter((r) => behindZ == null || r.z < behindZ - 0.3);
  const pool = cands.length ? cands : f.rows;
  return pool.reduce((best, r) => (Math.abs(r.z - z) < Math.abs(best.z - z) ? r : best), pool[0]).z;
}


/**
 * Gaps in a formation where a dancer should be: in a row or along an arm, a space about twice the usual spacing is
 * someone missing (hidden, or not seen yet); so is a space at the end of a row that's shorter than the others.
 */
export function emptySlots(f: Formation, pts: Pt[]): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const along = (line: { x: number; z: number }[]) => {
    if (line.length < 2) return;
    const gaps = line.slice(1).map((p, i) => Math.hypot(p.x - line[i].x, p.z - line[i].z));
    const sp = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
    if (!(sp > 0.3)) return;
    gaps.forEach((g, i) => { const k = Math.round(g / sp) - 1; if (k > 3) return; for (let j = 1; j <= k; j++) { const t = j / (k + 1); out.push({ x: line[i].x + (line[i + 1].x - line[i].x) * t, z: line[i].z + (line[i + 1].z - line[i].z) * t }); } });
  };
  const at = (id: number) => pts.find((p) => p.id === id);
  if (f.kind === 'rows') {
    const rows = f.rows.map((r) => ({ z: r.z, ps: r.ids.map(at).filter((p): p is Pt => !!p).sort((a, b) => a.x - b.x) }));
    if (f.cols.length >= 2) {
      // A grid: every column in every row should have someone.
      // (Columns: those found, plus any x where at least half the rows have someone.)
      const xs = f.cols.map((c) => c.x);
      for (const r of rows) for (const p of r.ps) {
        if (xs.some((x) => Math.abs(x - p.x) < 0.4)) continue;
        if (rows.filter((q) => q.ps.some((o) => Math.abs(o.x - p.x) < 0.4)).length >= Math.ceil(rows.length / 2)) xs.push(p.x);
      }
      for (const r of rows) for (const x of xs) if (!r.ps.some((p) => Math.abs(p.x - x) < 0.4)) out.push({ x, z: r.z });
    } else {
      const longest = Math.max(...rows.map((r) => r.ps.length));
      rows.forEach((r) => {
        const before = out.length;
        along(r.ps);
        // Still shorter than the longest row once the gaps are filled: room at its ends (as many as it's short).
        let short = longest - r.ps.length - (out.length - before);
        if (r.ps.length < 2 || short <= 0) return;
        const sp = (r.ps[r.ps.length - 1].x - r.ps[0].x) / (r.ps.length - 1 + (out.length - before));
        let lo = r.ps[0].x, hi = r.ps[r.ps.length - 1].x;
        for (let i = 0; short > 0 && i < 4; i++, short--) { if (i % 2) { hi += sp; out.push({ x: hi, z: r.z }); } else { lo -= sp; out.push({ x: lo, z: r.z }); } }
      });
    }
  } else if (f.kind === 'line') {
    along(f.ids.map(at).filter((p): p is Pt => !!p).sort((a, b) => (a.x * f.dx + a.z * f.dz) - (b.x * f.dx + b.z * f.dz)));
  } else if (f.kind === 'shape') {
    for (let i = 1; i < f.corners.length; i++) {
      const A = f.corners[i - 1], B = f.corners[i], ux = B.x - A.x, uz = B.z - A.z, L2 = ux * ux + uz * uz || 1;
      const on = pts.filter((p) => { const t = ((p.x - A.x) * ux + (p.z - A.z) * uz) / L2; return t > -0.1 && t < 1.1 && Math.abs((p.x - A.x) * uz - (p.z - A.z) * ux) / Math.sqrt(L2) < 0.5; })
        .sort((p, q) => ((p.x - A.x) * ux + (p.z - A.z) * uz) - ((q.x - A.x) * ux + (q.z - A.z) * uz));
      along(on);
    }
  } else if (f.kind === 'circle') {
    const ang = f.ids.map(at).filter((p): p is Pt => !!p).map((p) => Math.atan2(p.z - f.cz, p.x - f.cx)).sort((a, b) => a - b);
    if (ang.length >= 3) {
      const gaps = ang.map((a, i) => ((ang[(i + 1) % ang.length] - a) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI);
      const sp = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
      gaps.forEach((g, i) => { const k = Math.round(g / sp) - 1; if (k > 3) return; /* an open arc, not a gap */ for (let j = 1; j <= k; j++) { const a = ang[i] + (g * j) / (k + 1); out.push({ x: f.cx + Math.cos(a) * f.r, z: f.cz + Math.sin(a) * f.r }); } });
    }
  }
  return out;
}
