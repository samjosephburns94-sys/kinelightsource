import * as THREE from 'three';
import type { SfxType } from './sfx';

/** Whether a pyro / SFX device is going off, and how hard (0..1), from the values being sent to it. */
export function sfxLevel(cfg: { fireChannel: number; fireValue: number; safetyChannel: number | null; safetyValue: number } | undefined, out: number[]) {
  if (!cfg) return 0;
  if (cfg.safetyChannel != null && (out[cfg.safetyChannel] || 0) < Math.max(1, cfg.safetyValue * 0.5)) return 0;
  return Math.max(0, Math.min(1, (out[cfg.fireChannel] || 0) / Math.max(1, cfg.fireValue)));
}

/** A soft, glowing plume: brightest at the nozzle, fading towards the top and the edges, with rolling turbulence. */
const plumeMat = (bottom: string, top: string, alpha: number) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uBottom: { value: new THREE.Color(bottom) }, uTop: { value: new THREE.Color(top) }, uAlpha: { value: alpha }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vView;
    void main() { vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 uBottom; uniform vec3 uTop; uniform float uAlpha; uniform float uTime; varying vec2 vUv; varying vec3 vN; varying vec3 vView;
    void main() {
      float edge = pow(abs(dot(normalize(vN), normalize(vView))), 1.6);
      float fade = smoothstep(0.0, 0.06, vUv.y) * pow(1.0 - vUv.y, 1.4);
      float roll = 0.7 + 0.3 * sin(vUv.y * 22.0 - uTime * 11.0 + vUv.x * 18.85) * sin(vUv.y * 9.0 - uTime * 5.0 - vUv.x * 12.57);
      gl_FragColor = vec4(mix(uBottom, uTop, vUv.y) * uAlpha * edge * fade * roll, 1.0);
    }`,
});
/** An upward cone, narrow at the nozzle (y = 0) and wide at the top (y = 1). */
const plumeGeo = (topR: number, segs = 18) => new THREE.CylinderGeometry(topR, 0.04, 1, segs, 6, true).translate(0, 0.5, 0);

/**
 * What a firing device looks like in the 3D view: a CO₂ plume, a flame, a cold-spark fountain, a gerb or a burst
 * of confetti. Only drawn while it fires; `height` (0..1) comes from a height channel when the device has one.
 */
export class SfxVisual {
  readonly obj = new THREE.Group();
  private parts: { mesh: THREE.Object3D; kind: 'plume' | 'inner' | 'points' }[] = [];
  private pts: THREE.Points | null = null;
  private seeds: Float32Array | null = null;
  private start = -1;
  constructor(readonly type: SfxType) {
    const add = (mesh: THREE.Object3D, kind: 'plume' | 'inner' | 'points') => { this.obj.add(mesh); this.parts.push({ mesh, kind }); };
    if (type === 'co2') { add(new THREE.Mesh(plumeGeo(1.1), plumeMat('#ffffff', '#9fb4c8', 0.9)), 'plume'); add(new THREE.Mesh(plumeGeo(0.45), plumeMat('#ffffff', '#dbe7f2', 0.7)), 'inner'); }
    else if (type === 'flame') { add(new THREE.Mesh(plumeGeo(0.85), plumeMat('#ffb347', '#ff3b0a', 1.6)), 'plume'); add(new THREE.Mesh(plumeGeo(0.38), plumeMat('#fff4c2', '#ff8a1f', 1.4)), 'inner'); }
    else if (type === 'spark' || type === 'pyro' || type === 'confetti') {
      const n = type === 'confetti' ? 420 : 260;
      const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      this.seeds = new Float32Array(n * 4);
      const palette = ['#f43f5e', '#facc15', '#38bdf8', '#a3e635', '#f472b6', '#ffffff'].map((c) => new THREE.Color(c));
      for (let i = 0; i < n; i++) {
        this.seeds.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
        const c = type === 'confetti' ? palette[i % palette.length] : new THREE.Color(type === 'pyro' ? '#fff3c4' : '#ffcf6b');
        col.set([c.r, c.g, c.b], i * 3);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      this.pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: type === 'confetti' ? 0.09 : 0.06, vertexColors: true, transparent: true, depthWrite: false, blending: type === 'confetti' ? THREE.NormalBlending : THREE.AdditiveBlending, fog: false }));
      this.pts.frustumCulled = false;
      add(this.pts, 'points');
    }
    this.obj.visible = false;
  }

  update(level: number, now: number, height = 1) {
    const on = level > 0.04;
    // Confetti keeps falling for a few seconds after the shot.
    const t = (now - this.start) / 1000;
    if (on && this.start < 0) this.start = now;
    if (!on && this.type !== 'confetti') this.start = -1;
    if (!on && this.type === 'confetti' && (this.start < 0 || t > 6)) this.start = -1;
    const show = on || (this.type === 'confetti' && this.start >= 0);
    this.obj.visible = show;
    if (!show) return;
    const flick = 0.85 + 0.15 * Math.sin(now / 37) * Math.sin(now / 53 + 1);
    for (const p of this.parts) {
      if (p.kind === 'points') continue;
      ((p.mesh as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uTime.value = now / 1000;
      const tall = this.type === 'co2' ? 6.5 : 4.2;
      const grow = Math.min(1, t / 0.18);
      const h = tall * (0.6 + 0.4 * height) * level * grow * (p.kind === 'inner' ? 0.7 : 1) * flick;
      p.mesh.scale.set(flick, Math.max(0.01, h), flick);
    }
    if (this.pts && this.seeds) {
      const a = this.pts.geometry.getAttribute('position') as THREE.BufferAttribute, s = this.seeds;
      const n = a.count;
      for (let i = 0; i < n; i++) {
        const r1 = s[i * 4], r2 = s[i * 4 + 1], r3 = s[i * 4 + 2], r4 = s[i * 4 + 3];
        let x = 0, y = 0, z = 0;
        if (this.type === 'confetti') {
          // Up fast, then flutter down slowly, spreading out.
          const ang = r1 * Math.PI * 2, spread = 1.5 + r2 * 4, up = 7 + r3 * 4;
          const rise = Math.min(t, 0.5) / 0.5;
          const fall = Math.max(0, t - 0.5);
          y = up * (1 - (1 - rise) ** 2) - fall * (0.6 + r4 * 0.5);
          x = Math.cos(ang) * spread * rise + Math.sin(t * 2 + r4 * 6) * 0.25 * fall;
          z = Math.sin(ang) * spread * rise + Math.cos(t * 2 + r1 * 6) * 0.25 * fall;
          if (y < 0) y = -100;
        } else {
          // A fountain: each spark loops on its own short life.
          const life = 0.9 + r1 * 0.5, age = ((now / 1000 + r2 * 10) % life);
          const vy = (this.type === 'pyro' ? 8 : 5.5) * (0.55 + 0.45 * height) * (0.75 + r3 * 0.35) * level;
          const ang = r4 * Math.PI * 2, vh = 0.25 + r1 * 0.55;
          y = vy * age - 4.9 * age * age;
          x = Math.cos(ang) * vh * age; z = Math.sin(ang) * vh * age;
          if (y < 0) y = -100;
        }
        a.setXYZ(i, x, y, z);
      }
      a.needsUpdate = true;
    }
  }

  dispose() {
    this.obj.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); });
  }
}
