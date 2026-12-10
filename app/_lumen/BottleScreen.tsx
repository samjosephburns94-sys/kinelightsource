'use client';
/**
 * The bottle screen (/?screen=bottle): put it on the video output, full screen. It stays black until a bottle show
 * plays, then draws live graphics for it in three.js: the client's name and message in their favourite colour, and a
 * scene for each of their four interests (bubbles for Cocktails, a spinning globe for Travel, bars for Dancing…).
 * A bottle show from Shows (no interests) gets champagne sparks and confetti. It follows /bottle/state on the bridge.
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { bottleApi, celebrating, type Booking, type BottleState } from './bottle';

type Motif = { group: THREE.Group; tick: (t: number, beat: number) => void };

/** Text drawn on a canvas, as a plane facing the camera. */
function textPlane(lines: { text: string; size: number; weight?: number; color: string }[], width = 2048) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  const h = lines.reduce((a, l) => a + l.size * 1.25, 0) + 40;
  c.width = width; c.height = Math.ceil(h);
  let y = 20;
  for (const l of lines) {
    let size = l.size;
    g.font = `${l.weight ?? 800} ${size}px -apple-system, system-ui, sans-serif`;
    while (g.measureText(l.text).width > width - 80 && size > 20) { size -= 4; g.font = `${l.weight ?? 800} ${size}px -apple-system, system-ui, sans-serif`; }
    g.fillStyle = l.color; g.textAlign = 'center'; g.textBaseline = 'top';
    g.shadowColor = l.color; g.shadowBlur = size * 0.25;
    g.fillText(l.text, width / 2, y + (l.size - size) / 2); y += l.size * 1.25;
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const w = 16, m = new THREE.Mesh(new THREE.PlaneGeometry(w, (w * c.height) / c.width), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  return m;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** One scene per interest. Each sits in its own part of the frame so four can play at once. */
function motif(name: string, col: THREE.Color, slot: number): Motif {
  const group = new THREE.Group();
  const side = slot % 2 === 0 ? -1 : 1, low = slot < 2 ? 1 : -1;
  group.position.set(side * 8.6, low < 0 ? -3.9 : 3.6, -2); group.scale.setScalar(0.85);
  const mat = (c = col, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o });
  const tint = (k: number) => col.clone().offsetHSL(k, 0, 0);
  switch (name) {
    case 'Dancing': case 'R&B': {
      if (name === 'R&B') {
        const rings = Array.from({ length: 5 }, (_, i) => { const r = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 8, 64), mat(tint(i * 0.04), 0.8)); group.add(r); return r; });
        return { group, tick: (t) => rings.forEach((r, i) => { const k = ((t * 0.25 + i / 5) % 1); r.scale.setScalar(0.3 + k * 3); (r.material as THREE.MeshBasicMaterial).opacity = 1 - k; r.rotation.x = 0.6; }) };
      }
      const bars = Array.from({ length: 9 }, (_, i) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1, 0.35), mat(tint(i * 0.02))); b.position.x = (i - 4) * 0.5; group.add(b); return b; });
      return { group, tick: (t, beat) => bars.forEach((b, i) => { const h = 0.3 + Math.abs(Math.sin(t * 3 + i * 0.7)) * 2.2 * (0.6 + beat * 0.4); b.scale.y = h; b.position.y = h / 2 - 1; }) };
    }
    case 'Pop': case 'Champagne': {
      const n = 160, geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), vel = new Float32Array(n * 3);
      const reset = (i: number) => { pos[i * 3] = rnd(-0.3, 0.3); pos[i * 3 + 1] = -2; pos[i * 3 + 2] = 0; vel[i * 3] = rnd(-1, 1); vel[i * 3 + 1] = rnd(3, 6); vel[i * 3 + 2] = rnd(-0.5, 0.5); };
      for (let i = 0; i < n; i++) { reset(i); pos[i * 3 + 1] = rnd(-2, 2); }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: name === 'Champagne' ? new THREE.Color('#ffd76a') : col, size: name === 'Pop' ? 0.18 : 0.1, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
      group.add(pts);
      let last = 0;
      return { group, tick: (t) => { const dt = Math.min(0.05, t - last); last = t; for (let i = 0; i < n; i++) { vel[i * 3 + 1] -= 4 * dt; pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt; if (pos[i * 3 + 1] < -2.2) reset(i); } geo.attributes.position.needsUpdate = true; } };
    }
    case 'House music': {
      const grid = new THREE.GridHelper(8, 16, col, col); (grid.material as THREE.Material).transparent = true; (grid.material as THREE.Material).opacity = 0.6; grid.position.y = -1.2; group.add(grid);
      const sun = new THREE.Mesh(new THREE.CircleGeometry(1, 48), mat(tint(0.08))); sun.position.set(0, 0.4, -3); group.add(sun);
      return { group, tick: (t, beat) => { grid.position.z = (t * 2) % 0.5; sun.scale.setScalar(1 + beat * 0.25); } };
    }
    case 'Football': {
      const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 1), new THREE.MeshBasicMaterial({ color: '#ffffff', wireframe: true })); group.add(ball);
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.7, 32), mat(col, 0.4)); shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.6; group.add(shadow);
      return { group, tick: (t) => { const k = Math.abs(Math.sin(t * 2.4)); ball.position.y = -0.8 + k * 2; ball.rotation.x = t * 3; ball.rotation.z = t; shadow.scale.setScalar(1.2 - k * 0.6); } };
    }
    case 'Cocktails': {
      const bubbles = Array.from({ length: 40 }, () => { const b = new THREE.Mesh(new THREE.SphereGeometry(rnd(0.05, 0.18), 12, 12), mat(col, 0.55)); b.position.set(rnd(-1.5, 1.5), rnd(-2, 2), rnd(-0.5, 0.5)); b.userData.s = rnd(0.6, 1.6); group.add(b); return b; });
      return { group, tick: (t) => bubbles.forEach((b, i) => { b.position.y += 0.012 * b.userData.s; b.position.x += Math.sin(t * 2 + i) * 0.004; if (b.position.y > 2.2) b.position.y = -2.2; }) };
    }
    case 'Films': {
      const strip = new THREE.Group(); group.add(strip);
      for (let i = 0; i < 8; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.65), mat(tint(i * 0.03), 0.85)); f.position.x = (i - 4) * 1.05; strip.add(f); const h = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.12), mat(new THREE.Color('#222'))); h.position.set((i - 4) * 1.05, 0.42, 0.01); strip.add(h); const h2 = h.clone(); h2.position.y = -0.42; strip.add(h2); }
      const beam = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4, 32, 1, true), mat(new THREE.Color('#fff8d0'), 0.08)); beam.position.y = 1; beam.rotation.z = Math.PI; group.add(beam);
      return { group, tick: (t) => { strip.position.x = ((t * 0.8) % 1.05) - 0.5; beam.rotation.y = t; } };
    }
    case 'Travel': {
      const globe = new THREE.Mesh(new THREE.SphereGeometry(1.4, 24, 16), new THREE.MeshBasicMaterial({ color: col, wireframe: true, transparent: true, opacity: 0.7 })); group.add(globe);
      const plane = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.35, 8), mat(new THREE.Color('#ffffff'))); group.add(plane);
      return { group, tick: (t) => { globe.rotation.y = t * 0.4; plane.position.set(Math.cos(t) * 1.9, Math.sin(t * 0.7) * 0.6, Math.sin(t) * 1.9); plane.rotation.z = -Math.PI / 2; plane.rotation.y = -t; } };
    }
    case 'Gaming': {
      const cubes = Array.from({ length: 16 }, (_, i) => { const c = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), mat(tint((i % 4) * 0.15))); c.position.set(Math.round(rnd(-3, 3)) * 0.42, rnd(-2, 2.5), 0); group.add(c); return c; });
      return { group, tick: (t) => cubes.forEach((c, i) => { c.position.y -= 0.02 + (i % 3) * 0.006; if (c.position.y < -1.8) c.position.y = 2.4; c.rotation.z = Math.round(t * 2 + i) * (Math.PI / 2); }) };
    }
    case 'Fashion': {
      const gems = Array.from({ length: 7 }, (_, i) => { const g = new THREE.Mesh(new THREE.OctahedronGeometry(rnd(0.25, 0.55)), new THREE.MeshBasicMaterial({ color: tint(i * 0.05), wireframe: i % 2 === 0 })); g.position.set(rnd(-2, 2), rnd(-1.5, 1.5), rnd(-1, 1)); group.add(g); return g; });
      return { group, tick: (t, beat) => gems.forEach((g, i) => { g.rotation.y = t * (1 + i * 0.2); g.rotation.x = t * 0.5; g.scale.setScalar(1 + beat * 0.3 * ((i % 2) * 2 - 1) * 0.5 + 0.1); }) };
    }
    case 'Cars': default: {
      const lines = Array.from({ length: 30 }, () => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, rnd(0.6, 1.6)), mat(Math.random() < 0.5 ? col : new THREE.Color('#ffffff'))); l.position.set(rnd(-2.5, 2.5), rnd(-1.8, 1.8), rnd(-8, 2)); group.add(l); return l; });
      return { group, tick: () => lines.forEach((l) => { l.position.z += 0.3; if (l.position.z > 3) l.position.z = -8; }) };
    }
  }
}

