import { applyHomography, inv3, type Homography, type Pt } from './homography';

// The camera, worked out from the floor calibration. A homography only knows the floor; but the same numbers also
// say where the camera is (height, distance, angle) and how zoomed in it is — which means Kinelight can tell how tall a
// person should look anywhere on stage, find someone's floor spot from their head when their feet are hidden, and
// put heads and hands at the right height.
//
// Picture coordinates are 0..1 across and down; the stage floor is (x across, z depth) in metres; height is up.

export type CameraModel = {
  /** Focal length, in units of the picture's height. */
  f: number;
  aspect: number;
  R: number[][]; // columns r1 (floor x), r2 (floor z), r3 (up)
  t: number[];
  /** Where the camera is: across, height, depth (metres). */
  pos: { x: number; y: number; z: number };
};

/** Work the camera out from the image→floor homography. Returns null if the calibration doesn't allow it. */
export function cameraFromHomography(h: Homography | null, aspect: number): CameraModel | null {
  if (!h) return null;
  const Hinv = inv3(h); // floor → picture
  if (!Hinv) return null;
  // Picture coords centred and in picture-height units: x' = (u − 0.5)·aspect, y' = v − 0.5.
  const A = [aspect, 0, -0.5 * aspect, 0, 1, -0.5, 0, 0, 1];
  const G = mulM(A, Hinv);
  const g = (r: number, c: number) => G[r * 3 + c];
  const g1 = [g(0, 0), g(1, 0), g(2, 0)], g2 = [g(0, 1), g(1, 1), g(2, 1)], g3 = [g(0, 2), g(1, 2), g(2, 2)];
  // Two ways to the focal length (the floor's axes must be at right angles and the same scale); use what's sound.
  const cands: number[] = [];
  const den1 = g1[2] * g2[2];
  if (Math.abs(den1) > 1e-12) { const f2 = -(g1[0] * g2[0] + g1[1] * g2[1]) / den1; if (f2 > 0) cands.push(f2); }
  const den2 = g2[2] ** 2 - g1[2] ** 2;
  if (Math.abs(den2) > 1e-12) { const f2 = (g1[0] ** 2 + g1[1] ** 2 - g2[0] ** 2 - g2[1] ** 2) / den2; if (f2 > 0) cands.push(f2); }
  if (!cands.length) return null;
  const f = Math.sqrt(cands.reduce((s, v) => s + v, 0) / cands.length);
  if (!(f > 0.2 && f < 20)) return null;
  const kinv = (v: number[]) => [v[0] / f, v[1] / f, v[2]];
  const a1 = kinv(g1), a2 = kinv(g2), a3 = kinv(g3);
  const lam = 2 / (Math.hypot(...a1) + Math.hypot(...a2));
  // (The scale's sign is free: pick the one that puts the stage in front of the camera.)
  const sg = a3[2] < 0 ? -1 : 1;
  let r1 = a1.map((v) => v * lam * sg), r2 = a2.map((v) => v * lam * sg);
  const t = a3.map((v) => v * lam * sg);
  // Tidy r1, r2 into a proper right angle.
  const n1 = Math.hypot(...r1); r1 = r1.map((v) => v / n1);
  const d = r1[0] * r2[0] + r1[1] * r2[1] + r1[2] * r2[2]; r2 = r2.map((v, i) => v - d * r1[i]);
  const n2 = Math.hypot(...r2); r2 = r2.map((v) => v / n2);
  let r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  // Camera centre in floor coordinates: C = −Rᵀt. "Up" must point towards the camera (it's above the floor).
  const C = (rr3: number[]) => [0, 1, 2].map((i) => -([r1, r2, rr3][i][0] * t[0] + [r1, r2, rr3][i][1] * t[1] + [r1, r2, rr3][i][2] * t[2]));
  let c = C(r3);
  if (c[2] < 0) { r3 = r3.map((v) => -v); c = C(r3); }
  if (c[2] < 0.3 || c[2] > 40) return null;
  return { f, aspect, R: [r1, r2, r3], t, pos: { x: c[0], y: c[2], z: c[1] } };
}

function mulM(a: number[], b: number[]) {
  const o = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let col = 0; col < 3; col++) for (let k = 0; k < 3; k++) o[r * 3 + col] += a[r * 3 + k] * b[k * 3 + col];
  return o;
}

/** Where a point on stage (x across, height y, z depth) appears in the picture (0..1), or null if behind the camera. */
export function project(cam: CameraModel, x: number, y: number, z: number): Pt | null {
  const [r1, r2, r3] = cam.R;
  const X = [0, 1, 2].map((i) => r1[i] * x + r2[i] * z + r3[i] * y + cam.t[i]);
  if (X[2] <= 1e-6) return null;
  return [(cam.f * X[0]) / X[2] / cam.aspect + 0.5, (cam.f * X[1]) / X[2] + 0.5];
}

/** How tall (in picture-height units) someone of height `h` standing at floor point (x, z) looks. */
export function apparentHeight(cam: CameraModel, x: number, z: number, h: number) {
  const a = project(cam, x, 0, z), b = project(cam, x, h, z);
  return a && b ? a[1] - b[1] : null;
}

/**
 * Someone's feet are hidden but their head is visible at picture point (u, v): where on the floor are they?
 * Walk along the floor from the camera until the head of a person that tall lands on that point.
 */
export function floorFromHead(cam: CameraModel, h: Homography, u: number, vHead: number, height: number): Pt | null {
  // Search the picture row of the feet (below the head) so that the projected head lands on vHead.
  let lo = vHead + 0.005, hi = 1.6;
  const headV = (vf: number) => { const fp = applyHomography(h, [u, vf]); const hp = project(cam, fp[0], height, fp[1]); return hp ? hp[1] : null; };
  const flo = headV(lo), fhi = headV(hi);
  if (flo == null || fhi == null) return null;
  // headV increases with vf (further down the picture → nearer → head lower too); bisection.
  if ((flo - vHead) * (fhi - vHead) > 0) return null;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2, m = headV(mid);
    if (m == null) return null;
    if ((m - vHead) * (flo - vHead) > 0) lo = mid; else hi = mid;
  }
  return applyHomography(h, [u, (lo + hi) / 2]);
}
