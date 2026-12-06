// Maps points seen by the camera (0..1 across and down the picture) onto the stage floor (metres),
// from four matching points: the stage corners clicked on the camera picture.

export type Pt = [number, number];
export type Homography = number[]; // 3x3, row-major, h[8] = 1

/** Solve the 8 unknowns of a homography from four point pairs (src → dst). Returns null if the points are degenerate. */
export function solveHomography(src: Pt[], dst: Pt[]): Homography | null {
  if (src.length !== 4 || dst.length !== 4) return null;
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  // Gaussian elimination with partial pivoting on the 8x9 augmented matrix.
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  const h = A.map((row, i) => row[8] / row[i]);
  return [...h, 1];
}

export function applyHomography(h: Homography, [x, y]: Pt): Pt {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

/**
 * Least-squares homography from four or more point pairs (more points = less error from any one bad click).
 * Coordinates are normalised first (Hartley) so picture units (0..1) and stage metres don't fight.
 */
export function fitHomography(src: Pt[], dst: Pt[]): Homography | null {
  const n = Math.min(src.length, dst.length);
  if (n < 4) return null;
  if (n === 4) return solveHomography(src.slice(0, 4), dst.slice(0, 4));
  const norm = (pts: Pt[]) => {
    const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const d = pts.reduce((s, p) => s + Math.hypot(p[0] - mx, p[1] - my), 0) / pts.length || 1;
    const k = Math.SQRT2 / d;
    return { T: [k, 0, -k * mx, 0, k, -k * my, 0, 0, 1], pts: pts.map(([x, y]) => [(x - mx) * k, (y - my) * k] as Pt) };
  };
  const S = norm(src.slice(0, n)), D = norm(dst.slice(0, n));
  // Normal equations for the 8 unknowns (h9 = 1).
  const M = Array.from({ length: 8 }, () => new Array(9).fill(0));
  for (let i = 0; i < n; i++) {
    const [x, y] = S.pts[i], [u, v] = D.pts[i];
    for (const row of [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]]) {
      for (let a = 0; a < 8; a++) { for (let b = 0; b < 8; b++) M[a][b] += row[a] * row[b]; M[a][8] += row[a] * row[8]; }
    }
  }
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 8; r++) { if (r === c) continue; const f = M[r][c] / M[c][c]; for (let k = c; k < 9; k++) M[r][k] -= f * M[c][k]; }
  }
  const hn = [...M.map((row, i) => row[8] / row[i]), 1];
  // Undo the normalisation: H = D.T⁻¹ · Hn · S.T
  const H = mul(inv3(D.T)!, mul(hn, S.T));
  return H.map((v) => v / H[8]);
}

/** 3×3 matrix product (row-major). */
export function mul(a: number[], b: number[]) {
  const o = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) o[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c];
  return o;
}
/** 3×3 inverse (row-major), or null if singular. */
export function inv3(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-14) return null;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det);
}