function buildScene(scene: THREE.Scene, b: Booking) {
  const col = new THREE.Color(b.color || '#b8f23a');
  const root = new THREE.Group(); scene.add(root);
  // Sky of points in the favourite colour, slowly turning.
  const n = 1200, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const r = rnd(8, 30), a = rnd(0, Math.PI * 2), y = rnd(-12, 12); pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = y; pos[i * 3 + 2] = Math.sin(a) * r - 10; }
  const skyGeo = new THREE.BufferGeometry(); skyGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const sky = new THREE.Points(skyGeo, new THREE.PointsMaterial({ color: col, size: 0.08, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
  root.add(sky);
  const interests = b.interests?.length ? b.interests.slice(0, 4) : ['Champagne', 'Pop'];
  const motifs = interests.map((x, i) => motif(x, col, interests.length === 2 ? i * 3 : i));
  motifs.forEach((m) => root.add(m.group));
  const what = celebrating(b);
  const title = textPlane([
    ...(what ? [{ text: what.toUpperCase(), size: 90, weight: 600, color: '#ffffff' }] : []),
    { text: b.client || b.title, size: 230, color: `#${col.getHexString()}` },
  ]);
  title.position.set(0, 0.4, 1); root.add(title);
  const msg = b.message ? textPlane([{ text: b.message, size: 140, color: '#ffffff' }]) : null;
  if (msg) { msg.position.set(0, -2.2, 1.2); msg.scale.setScalar(0.75); root.add(msg); }
  const dispose = () => { scene.remove(root); root.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const mt = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mt) ? mt : mt ? [mt] : []).forEach((x) => { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); }); }); };
  return {
    dispose,
    tick: (t: number, beat: number) => {
      sky.rotation.y = t * 0.03;
      motifs.forEach((m) => m.tick(t, beat));
      // The name comes in big, then settles and breathes on the beat.
      const k = Math.min(1, t / 2.5), e = 1 - Math.pow(1 - k, 3);
      title.scale.setScalar((0.4 + e * 0.6) * (1 + beat * 0.03)); (title.material as THREE.MeshBasicMaterial).opacity = e;
      if (msg) (msg.material as THREE.MeshBasicMaterial).opacity = Math.max(0, Math.min(1, (t - 3) / 1.5));
    },
  };
}

