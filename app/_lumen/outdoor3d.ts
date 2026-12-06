import * as THREE from 'three';
import type { ShowState } from './types';

/** How far the field sits below the deck on an outdoor stage (a festival deck is about this high). */
export const GROUND = -1.6;

type Dim = <M extends THREE.MeshBasicMaterial | THREE.LineBasicMaterial | THREE.MeshStandardMaterial>(m: M) => M;

/** A night sky that follows the camera: a gradient dome and stars. */
export function makeSky(): THREE.Group {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(300, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTop: { value: new THREE.Color('#010309') }, uMid: { value: new THREE.Color('#060b1c') }, uLow: { value: new THREE.Color('#141a30') } },
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uLow; varying vec3 vDir;
        void main() { float h = vDir.y; vec3 c = mix(uLow, uMid, smoothstep(-0.02, 0.16, h)); c = mix(c, uTop, smoothstep(0.16, 0.75, h)); gl_FragColor = vec4(c, 1.0); }`,
    }),
  );
  dome.renderOrder = -10; dome.frustumCulled = false;
  const n = 1400, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const y = 0.06 + rnd() * 0.94, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * r * 290, y * 290, Math.sin(a) * r * 290], i * 3);
    const b = 0.35 + rnd() ** 3 * 0.65;
    col.set([b * 0.9, b * 0.94, b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false }));
  stars.renderOrder = -9; stars.frustumCulled = false;
  g.add(dome, stars);
  return g;
}

/** A length of box truss along x, centred: the four chords and a zigzag on each face. */
function trussLines(len: number, s: number, mat: THREE.LineBasicMaterial) {
  const h = s / 2, pts: number[] = [];
  const corners: [number, number][] = [[-h, -h], [h, -h], [h, h], [-h, h]];
  for (const [y, z] of corners) pts.push(-len / 2, y, z, len / 2, y, z);
  const bays = Math.max(1, Math.round(len / s));
  for (let f = 0; f < 4; f++) {
    const [y1, z1] = corners[f], [y2, z2] = corners[(f + 1) % 4];
    for (let i = 0; i < bays; i++) {
      const x1 = -len / 2 + (i * len) / bays, x2 = -len / 2 + ((i + 1) * len) / bays;
      if (i % 2) pts.push(x1, y2, z2, x2, y1, z1); else pts.push(x1, y1, z1, x2, y2, z2);
    }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(geo, mat);
}

/** A truss from a to b (any direction). */
function truss(a: THREE.Vector3, b: THREE.Vector3, s: number, line: THREE.LineBasicMaterial, chord: THREE.MeshStandardMaterial) {
  const len = a.distanceTo(b), g = new THREE.Group();
  g.add(trussLines(len, s, line));
  const h = s / 2;
  for (const [y, z] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
    const tube = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.05), chord); tube.position.set(0, y, z); g.add(tube);
  }
  g.position.copy(a).add(b).multiplyScalar(0.5);
  g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), b.clone().sub(a).normalize());
  return g;
}

function bannerTexture(text: string) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#060607'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#d9d6cc'; x.font = '600 64px "Helvetica Neue", Helvetica, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  const spaced = text.toUpperCase().split('').join('  ');
  x.fillText(spaced, c.width / 2, c.height / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/**
 * Everything around an open-air stage: the field, deck skirt, roof towers and canopy, the PA hangs and wings,
 * subs, the crowd barrier, a crowd, a front-of-house tent and a tree line on the horizon. Only shown in 3D.
 */
export function buildOutdoor(show: ShowState, dim: Dim): THREE.Group {
  const { width: W, depth: D, height: H } = show.stage;
  const g = new THREE.Group();
  const gy = GROUND;
  const metal = dim(new THREE.MeshStandardMaterial({ color: '#59616b', metalness: 0.6, roughness: 0.45 }));
  const lattice = dim(new THREE.LineBasicMaterial({ color: '#6b7480' }));
  const black = dim(new THREE.MeshStandardMaterial({ color: '#0b0c0e', roughness: 1 }));
  const cab = dim(new THREE.MeshStandardMaterial({ color: '#2c2e33', roughness: 0.7, metalness: 0.2 }));
  const grille = dim(new THREE.MeshStandardMaterial({ color: '#3a3d44', roughness: 0.9 }));

  // The field, and a darker worn patch where the crowd stands.
  const field = new THREE.Mesh(new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), dim(new THREE.MeshStandardMaterial({ color: '#0e1a10', roughness: 1 })));
  field.position.y = gy; g.add(field);
  const worn = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), dim(new THREE.MeshStandardMaterial({ color: '#15160f', roughness: 1 })));
  worn.scale.set(W * 1.6, 1, 36); worn.position.set(0, gy + 0.01, 26); g.add(worn);

  // The deck: skirt on the front and sides, and the stage's underside.
  const skirt = (w: number, x: number, z: number, ry: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, -gy), black); m.position.set(x, gy / 2, z); m.rotation.y = ry; g.add(m); };
  skirt(W, 0, 0.002, 0); skirt(D, -W / 2 - 0.002, -D / 2, -Math.PI / 2); skirt(D, W / 2 + 0.002, -D / 2, Math.PI / 2);
  // Wings: decks either side for the PA and crew.
  for (const sx of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(6.4, -gy, D + 1), black); wing.position.set(sx * (W / 2 + 3.2), gy / 2, -D / 2 + 0.5); g.add(wing);
  }

  // Roof: four towers, a grid of truss on top and an arched canopy.
  const roofY = H + 1.8, tx = W / 2 + 1.7, zf = 1.2, zb = -D - 0.8, s = 0.76;
  for (const x of [-tx, tx]) for (const z of [zf, zb]) {
    g.add(truss(new THREE.Vector3(x, gy, z), new THREE.Vector3(x, roofY + 0.4, z), s, lattice, metal));
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.25, 2.2), metal); base.position.set(x, gy + 0.12, z); g.add(base);
  }
  const R = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c);
  for (const z of [zf, zb, (zf + zb) / 2, zf + (zb - zf) * 0.25, zf + (zb - zf) * 0.75]) g.add(truss(R(-tx, roofY, z), R(tx, roofY, z), s, lattice, metal));
  for (const x of [-tx, tx, 0]) g.add(truss(R(x, roofY, zf), R(x, roofY, zb), s, lattice, metal));
  const span = tx * 2 + 1.6, rise = 3.4, rad = (span * span / 4 + rise * rise) / (2 * rise), half = Math.asin(span / 2 / rad);
  const canopyGeo = new THREE.CylinderGeometry(rad, rad, zf - zb + 2.4, 48, 1, true, Math.PI - half, half * 2).rotateX(Math.PI / 2);
  const canopy = new THREE.Mesh(canopyGeo, dim(new THREE.MeshStandardMaterial({ color: '#1b1e23', roughness: 0.95, side: THREE.DoubleSide })));
  canopy.position.set(0, roofY + 0.45 - rad * Math.cos(half), (zf + zb) / 2); g.add(canopy);
  // Front valance with the stage name.
  const valance = new THREE.Mesh(new THREE.PlaneGeometry(tx * 2 + 1, 1.4), new THREE.MeshBasicMaterial({ map: bannerTexture('Main Stage') }));
  dim(valance.material as THREE.MeshBasicMaterial);
  valance.position.set(0, roofY + 0.2, zf + 0.5); g.add(valance);
  // Back scrim from the deck to the roof.
  const scrim = new THREE.Mesh(new THREE.PlaneGeometry(tx * 2, roofY), black); scrim.position.set(0, roofY / 2, -D - 0.35); g.add(scrim);
  // Side scrims behind the towers, open at the front.
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.55, roofY), black); side.position.set(sx * (tx + 0.1), roofY / 2, -D * 0.72); side.rotation.y = -sx * Math.PI / 2; g.add(side);
  }

  // PA: a line array on each side, curving down towards the crowd, with a bumper and chains.
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + 3.4), top = H - 0.2, z = 0.7;
    let y = top, zz = z, ang = 0;
    const bump = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.8), metal); bump.position.set(x, top + 0.08, z); g.add(bump);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, roofY - top), metal); chain.position.set(x, (roofY + top) / 2, z); g.add(chain);
    for (let i = 0; i < 14; i++) {
      const h = 0.38;
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.34, h, 0.62), cab);
      box.position.set(x, y - (h / 2) * Math.cos(ang), zz + (h / 2) * Math.sin(ang)); box.rotation.x = ang; g.add(box);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.26, h * 0.86), grille);
      face.position.set(0, 0, 0.312); box.add(face);
      y -= h * Math.cos(ang); zz += h * Math.sin(ang);
      ang += (0.4 + i * i * 0.05) * Math.PI / 180;
    }
    // Side fills / outfills hung slightly further out and turned in.
    const out = new THREE.Group();
    for (let i = 0; i < 8; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.36, 0.58), cab); b.position.y = -i * 0.37; b.rotation.x = i * 0.02; out.add(b); }
    out.position.set(sx * (W / 2 + 5.4), H - 0.8, 0.2); out.rotation.y = -sx * 0.35; g.add(out);
  }
  // Subs along the front of the stage, in the pit.
  const subs = Math.max(4, Math.round(W / 2.2));
  for (let i = 0; i < subs; i++) {
    const sub = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.62, 0.95), cab);
    sub.position.set((i / (subs - 1) - 0.5) * (W - 1.6), gy + 0.31, 1.0); g.add(sub);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.5), grille); face.position.set(0, 0, 0.48); sub.add(face);
  }
  // Crowd barrier with a walkway behind it.
  const bw = W + 10, bz = 2.8;
  const barrier = new THREE.Mesh(new THREE.BoxGeometry(bw, 1.15, 0.12), metal); barrier.position.set(0, gy + 0.58, bz); g.add(barrier);
  const foot = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.06, 1.1), metal); foot.position.set(0, gy + 0.03, bz + 0.5); g.add(foot);

  // The crowd: simple figures, thinning out towards the back, with a gap for front of house.
  const fohZ = 30;
  const spots: { x: number; z: number; s: number; c: number }[] = [];
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let z = bz + 1.2; z < 62; z += 0.62) {
    const halfW = W / 2 + 2 + (z - bz) * 0.42;
    const keep = Math.max(0.12, 0.95 - (z - bz) / 58);
    for (let x = -halfW; x <= halfW; x += 0.6) {
      if (rnd() > keep) continue;
      const px = x + (rnd() - 0.5) * 0.4, pz = z + (rnd() - 0.5) * 0.4;
      if (Math.abs(px) < 5 && Math.abs(pz - fohZ) < 4.2) continue;
      spots.push({ x: px, z: pz, s: 0.88 + rnd() * 0.24, c: 0.025 + rnd() * 0.045 });
    }
  }
  const body = new THREE.CapsuleGeometry(0.2, 0.95, 3, 7);
  const crowd = new THREE.InstancedMesh(body, dim(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 })), spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  spots.forEach((p, i) => {
    sc.set(1, p.s, 1); v.set(p.x, gy + 0.675 * p.s, p.z);
    crowd.setMatrixAt(i, m4.compose(v, q, sc));
    crowd.setColorAt(i, col.setRGB(p.c, p.c * 0.98, p.c * 1.05));
  });
  crowd.instanceMatrix.needsUpdate = true; if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  g.add(crowd);

  // Front of house: a tent with the desk under it.
  const tent = new THREE.Group();
  const riser = new THREE.Mesh(new THREE.BoxGeometry(7, 0.5, 5), black); riser.position.y = 0.25; tent.add(riser);
  for (const x of [-3.3, 3.3]) for (const z of [-2.3, 2.3]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3), metal); pole.position.set(x, 2, z); tent.add(pole); }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.9, 1.4, 4, 1, true).rotateY(Math.PI / 4), dim(new THREE.MeshStandardMaterial({ color: '#22252b', roughness: 1, side: THREE.DoubleSide })));
  roof.scale.set(1, 1, 0.74); roof.position.y = 4.2; tent.add(roof);
  const desk = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 1.1), cab); desk.position.set(0, 0.95, -0.6); tent.add(desk);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.6).rotateX(-Math.PI / 2.6), new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.35 }));
  glow.position.set(0, 1.45, -0.55); tent.add(glow);
  tent.position.set(0, gy, fohZ); g.add(tent);

  // Delay towers halfway back.
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + 8), z = 40;
    g.add(truss(new THREE.Vector3(x, gy, z), new THREE.Vector3(x, gy + 9, z), 0.5, lattice, metal));
    const hang = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 0.6), cab); hang.position.set(x, gy + 7.4, z - 0.6); hang.rotation.x = 0.12; g.add(hang);
  }

  // A tree line on the horizon.
  const segs = 240, rad2 = 170, pts: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const hgt = 7 + 3 * Math.sin(a * 7) + 2.2 * Math.sin(a * 23 + 1) + 1.4 * Math.sin(a * 61 + 2) + (i % 3 ? 0 : 1.2);
    pts.push(Math.cos(a) * rad2, gy - 0.5, Math.sin(a) * rad2, Math.cos(a) * rad2, gy + hgt, Math.sin(a) * rad2);
    if (i < segs) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const treeGeo = new THREE.BufferGeometry(); treeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); treeGeo.setIndex(idx);
  g.add(new THREE.Mesh(treeGeo, new THREE.MeshBasicMaterial({ color: '#020306', side: THREE.DoubleSide })));
  return g;
}

/**
 * Built-in visuals for the LED wall when it isn't playing a video: a sun with scan lines over a moving grid, in the
 * colour the rig is putting out (or a slow drift of colour when the lights are off), pulsing on the beat.
 */
export class WallVisuals {
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private col = new THREE.Color('#7c3aed');
  private last = 0;
  constructor() {
    this.canvas.width = 640; this.canvas.height = 300;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace;
  }
  /** `rig`: the average colour of the lit lights (or null when they're off); `beat`: 0..1 through the current beat. */
  draw(now: number, rig: THREE.Color | null, beat: number) {
    if (now - this.last < 33) return;
    this.last = now;
    const t = now / 1000, { ctx: x, canvas: c } = this;
    const want = rig ?? new THREE.Color().setHSL((t * 0.02) % 1, 0.75, 0.55);
    this.col.lerp(want, 0.08);
    const hsl = { h: 0, s: 0, l: 0 }; this.col.getHSL(hsl);
    const hue = hsl.h * 360, sat = Math.max(55, hsl.s * 100);
    const W = c.width, H = c.height, hor = H * 0.62, pulse = 0.8 + 0.2 * (1 - beat) ** 3;
    const sky = x.createLinearGradient(0, 0, 0, hor);
    sky.addColorStop(0, `hsl(${hue + 30}, ${sat}%, 4%)`); sky.addColorStop(1, `hsl(${hue}, ${sat}%, ${16 * pulse}%)`);
    x.fillStyle = sky; x.fillRect(0, 0, W, hor);
    // Sun with scan-line cuts.
    const r = H * 0.34, cx = W / 2, cy = hor - r * 0.15;
    const sun = x.createLinearGradient(0, cy - r, 0, cy + r);
    sun.addColorStop(0, `hsl(${hue + 40}, 100%, ${70 * pulse}%)`); sun.addColorStop(1, `hsl(${hue - 20}, ${sat}%, ${48 * pulse}%)`);
    x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.clip();
    x.fillStyle = sun; x.fillRect(cx - r, cy - r, r * 2, r * 2);
    x.fillStyle = `hsl(${hue}, ${sat}%, 6%)`;
    for (let i = 0; i < 7; i++) { const yy = cy + r * (0.05 + i * 0.14) + ((t * 18) % (r * 0.14)); x.fillRect(cx - r, yy, r * 2, 2 + i * 1.6); }
    x.restore();
    // Floor grid rushing towards the crowd.
    x.fillStyle = `hsl(${hue}, ${sat}%, 3%)`; x.fillRect(0, hor, W, H - hor);
    x.strokeStyle = `hsla(${hue + 10}, 100%, ${60 * pulse}%, 0.9)`; x.lineWidth = 1.5;
    x.beginPath();
    for (let i = -14; i <= 14; i++) { x.moveTo(cx + i * 6, hor); x.lineTo(cx + i * 70, H); }
    const phase = (t * 0.9) % 1;
    for (let k = 0; k < 9; k++) { const d = (k + phase) / 9; const yy = hor + (H - hor) * d * d; x.moveTo(0, yy); x.lineTo(W, yy); }
    x.stroke();
    // Horizon glow.
    const glow = x.createLinearGradient(0, hor - 10, 0, hor + 16);
    glow.addColorStop(0, 'hsla(0,0%,100%,0)'); glow.addColorStop(0.5, `hsla(${hue + 20}, 100%, 75%, ${0.55 * pulse})`); glow.addColorStop(1, 'hsla(0,0%,100%,0)');
    x.fillStyle = glow; x.fillRect(0, hor - 10, W, 26);
    this.texture.needsUpdate = true;
  }
  dispose() { this.texture.dispose(); }
}
