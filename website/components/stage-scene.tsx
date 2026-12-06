"use client";
import { useEffect, useRef } from "react";
import type * as T3 from "three";
import { STAGE_GOBOS as GOBOS } from "@/lib/gobos";

export type Look = "warm" | "cool" | "party" | "white";
export type Fx = "fan" | "ballyhoo" | "sweep" | "cross" | "follow";
/** What the stage is doing. Bump `fire` to fire the gerbs (all, or the ones in `fireAt`). */
export type StageState = { look: Look; fx: Fx; gobo: number; fire: number; fireAt?: number[]; dim?: number };

type Three = typeof import("three");
type Live = { current: StageState };

/**
 * A small live stage in three.js: moving heads on a truss throwing beams through haze, real gobos
 * projected on the floor, a cyc, dancers, and pyro gerbs downstage. Paused when off screen.
 */
export default function StageScene({ state, mode = "hero", className, onFail }: { state: StageState; mode?: "hero" | "pyro"; className?: string; onFail?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef(state);
  const fail = useRef(onFail);
  useEffect(() => { live.current = state; fail.current = onFail; });
  useEffect(() => {
    let stop = () => {};
    let dead = false;
    import("three")
      .then((THREE) => {
        if (dead || !host.current) return;
        try { stop = build(THREE, host.current, live, mode); } catch (e) { console.warn("3D stage unavailable", e); fail.current?.(); }
      })
      .catch(() => fail.current?.());
    return () => { dead = true; stop(); };
  }, [mode]);
  return <div ref={host} className={className} aria-hidden="true" />;
}

const BEAM_V = /* glsl */ `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const BEAM_F = /* glsl */ `uniform vec3 color; uniform float intensity; uniform float lobes; uniform float lobeAmt; uniform float spin;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){
  float along = 1.0 - vUv.y;
  float fade = pow(1.0 - along, 1.7) * smoothstep(0.0, 0.03, along);
  float soft = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
  float g = 1.0;
  if (lobes > 0.5) g = mix(1.0, 0.22 + 0.78 * pow(0.5 + 0.5 * cos((vUv.x + spin) * 6.2831853 * lobes), 3.0), lobeAmt);
  gl_FragColor = vec4(color, clamp(intensity * fade * soft * g * 0.44, 0.0, 1.0));
  #include <colorspace_fragment>
}`;
const FLAT_V = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SPOT_F = /* glsl */ `uniform sampler2D map; uniform vec3 color; uniform float intensity; uniform float rot; varying vec2 vUv;
void main(){
  vec2 p = vUv - 0.5; float c = cos(rot), s = sin(rot); p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  float m = texture2D(map, p + 0.5).r * smoothstep(0.5, 0.44, length(vUv - 0.5));
  gl_FragColor = vec4(color, clamp(m * intensity, 0.0, 1.0));
  #include <colorspace_fragment>
}`;
const CYC_F = /* glsl */ `uniform vec3 cA; uniform vec3 cB; uniform float flash; varying vec2 vUv;
void main(){
  float g = smoothstep(0.0, 0.95, 1.0 - vUv.y);
  vec3 c = mix(cB, cA, g * g) * (0.1 + 0.55 * g) + vec3(1.0, 0.55, 0.2) * flash * (0.25 + 0.6 * g);
  gl_FragColor = vec4(c * smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x), 1.0);
  #include <colorspace_fragment>
}`;

const PALETTE: Record<Look, number[]> = { warm: [0xffc56b, 0xfff0d8], cool: [0x58c4ff, 0x8f98ff, 0xe3f6ff], white: [0xf2f6ff], party: [] };
const CYC: Record<Look, [number, number]> = { warm: [0xff7a1f, 0x1c0900], cool: [0x1f63ff, 0x000a1c], white: [0x7c8296, 0x0a0a0f], party: [0xd21fff, 0x12001c] };

function build(THREE: Three, el: HTMLDivElement, live: Live, mode: "hero" | "pyro") {
  const small = el.clientWidth < 700;
  const renderer = new THREE.WebGLRenderer({ antialias: !small, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 1.75));
  renderer.setClearColor(0x050505, 1);
  const canvas = renderer.domElement;
  canvas.style.cssText = "display:block;width:100%;height:100%";
  el.appendChild(canvas);

  let dead = false;
  const trash: { dispose(): void }[] = [];
  const keep = <X extends { dispose(): void }>(x: X) => { trash.push(x); return x; };
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x050505, 18, 44);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120);
  const target = new THREE.Vector3(0, mode === "hero" ? 2.7 : 3.0, 0);

  const makeTex = (draw: (c: CanvasRenderingContext2D, s: number) => void, s = 256) => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = s;
    draw(cv.getContext("2d")!, s);
    return keep(new THREE.CanvasTexture(cv));
  };
  const radial = (stops: [number, string][]) => (c: CanvasRenderingContext2D, s: number) => {
    const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    stops.forEach(([o, col]) => g.addColorStop(o, col));
    c.fillStyle = g; c.fillRect(0, 0, s, s);
  };
  const openTex = makeTex(radial([[0, "#fff"], [0.5, "#e2e2e2"], [0.82, "#4a4a4a"], [1, "#000"]]));
  const sparkTex = makeTex(radial([[0, "#fff"], [0.22, "rgba(255,255,255,.85)"], [1, "rgba(255,255,255,0)"]]), 64);
  const goboTex: (T3.Texture | null)[] = GOBOS.map(() => null);
  GOBOS.forEach((g, i) => {
    const img = new Image();
    img.onload = () => {
      if (dead) return;
      // The gobo art is the metal (black) with gaps; on white, the gaps are the light.
      goboTex[i] = makeTex((c, s) => {
        c.fillStyle = "#fff"; c.fillRect(0, 0, s, s);
        c.drawImage(img, 0, 0, s, s);
        c.globalCompositeOperation = "multiply";
        radial([[0, "#fff"], [0.8, "#fff"], [0.97, "#000"]])(c, s);
      });
    };
    img.src = `/gobos/${g.file}`;
  });

  // Floor, grid, stage edge, cyc
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(70, 50)), keep(new THREE.MeshBasicMaterial({ color: 0x09090a })));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const grid = new THREE.GridHelper(36, 36, 0x26262b, 0x151518);
  grid.material.transparent = true; grid.material.opacity = 0.55; grid.position.y = 0.003;
  keep(grid.geometry); keep(grid.material); scene.add(grid);
  const edge = new THREE.Mesh(keep(new THREE.BoxGeometry(20, 0.03, 0.05)), keep(new THREE.MeshBasicMaterial({ color: 0x5a3d12 })));
  edge.position.set(0, 0.02, 5.2); scene.add(edge);
  const cycMat = keep(new THREE.ShaderMaterial({ uniforms: { cA: { value: new THREE.Color(0xff7a1f) }, cB: { value: new THREE.Color(0x1c0900) }, flash: { value: 0 } }, vertexShader: FLAT_V, fragmentShader: CYC_F }));
  const cyc = new THREE.Mesh(keep(new THREE.PlaneGeometry(30, 12)), cycMat);
  cyc.position.set(0, 6, -6.5); scene.add(cyc);

  // Truss
  const tp: number[] = [];
  const ty = 7.9, th = 0.45, tz = 0.4, td = 0.45, x0 = -10, x1 = 10;
  for (const [y, z] of [[ty, tz], [ty + th, tz], [ty, tz - td], [ty + th, tz - td]]) tp.push(x0, y, z, x1, y, z);
  for (let x = x0, k = 0; x < x1; x += 0.5, k++) {
    const ya = k % 2 ? ty : ty + th, yb = k % 2 ? ty + th : ty;
    tp.push(x, ya, tz, x + 0.5, yb, tz, x, ya, tz - td, x + 0.5, yb, tz - td, x, ty, tz, x, ty, tz - td);
  }
  const tg = keep(new THREE.BufferGeometry());
  tg.setAttribute("position", new THREE.Float32BufferAttribute(tp, 3));
  scene.add(new THREE.LineSegments(tg, keep(new THREE.LineBasicMaterial({ color: 0x36363c }))));

  // Moving heads
  const N = mode === "hero" ? (small ? 5 : 7) : 5;
  const LEN = 17, HALF = 0.12;
  const beamGeo = keep(new THREE.CylinderGeometry(0.1, LEN * Math.tan(HALF), LEN, 48, 1, true));
  beamGeo.translate(0, -LEN / 2 - 0.3, 0);
  const headGeo = keep(new THREE.CylinderGeometry(0.24, 0.3, 0.56, 20));
  const lensGeo = keep(new THREE.CircleGeometry(0.2, 24));
  const baseGeo = keep(new THREE.BoxGeometry(0.56, 0.16, 0.42));
  const spotGeo = keep(new THREE.PlaneGeometry(1, 1));
  const body = keep(new THREE.MeshBasicMaterial({ color: 0x17171b }));
  const spotMaterial = (color: number) => keep(new THREE.ShaderMaterial({
    uniforms: { map: { value: openTex }, color: { value: new THREE.Color(color) }, intensity: { value: 0 }, rot: { value: 0 } },
    vertexShader: FLAT_V, fragmentShader: SPOT_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  type Fixture = { head: T3.Group; beam: T3.ShaderMaterial; lens: T3.MeshBasicMaterial; spot: T3.Mesh; spotMat: T3.ShaderMaterial; origin: T3.Vector3; dir: T3.Vector3; color: T3.Color; level: number };
  const fixtures: Fixture[] = [];
  for (let i = 0; i < N; i++) {
    const x = -7.4 + (14.8 * i) / (N - 1);
    const origin = new THREE.Vector3(x, 7.55, 0.18);
    const base = new THREE.Mesh(baseGeo, body); base.position.set(x, 7.83, 0.18); scene.add(base);
    const head = new THREE.Group(); head.position.copy(origin); scene.add(head);
    head.add(new THREE.Mesh(headGeo, body));
    const lens = keep(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const lm = new THREE.Mesh(lensGeo, lens); lm.rotation.x = Math.PI / 2; lm.position.y = -0.29; head.add(lm);
    const beam = keep(new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color() }, intensity: { value: 0 }, lobes: { value: 0 }, lobeAmt: { value: 0 }, spin: { value: 0 } },
      vertexShader: BEAM_V, fragmentShader: BEAM_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    head.add(new THREE.Mesh(beamGeo, beam));
    const spotMat = spotMaterial(0xffffff);
    const spot = new THREE.Mesh(spotGeo, spotMat); spot.rotation.order = "YXZ"; scene.add(spot);
    fixtures.push({ head, beam, lens, spot, spotMat, origin, dir: new THREE.Vector3(0, -1, 0.3).normalize(), color: new THREE.Color(0xffc56b), level: 0 });
  }

  // Dancers
  const dancerGeo = keep(new THREE.CapsuleGeometry(0.21, 1.05, 4, 10));
  const dancerMat = keep(new THREE.MeshBasicMaterial({ color: 0x050505 }));
  const dancers = [0, 1, 2].map(() => { const m = new THREE.Mesh(dancerGeo, dancerMat); m.position.y = 0.74; scene.add(m); return m; });

  // Haze
  const HZ = small ? 220 : 420;
  const hp = new Float32Array(HZ * 3);
  for (let i = 0; i < HZ; i++) { hp[i * 3] = (Math.random() - 0.5) * 22; hp[i * 3 + 1] = Math.random() * 8; hp[i * 3 + 2] = -5 + Math.random() * 11; }
  const hg = keep(new THREE.BufferGeometry());
  hg.setAttribute("position", new THREE.BufferAttribute(hp, 3));
  const haze = new THREE.Points(hg, keep(new THREE.PointsMaterial({ color: 0x9a9aa6, size: 0.045, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })));
  scene.add(haze);

  // Pyro: gerbs downstage
  const PN = small ? 1400 : 2600;
  const pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3), pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN);
  for (let p = 0; p < PN; p++) pPos[p * 3 + 1] = -50;
  const pg = keep(new THREE.BufferGeometry());
  const posAttr = new THREE.BufferAttribute(pPos, 3), colAttr = new THREE.BufferAttribute(pCol, 3);
  pg.setAttribute("position", posAttr); pg.setAttribute("color", colAttr);
  const sparks = new THREE.Points(pg, keep(new THREE.PointsMaterial({ size: small ? 0.13 : 0.1, map: sparkTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
  sparks.frustumCulled = false; scene.add(sparks);
  const ez = mode === "hero" ? 4.3 : 3.6;
  const emitters = (mode === "hero" ? [-6.4, -2.3, 2.3, 6.4] : [-5.6, -1.9, 1.9, 5.6]).map((x) => ({ x, until: 0, acc: 0 }));
  const gerbGeo = keep(new THREE.BoxGeometry(0.34, 0.18, 0.34));
  const glows = emitters.map((e) => {
    const unit = new THREE.Mesh(gerbGeo, body); unit.position.set(e.x, 0.09, ez); scene.add(unit);
    const m = new THREE.Mesh(spotGeo, spotMaterial(0xff9a3c));
    m.rotation.x = -Math.PI / 2; m.position.set(e.x, 0.012, ez); m.scale.set(2.6, 2.6, 1); scene.add(m);
    return m.material;
  });
  let nextP = 0, flash = 0, sparksLive = false;

  // Camera, input, sizing, visibility
  const camBase = new THREE.Vector3();
  const resize = () => {
    const w = el.clientWidth || 1, h = el.clientHeight || 1, narrow = w / h < 1.1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.fov = narrow ? 58 : 44;
    if (mode === "hero") camBase.set(0, narrow ? 4.6 : 3.9, narrow ? 17 : 14.5);
    else camBase.set(0, narrow ? 4.4 : 3.9, narrow ? 19 : 16.5);
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize); ro.observe(el); resize();
  const pointer = { x: 0, y: 0 };
  const onMove = (e: PointerEvent) => { pointer.x = (e.clientX / window.innerWidth - 0.5) * 2; pointer.y = (e.clientY / window.innerHeight - 0.5) * 2; };
  window.addEventListener("pointermove", onMove, { passive: true });
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let lastFire = live.current.fire, t = 0, last = performance.now(), raf = 0, visible = true;
  const tmp = new THREE.Vector3(), aim = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), q = new THREE.Quaternion();
  const col = new THREE.Color(), cycA = new THREE.Color(0xff7a1f), cycB = new THREE.Color(0x1c0900), tA = new THREE.Color(), tB = new THREE.Color();

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const S = live.current;
    t += dt * (reduce ? 0.35 : 1);
    const k = 1 - Math.exp(-dt * 3.2);

    dancers.forEach((d, j) => { d.position.x = Math.sin(t * 0.42 + j * 2.1) * 3.4; d.position.z = 0.6 + Math.cos(t * 0.31 + j * 1.3) * 1.7; });

    const n = fixtures.length;
    fixtures.forEach((f, i) => {
      const c = i / (n - 1) - 0.5;
      switch (S.fx) {
        case "fan": aim.set(c * (11 + 4 * Math.sin(t * 0.55)), 0, 3.2 + 1.2 * Math.sin(t * 0.5 + i)); break;
        case "ballyhoo": aim.set(f.origin.x * 0.35 + Math.sin(t * 0.85 + i * 0.95) * 5, 0, 2.6 + Math.cos(t * 0.65 + i * 0.95) * 5.2); break;
        case "sweep": aim.set(Math.sin(t * 0.75) * 7 + c * 3, 0, 1.8 + Math.sin(t * 0.4 + i * 0.25) * 2.6); break;
        case "cross": aim.set(-f.origin.x * 0.85, 0, 2.2 + Math.sin(t * 0.5 + i) * 0.4); break;
        case "follow": { const d = dancers[i % dancers.length].position; aim.set(d.x, 0, d.z); break; }
      }
      tmp.subVectors(aim, f.origin).normalize();
      f.dir.lerp(tmp, S.fx === "follow" ? Math.min(1, k * 2.2) : k).normalize();
      f.head.quaternion.copy(q.setFromUnitVectors(DOWN, f.dir));

      let lv = 0.95;
      if (S.fx === "sweep") lv = 0.12 + 0.88 * Math.pow(0.5 + 0.5 * Math.cos(t * 2.4 - i * 0.85), 3);
      if (S.look === "party") lv *= 0.5 + 0.5 * Math.pow(0.5 + 0.5 * Math.cos(t * Math.PI * 2 * 2.13), 2);
      lv *= S.dim ?? 1;
      f.level += (lv - f.level) * Math.min(1, dt * 10);
      if (S.look === "party") col.setHSL((i / n + t * 0.06) % 1, 0.95, 0.58);
      else { const p = PALETTE[S.look]; col.setHex(p[i % p.length]); }
      f.color.lerp(col, Math.min(1, k * 1.5));

      const g = S.fx === "follow" ? -1 : S.gobo;
      const gobo = g >= 0 ? GOBOS[g % GOBOS.length] : null;
      const u = f.beam.uniforms;
      (u.color.value as T3.Color).copy(f.color);
      u.intensity.value = f.level; u.lobes.value = gobo ? gobo.lobes : 0; u.lobeAmt.value = gobo ? 0.7 : 0; u.spin.value = gobo ? t * gobo.spin * 0.25 : 0;
      f.lens.color.copy(f.color).multiplyScalar(0.35 + f.level * 0.8);

      const dy = f.dir.y;
      f.spot.visible = dy < -0.08;
      if (!f.spot.visible) return;
      const dist = -f.origin.y / dy, r = (S.fx === "follow" ? 0.7 : 1) * dist * Math.tan(HALF) * 1.05;
      const hl = Math.hypot(f.dir.x, f.dir.z) || 1;
      f.spot.position.set(f.origin.x + f.dir.x * dist, 0.01 + i * 0.0005, f.origin.z + f.dir.z * dist);
      f.spot.rotation.set(-Math.PI / 2, Math.atan2(-f.dir.x / hl, -f.dir.z / hl), 0);
      f.spot.scale.set(r * 2, (r * 2) / Math.max(0.25, -dy), 1);
      const su = f.spotMat.uniforms;
      su.map.value = (gobo && goboTex[g % GOBOS.length]) || openTex;
      (su.color.value as T3.Color).copy(f.color);
      su.intensity.value = f.level * Math.min(1.6, 9.5 / (dist + 2)) * (S.fx === "follow" ? 1.4 : 1);
      su.rot.value = gobo ? t * gobo.spin : 0;
    });

    if (S.look === "party") tA.setHSL((t * 0.05) % 1, 0.9, 0.5); else tA.setHex(CYC[S.look][0]);
    tB.setHex(CYC[S.look][1]);
    cycA.lerp(tA, k); cycB.lerp(tB, k);
    (cycMat.uniforms.cA.value as T3.Color).copy(cycA); (cycMat.uniforms.cB.value as T3.Color).copy(cycB);

    if (S.fire !== lastFire) {
      lastFire = S.fire;
      (S.fireAt?.length ? S.fireAt : emitters.map((_, i) => i)).forEach((w) => { if (emitters[w]) emitters[w].until = t + 1.25; });
    }
    let firing = 0;
    emitters.forEach((e, ei) => {
      const on = e.until > t;
      const gu = glows[ei].uniforms;
      gu.intensity.value += ((on ? 1.6 : 0) - gu.intensity.value) * Math.min(1, dt * 12);
      if (!on) return;
      firing++;
      e.acc += dt * (small ? 260 : 420);
      while (e.acc >= 1) {
        e.acc -= 1;
        const o = nextP * 3; pLife[nextP] = 1; nextP = (nextP + 1) % PN;
        pPos[o] = e.x + (Math.random() - 0.5) * 0.18; pPos[o + 1] = 0.25; pPos[o + 2] = ez + (Math.random() - 0.5) * 0.18;
        pVel[o] = (Math.random() - 0.5) * 1.3; pVel[o + 1] = 6.8 + Math.random() * 3.2; pVel[o + 2] = (Math.random() - 0.5) * 1.3;
      }
    });
    flash = firing ? Math.min(1, flash + dt * 3) : Math.max(0, flash - dt * 1.5);
    cycMat.uniforms.flash.value = flash * 0.55;
    let any = false;
    for (let p = 0; p < PN; p++) {
      if (pLife[p] <= 0) continue;
      any = true;
      const o = p * 3;
      pLife[p] -= dt / 1.7;
      if (pLife[p] <= 0) { pPos[o + 1] = -50; pCol[o] = pCol[o + 1] = pCol[o + 2] = 0; continue; }
      pVel[o + 1] -= 8.5 * dt; pVel[o] *= 0.995; pVel[o + 2] *= 0.995;
      pPos[o] += pVel[o] * dt; pPos[o + 1] += pVel[o + 1] * dt; pPos[o + 2] += pVel[o + 2] * dt;
      if (pPos[o + 1] < 0.02) { pPos[o + 1] = 0.02; pVel[o + 1] *= -0.25; pVel[o] *= 0.6; pVel[o + 2] *= 0.6; }
      const l = pLife[p], fade = Math.min(1, l * 2.2);
      pCol[o] = Math.min(1, 0.4 + l) * fade; pCol[o + 1] = (0.25 + 0.7 * l * l) * fade; pCol[o + 2] = (0.08 + 0.6 * l * l * l) * fade;
    }
    if (any || sparksLive) { posAttr.needsUpdate = true; colAttr.needsUpdate = true; }
    sparksLive = any;

    haze.rotation.y = Math.sin(t * 0.05) * 0.2;
    const sway = reduce ? 0 : 1;
    camera.position.set(camBase.x + (Math.sin(t * 0.08) * 0.9 + pointer.x * 0.7) * sway, camBase.y - pointer.y * 0.25 * sway, camBase.z);
    camera.lookAt(target);
    renderer.render(scene, camera);
  };

  const start = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const pause = () => { cancelAnimationFrame(raf); raf = 0; };
  const sync = () => (visible && !document.hidden ? start() : pause());
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); });
  io.observe(el);
  document.addEventListener("visibilitychange", sync);
  start();

  return () => {
    dead = true;
    pause(); ro.disconnect(); io.disconnect();
    document.removeEventListener("visibilitychange", sync);
    window.removeEventListener("pointermove", onMove);
    trash.forEach((x) => x.dispose());
    renderer.dispose(); renderer.forceContextLoss();
    canvas.remove();
  };
}