export default function BottleScreen() {
  const host = useRef<HTMLDivElement>(null);
  const [st, setSt] = useState<BottleState | null>(null);
  useEffect(() => {
    document.title = 'Kinelight — bottle screen';
    document.body.style.margin = '0'; document.body.style.background = '#000'; document.body.style.overflow = 'hidden';
    let live = true;
    const poll = async () => { try { const j = await bottleApi<BottleState>('/bottle/state'); if (live) setSt(j); } catch { /* bridge away: stay as we are */ } };
    void poll(); const t = setInterval(() => void poll(), 500);
    return () => { live = false; clearInterval(t); };
  }, []);
  const run = st?.run, booking = run && (run.phase === 'playing' || run.phase === 'ended') ? st?.bookings.find((b) => b.id === run.bookingId) : null;
  const playingId = run?.phase === 'playing' ? booking?.id ?? null : null;
  const ending = run?.phase === 'ended';

  // The three.js renderer, made once.
  const three = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; show: ReturnType<typeof buildScene> | null; t0: number; fade: number; fadeTo: number } | null>(null);
  useEffect(() => {
    const el = host.current; if (!el) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); renderer.setClearColor(0x000000, 1);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0x000000, 12, 40);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100); camera.position.set(0, 0, 14);
    three.current = { renderer, scene, camera, show: null, t0: 0, fade: 0, fadeTo: 0 };
    const size = () => { const w = window.innerWidth, h = window.innerHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    size(); window.addEventListener('resize', size);
    let raf = 0;
    const veil = document.getElementById('bottle-veil');
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const T = three.current; if (!T) return;
      T.fade += (T.fadeTo - T.fade) * 0.04;
      if (veil) veil.style.opacity = String(1 - T.fade);
      if (!T.show) { renderer.render(scene, camera); return; }
      const t = (now - T.t0) / 1000, beat = Math.pow(1 - ((t * 2) % 1), 3); // 120 bpm pulse
      camera.position.x = Math.sin(t * 0.15) * 1.2; camera.lookAt(0, 0, 0);
      T.show.tick(t, beat);
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', size); three.current?.show?.dispose(); renderer.dispose(); el.removeChild(renderer.domElement); three.current = null; };
  }, []);
  // A new show: build its scene and fade it in; the end: fade to black and clear it.
  useEffect(() => {
    const T = three.current; if (!T) return;
    if (playingId != null && booking) {
      T.show?.dispose(); T.show = buildScene(T.scene, booking); T.t0 = performance.now(); T.fade = 0; T.fadeTo = 1;
    } else {
      T.fadeTo = 0;
      const t = window.setTimeout(() => { if (three.current && three.current.fadeTo === 0) { three.current.show?.dispose(); three.current.show = null; } }, ending ? 2500 : 1500);
      return () => window.clearTimeout(t);
    }
  }, [playingId]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div style={{ position: 'fixed', inset: 0, background: '#000', cursor: 'none' }} onDoubleClick={() => { void document.documentElement.requestFullscreen?.().catch(() => {}); }} title="Double-click for full screen">
    <div ref={host} style={{ position: 'absolute', inset: 0 }} />
    <div id="bottle-veil" style={{ position: 'absolute', inset: 0, background: '#000', pointerEvents: 'none' }} />
  </div>;
}
