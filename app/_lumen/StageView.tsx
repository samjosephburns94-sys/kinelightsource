'use client';
import { drawFx, fxNow } from './videoFx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { visualState, type Engine } from './engine';
import { caps } from './roles';
import { MotorSim } from './motion';
import { SpinSim } from './spin';
import { beamLook } from './beamLook';
import { goboTexture } from './gobo3d';
import { goboPicInfo } from './gobos';
import { framedOutline } from './framing';
import { mediaUrl } from './media';
import { player } from './player';
import { followClock } from './videoSync';
import { wallFade } from './wallFade';
import { tracker } from './tracking';
import { buildOutdoor, makeSky, WallVisuals } from './outdoor3d';
import { SfxVisual, sfxLevel } from './sfx3d';
import { beamsOnly, camMove, type CamView } from './beamsOnly';
import { apronOutline, wallPlacement, directionFor, floorHit, rotateAbout, staticDirection, trussAt as trussUnder, trussLocal, trussPoint } from './geometry';
import type { Curtain, Fixture, ShowState, Vec3 } from './types';

export type StageViewProps = {
  show: ShowState;
  engine: Engine;
  selection: number[];
  view: 'plan' | '3d';
  editable: boolean;
  pointMode?: boolean;
  /** Right mouse button (hold and drag) points the selected lights at the floor, instead of moving the camera. */
  rightPoint?: boolean;
  /** Pointing with the right button began (true) or ended (false). */
  onPointDrag?: (on: boolean) => void;
  /** Right-click on a light (where the right button isn't for pointing): its menu. */
  onFixtureMenu?: (id: number, e: MouseEvent) => void;
  /** Right-click on a truss, a curtain, or empty floor (where the right button isn't for pointing). */
  onTrussMenu?: (id: string, e: MouseEvent) => void;
  onCurtainMenu?: (id: string, e: MouseEvent) => void;
  onFloorMenu?: (at: Vec3, e: MouseEvent) => void;
  selectedTruss?: string | null;
  groupColor?: Record<number, string>;
  onSelect: (ids: number[], mode: 'replace' | 'add' | 'toggle') => void;
  onSelectTruss?: (id: string | null) => void;
  /** `dragging` is true while the right button is still held (the final point comes again on release). */
  onPoint?: (p: Vec3, dragging?: boolean) => void;
  onMoveFixtures?: (moves: { id: number; position: Vec3; trussId: string | null }[]) => void;
  onMoveTruss?: (id: string, x: number, z: number) => void;
  onDropFixtures?: (ids: number[], point: Vec3) => void;
  onRotateTruss?: (id: string, angle: number) => void;
  /** Click a tracked person on the stage. */
  onPickPerson?: (id: number) => void;
  /** Drawing curtains: click points on the plan, double-click or Enter to finish. */
  curtainMode?: boolean;
  onDrawCurtain?: (points: { x: number; z: number }[]) => void;
  selectedCurtain?: string | null;
  onSelectCurtain?: (id: string | null) => void;
  /** Small, look-only view (the live preview in the corner). */
  mini?: boolean;
  /** Always this camera angle (the pictures saved with looks), whatever size it is. */
  fixedView?: CamView;
  /** Metre lines on the floor: across the stage (horizontal, from the middle of its depth) and up and down it (vertical, from the centre line). */
  gridH?: boolean;
  gridV?: boolean;
  children?: React.ReactNode;
};

type FxObj = {
  sig: string; root: THREE.Group; head: THREE.Object3D; /** A moving head's base and yoke, turned the way the fixture is rigged. */ mount?: THREE.Group; lens: THREE.Mesh; body: THREE.Mesh[];
  symbol: THREE.Mesh; outline: THREE.LineSegments; ring: THREE.Mesh; groupDot: THREE.Mesh;
  cone: THREE.Mesh; spot: THREE.Mesh; line: THREE.Line; pick: THREE.Mesh; label: CSS2DObject;
  /** Extra beams in the haze, one per prism facet after the first (made when first needed). */
  facets: THREE.Mesh[];
  /** The beam's own shape in the haze while framing blades are in (made when first needed), and what it was made from. */
  framed?: THREE.BufferGeometry; framedKey?: string;
};

const UP = new THREE.Vector3(0, -1, 0);
const LIME = new THREE.Color('#a3e635');
/** Pointing lines: red for a light set up in the dark for a cue coming up (move in black), white for the rest. */
const MIB_RED = new THREE.Color('#ef4444'), LINE_WHITE = new THREE.Color('#ffffff');
const OFF = new THREE.Color('#252a26');
const SFX_ON = new THREE.Color('#f97316');

const coneVertex = `varying float vT; varying vec3 vN; varying vec3 vV;
void main(){ vT = -position.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const coneFragment = `uniform vec3 uColor; uniform float uAlpha; varying float vT; varying vec3 vN; varying vec3 vV;
void main(){ float rim = abs(dot(normalize(vN), normalize(vV))); float a = uAlpha * pow(1.0 - vT, 0.85) * smoothstep(0.0, 0.75, rim); gl_FragColor = vec4(uColor, a); }`;
// The spot on the floor: the beam's disc (iris, soft edge from frost / focus) with the gobo cut into it, turned by gobo
// rotation, and copied once per prism facet: round a ring (circular prism) or along a line (linear), turned by the prism.
const spotFragment = `uniform vec3 uColor; uniform float uAlpha; uniform sampler2D uGobo; uniform float uHasGobo; uniform float uRot;
uniform float uSoft; uniform float uIris; uniform float uN; uniform float uLinear; uniform float uSpread; uniform float uPRot; uniform float uScale;
uniform vec3 uBlade[4]; uniform float uBlades; uniform vec2 uHead; uniform float uGate;
varying vec2 vUv;
// One image of the beam at p (1 = its edge): its colour through a coloured glass gobo (rgb) and how much light (a).
vec4 disc(vec2 p){
  float d = length(p) / uIris;
  float a = smoothstep(1.0, 1.0 - (0.12 + uSoft * 0.75), d);
  vec3 tint = vec3(1.0);
  if (uHasGobo > 0.5 && d < 1.0) {
    float c = cos(uRot), s = sin(uRot);
    vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y) / uIris;
    vec3 g = texture2D(uGobo, q * 0.5 + 0.5, uSoft * 5.0).rgb;
    float m = max(g.r, max(g.g, g.b)), wash = uSoft * uSoft * 0.7;
    a *= mix(m, 1.0, wash);
    if (m > 0.001) tint = mix(g / m, vec3(1.0), wash);
  }
  // Framing blades: straight cuts, in the Framing card's picture (x right, y down), softer out of focus.
  vec2 card = vec2(-p.x, p.y) * uGate; float e = 0.015 + uSoft * 0.3;
  for (int k = 0; k < 4; k++) { if (float(k) >= uBlades) break; a *= smoothstep(-e, e, uBlade[k].z - dot(uBlade[k].xy, card)); }
  return vec4(tint, a);
}
void main(){
  vec2 p0 = (vUv - 0.5) * 2.0 * uScale;
  // Turned to the head's own way up, so gobo, prism and blades stay fixed to the head as it moves.
  vec2 p = vec2(uHead.y * p0.x + uHead.x * p0.y, -uHead.x * p0.x + uHead.y * p0.y);
  vec4 acc = vec4(0.0);
  if (uN < 1.5) { vec4 one = disc(p); acc = vec4(one.rgb * one.a, one.a); }
  else {
    float c = cos(uPRot), s = sin(uPRot);
    for (int k = 0; k < 8; k++) {
      if (float(k) >= uN) break;
      vec2 off;
      if (uLinear > 0.5) { float t = float(k) - (uN - 1.0) * 0.5; off = vec2(t * uSpread, 0.0); off = vec2(c * off.x - s * off.y, s * off.x + c * off.y); }
      else { float ang = uPRot + 6.2831853 * float(k) / uN; off = vec2(cos(ang), sin(ang)) * uSpread; }
      vec4 one = disc(p - off); acc += vec4(one.rgb * one.a, one.a) * 0.85;
    }
  }
  vec3 tint = acc.a > 0.0001 ? acc.rgb / acc.a : vec3(1.0);
  gl_FragColor = vec4(uColor * tint, uAlpha * min(acc.a, 1.5));
}`;
/** The beam in the haze with blades in: a cone from the lamp to the cut shape (x right, y down in the Framing card's picture, at y = -1). */
function setFramedCone(g: THREE.BufferGeometry, poly: [number, number][]) {
  const n = poly.length, pos = new Float32Array(n * 9), nor = new Float32Array(n * 9);
  const P = poly.map(([x, y]) => new THREE.Vector3(x, -1, y));
  const face = P.map((q, i) => new THREE.Vector3().crossVectors(q, P[(i + 1) % n]).normalize());
  // Round parts shade smoothly; a corner where a blade cuts stays a corner.
  const at = (i: number, f: THREE.Vector3) => { const a = face[(i - 1 + n) % n], b = face[i % n]; return a.dot(b) > 0.94 ? a.clone().add(b).normalize() : f; };
  for (let i = 0; i < n; i++) {
    const f = face[i], q = P[i], r = P[(i + 1) % n], n1 = at(i, f), n2 = at(i + 1, f), k = i * 9;
    pos.set([0, 0, 0, q.x, q.y, q.z, r.x, r.y, r.z], k);
    nor.set([f.x, f.y, f.z, n1.x, n1.y, n1.z, n2.x, n2.y, n2.z], k);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
}
const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); WHITE.needsUpdate = true;
const RING = 1.0, LINE = 1.6;
const spotVertex = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

function makeShared() {
  // Unit cone with its apex at the origin and its open base at y = -1 (beam points down -Y).
  const cone = new THREE.ConeGeometry(1, 1, 40, 1, true); cone.translate(0, -0.5, 0);
  const spot = new THREE.CircleGeometry(1, 40); spot.rotateX(-Math.PI / 2);
  const flat = (g: THREE.BufferGeometry) => { g.rotateX(-Math.PI / 2); return g; };
  const symbols: Record<string, THREE.BufferGeometry> = {
    mover: flat(new THREE.CircleGeometry(0.22, 32)),
    wash: flat(new THREE.CircleGeometry(0.24, 6)),
    par: flat(new THREE.PlaneGeometry(0.38, 0.38)),
    bar: flat(new THREE.PlaneGeometry(0.9, 0.18)),
    strobe: flat(new THREE.PlaneGeometry(0.5, 0.26)),
    dimmer: flat(new THREE.CircleGeometry(0.25, 3)),
    other: flat(new THREE.CircleGeometry(0.22, 5)),
  };
  const outlines: Record<string, THREE.BufferGeometry> = {};
  for (const [k, g] of Object.entries(symbols)) {
    const pos = g.getAttribute('position');
    const edges = new THREE.EdgesGeometry(g);
    outlines[k] = edges.getAttribute('position').count ? edges : new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(pos.getX(0), 0, pos.getZ(0))]);
  }
  return {
    cone, spot, symbols, outlines,
    ring: flat(new THREE.RingGeometry(0.34, 0.42, 40)),
    dot: flat(new THREE.CircleGeometry(0.07, 16)),
    pick: new THREE.SphereGeometry(0.42, 12, 8),
    head: new THREE.CylinderGeometry(0.13, 0.11, 0.3, 20).translate(0, -0.15, 0),
    lens: new THREE.CircleGeometry(0.1, 20).rotateX(Math.PI / 2).translate(0, -0.305, 0),
    base: new THREE.BoxGeometry(0.42, 0.12, 0.3),
    yoke: new THREE.BoxGeometry(0.36, 0.26, 0.04),
    barBody: new THREE.BoxGeometry(0.9, 0.1, 0.12).translate(0, -0.05, 0),
    bodyMat: new THREE.MeshStandardMaterial({ color: '#2b302c', roughness: 0.6, metalness: 0.4 }),
    bodySel: new THREE.MeshStandardMaterial({ color: '#3f4a2c', emissive: '#4d7c0f', emissiveIntensity: 0.6, roughness: 0.5, metalness: 0.3 }),
    ringMat: new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.95, depthTest: false }),
    outlineMat: new THREE.LineBasicMaterial({ color: '#6b7468', depthTest: false, transparent: true }),
    pickMat: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, opacity: 0 }),
  };
}

function fixtureSig(f: Fixture, groupColor?: string) {
  return [f.kind, f.fid, f.name, f.hang, groupColor || ''].join('|');
}

export default function StageView(props: StageViewProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  useLayoutEffect(() => { propsRef.current = props; });
  const api = useRef<{ fit: () => void; sync: () => void; setView: (v: 'plan' | '3d') => void; go: (v: CamView) => void } | null>(null);
  const [band, setBand] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [hint, setHint] = useState('');

  useEffect(() => {
    const container = wrap.current!;
    const shared = makeShared();
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
    const mini = !!propsRef.current.mini;
    renderer.setPixelRatio(mini ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor('#0a0c0b');
    container.appendChild(renderer.domElement);
    const labels = new CSS2DRenderer();
    labels.domElement.className = 'stage-labels';
    container.appendChild(labels.domElement);

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight('#c8d0c4', '#101210', 1.4); scene.add(hemi);
    const sun = new THREE.DirectionalLight('#ffffff', 1.2); sun.position.set(4, 10, 6); scene.add(sun);
    // Room light: unlit materials that should darken with the "Room light" fader, with their full colour.
    let dimmables: { mat: THREE.MeshBasicMaterial | THREE.LineBasicMaterial | THREE.MeshStandardMaterial; base: THREE.Color }[] = [];
    let lastAmbient = -1;
    const dimmable = <M extends THREE.MeshBasicMaterial | THREE.LineBasicMaterial | THREE.MeshStandardMaterial>(m: M) => { dimmables.push({ mat: m, base: m.color.clone() }); lastAmbient = -1; return m; };
    // Open-air stages: a night sky, fog and the venue around the stage (field, roof, PA, crowd) — 3D only.
    const sky = makeSky(); sky.visible = false; scene.add(sky);
    const nightFog = new THREE.Fog('#11172b', 70, 260);
    const outdoorGroup = new THREE.Group(); outdoorGroup.visible = false; scene.add(outdoorGroup);
    let outdoor = false, indoorFloor: THREE.Object3D | null = null;

    const persp = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
    const ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
    ortho.up.set(0, 0, -1);
    const orbit = new OrbitControls(persp, renderer.domElement);
    orbit.enableDamping = true; orbit.dampingFactor = 0.12; orbit.maxPolarAngle = Math.PI * 0.495;
    orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    const plan = new OrbitControls(ortho, renderer.domElement);
    plan.enableRotate = false; plan.screenSpacePanning = true; plan.zoomToCursor = true;
    plan.mouseButtons = { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    plan.touches = { ONE: null as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_PAN };
    plan.minZoom = 0.3; plan.maxZoom = 8;
    // Keep the plan fitted to the stage until the operator pans or zooms it themselves.
    let autoFit = true;
    plan.addEventListener('start', () => { autoFit = false; });

    let view: 'plan' | '3d' = propsRef.current.view;
    const camera = () => (view === 'plan' ? ortho : persp);

    const stageGroup = new THREE.Group(); scene.add(stageGroup);
    // Metre lines on the floor (Stage page: Horizontal / Vertical). The centre lines are brighter.
    const gridGroup = new THREE.Group(); scene.add(gridGroup);
    let gridSig = '';
    function buildGrid(show: ShowState, h: boolean, v: boolean) {
      const { width: W, depth: D } = show.stage, AD = Math.max(0, show.stage.apronDepth || 0), AW = show.stage.apronWidth || W;
      const sig = `${W}|${D}|${AD}|${AW}|${h ? 1 : 0}|${v ? 1 : 0}`;
      if (sig === gridSig) return;
      gridSig = sig;
      gridGroup.children.slice().forEach((c) => { gridGroup.remove(c); const l = c as THREE.LineSegments; l.geometry.dispose(); (l.material as THREE.Material).dispose(); });
      if (!h && !v) return;
      const half = Math.max(W, AW) / 2, zBack = -D, zFront = AD, zMid = -D / 2, y = 0.012;
      const minor: number[] = [], centre: number[] = [];
      if (h) for (let k = Math.ceil(zBack - zMid); zMid + k <= zFront + 1e-6; k++) { const z = zMid + k, w = z > 0 ? AW / 2 : W / 2; (k === 0 ? centre : minor).push(-w, y, z, w, y, z); }
      if (v) for (let k = Math.ceil(-half); k <= half + 1e-6; k++) { const x = k; const front = Math.abs(x) <= AW / 2 ? zFront : 0; if (Math.abs(x) > W / 2 && front === 0) continue; (k === 0 ? centre : minor).push(x, y, Math.abs(x) <= W / 2 ? zBack : 0, x, y, front); }
      const add = (pts: number[], color: string, opacity: number) => {
        if (!pts.length) return;
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
        l.renderOrder = 1; gridGroup.add(l);
      };
      add(minor, '#ffffff', 0.22); add(centre, '#a3e635', 0.7);
    }
    const trussGroup = new THREE.Group(); scene.add(trussGroup);
    const curtainGroup = new THREE.Group(); scene.add(curtainGroup);
    // Video wall: plays the loaded piece's video, kept in time with the show player.
    const wallGroup = new THREE.Group(); scene.add(wallGroup);
    const wallVideo = document.createElement('video');
    wallVideo.muted = true; wallVideo.playsInline = true; wallVideo.crossOrigin = 'anonymous'; wallVideo.preload = 'auto';
    const wallTex = new THREE.VideoTexture(wallVideo); wallTex.colorSpace = THREE.SRGBColorSpace;
    const wallIdle = new THREE.MeshBasicMaterial({ color: '#10161a' });
    const wallLive = new THREE.MeshBasicMaterial({ map: wallTex, toneMapped: false });
    // With effects on the video (videoFx) the wall shows a canvas the frame is drawn onto, effects and all.
    const fxCanvas = document.createElement('canvas'); fxCanvas.width = 640; fxCanvas.height = 360;
    const fxCtx = fxCanvas.getContext('2d');
    const fxTex = new THREE.CanvasTexture(fxCanvas); fxTex.colorSpace = THREE.SRGBColorSpace;
    let fxDrawn = 0;
    // "Visuals": built-in moving content when no video is playing.
    const visuals = new WallVisuals();
    const wallVis = new THREE.MeshBasicMaterial({ map: visuals.texture, toneMapped: false });
    let visualsOn = false;
    // Tracked people from the camera: a ring and number in plan, a simple figure in 3D.
    const peopleGroup = new THREE.Group(); scene.add(peopleGroup);
    const personObjs = new Map<number, { g: THREE.Group; label: CSS2DObject }>();
    const personMat = new THREE.MeshStandardMaterial({ color: '#d4d4d8', roughness: 0.8 });
    const personRingMat = new THREE.MeshBasicMaterial({ color: '#fef08a', depthTest: false, transparent: true });
    function syncPeople() {
      const seen = new Set<number>();
      if (tracker.running) for (const p of tracker.people) {
        const st = p.stage.feet; if (!st) continue;
        seen.add(p.id);
        let o = personObjs.get(p.id);
        if (!o) {
          const g = new THREE.Group();
          const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.36, 28).rotateX(-Math.PI / 2), personRingMat.clone()); (ring.material as THREE.MeshBasicMaterial).color.setStyle(p.color); ring.position.y = 0.04; ring.renderOrder = 9; ring.name = 'ring';
          // A small, simple character in the person's colour (where they stand — not their moving body).
          const mat = personMat.clone(); mat.color.setStyle(p.color);
          const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.2, 1.1, 12), mat); body.position.y = 0.55; body.name = 'fig';
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), mat); head.position.y = 1.32; head.name = 'fig';
          const el = document.createElement('div'); el.className = 'person-tag'; el.textContent = `#${p.id}`; el.style.setProperty('--pc', p.color);
          const label = new CSS2DObject(el); label.position.set(0, 0, 0.55);
          g.add(ring, body, head, label); peopleGroup.add(g);
          o = { g, label }; personObjs.set(p.id, o);
        }
        o.g.position.set(st.x, 0, st.z);
        // Fades out as they leave the stage.
        o.g.visible = p.fade > 0.03; o.label.element.style.opacity = String(p.fade);
        o.g.traverse((c) => { const m = (c as THREE.Mesh).material as THREE.Material | undefined; if (m && c.name === 'fig') { m.transparent = p.fade < 0.99; m.opacity = p.fade; } });
        if (o.label.element.style.getPropertyValue('--pc') !== p.color) { o.label.element.style.setProperty('--pc', p.color); o.g.traverse((c) => { if (c.name === 'ring' || c.name === 'fig') ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setStyle(p.color); }); }
        o.g.children.forEach((c) => { if (c.name === 'fig') c.visible = view === '3d'; });
        o.label.element.classList.toggle('in-3d', view === '3d');
      }
      for (const [id, o] of personObjs) if (!seen.has(id)) { peopleGroup.remove(o.g); o.label.element.remove(); personObjs.delete(id); }
    }
    let wallScreen: THREE.Mesh | null = null, wallSig = '', wallSrcKey = '', wallSrcLoading = '';
    const handleMat = new THREE.MeshBasicMaterial({ color: LIME, depthTest: false, transparent: true });
    const rotHandle = new THREE.Mesh(new THREE.CircleGeometry(0.22, 24).rotateX(-Math.PI / 2), handleMat);
    rotHandle.renderOrder = 12; rotHandle.visible = false; scene.add(rotHandle);
    const rotRing = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.32, 24).rotateX(-Math.PI / 2), handleMat);
    rotRing.renderOrder = 12; rotHandle.add(rotRing);
    const drawLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: '#f472b6', dashSize: 0.25, gapSize: 0.15, depthTest: false }));
    drawLine.renderOrder = 12; drawLine.frustumCulled = false; scene.add(drawLine);
    let drawPts: { x: number; z: number }[] = [];
    let drawCursor: { x: number; z: number } | null = null;
    const fixtureGroup = new THREE.Group(); scene.add(fixtureGroup);
    const beamGroup = new THREE.Group(); scene.add(beamGroup);
    const cursor = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.32, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: LIME, transparent: true, opacity: 0.9, depthTest: false }));
    cursor.renderOrder = 10; cursor.visible = false; scene.add(cursor);

    const fxObjs = new Map<number, FxObj>();
    // Pyro & SFX going off (CO₂, flames, sparks, confetti) — drawn in 3D while they fire.
    const sfxVis = new Map<number, SfxVisual>();
    const dropSfx = (id: number) => { const v = sfxVis.get(id); if (v) { beamGroup.remove(v.obj); v.dispose(); sfxVis.delete(id); } };
    const trussObjs = new Map<string, { group: THREE.Group; box: THREE.Mesh; label: CSS2DObject; sig: string }>();
    const dragPos = new Map<number, Vec3>();
    const trussDrag = new Map<string, { x: number; z: number; angle?: number }>();
    let stageSig = '', curtainSig = '';

    function buildStage(show: ShowState) {
      const { width: W, depth: D, height: H } = show.stage;
      const AD = Math.max(0, show.stage.apronDepth || 0);
      const apronPts = apronOutline(show);
      const sig = `${W}|${D}|${H}|${JSON.stringify(apronPts)}|${show.stage.outdoor ? 1 : 0}`;
      if (sig === stageSig) return;
      stageSig = sig;
      dimmables = dimmables.filter((d) => !stageGroup.children.some((c) => (c as THREE.Mesh).material === d.mat));
      stageGroup.children.slice().forEach((c) => { stageGroup.remove(c); c.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); }); });
      const gone = new Set<THREE.Material>();
      outdoorGroup.traverse((o) => { const m = (o as THREE.Mesh).material; if (m && !Array.isArray(m)) gone.add(m); });
      dimmables = dimmables.filter((d) => !gone.has(d.mat));
      outdoorGroup.children.slice().forEach((c) => {
        outdoorGroup.remove(c);
        c.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const mat = m.material as THREE.MeshBasicMaterial | undefined; if (mat && !Array.isArray(mat)) { mat.map?.dispose(); mat.dispose(); } });
      });
      outdoor = !!show.stage.outdoor;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 40, D + 40).rotateX(-Math.PI / 2), dimmable(new THREE.MeshBasicMaterial({ color: '#0d0f0e' })));
      floor.position.set(0, -0.02, -D / 2 + 6); stageGroup.add(floor);
      indoorFloor = floor;
      const deck = new THREE.Mesh(new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), dimmable(new THREE.MeshBasicMaterial({ color: '#171a18' })));
      deck.position.set(0, -0.005, -D / 2); stageGroup.add(deck);
      const grid = new THREE.GridHelper(Math.max(W, D), Math.max(W, D), '#2a302b', '#202421');
      grid.scale.set(W / Math.max(W, D), 1, D / Math.max(W, D)); grid.position.set(0, 0, -D / 2); stageGroup.add(grid);
      const edge = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-W / 2, 0.01, 0), new THREE.Vector3(W / 2, 0.01, 0)]), new THREE.LineBasicMaterial({ color: AD ? '#3f5a1d' : '#65a30d' }));
      stageGroup.add(edge);
      if (apronPts.length) {
        // Apron: straight back on the stage line, angled sides, a straight (narrower) front.
        const shape = new THREE.Shape(apronPts.map((p) => new THREE.Vector2(p.x, p.z)));
        const apronGeo = new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2);
        const apron = new THREE.Mesh(apronGeo, dimmable(new THREE.MeshBasicMaterial({ color: '#191d1a', side: THREE.DoubleSide })));
        apron.position.y = -0.004; stageGroup.add(apron);
        const pts = apronPts.slice(1).concat(apronPts[0]).map((p) => new THREE.Vector3(p.x, 0.012, p.z));
        stageGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#65a30d' })));
      }
      const outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-W / 2, 0.01, 0), new THREE.Vector3(-W / 2, 0.01, -D), new THREE.Vector3(W / 2, 0.01, -D), new THREE.Vector3(W / 2, 0.01, 0)]), new THREE.LineBasicMaterial({ color: '#3b423c' }));
      stageGroup.add(outline);
      if (outdoor) outdoorGroup.add(buildOutdoor(show, dimmable));
      else {
        const wall = new THREE.Mesh(new THREE.PlaneGeometry(W, H + 1), dimmable(new THREE.MeshStandardMaterial({ color: '#121513', roughness: 1 })));
        wall.position.set(0, (H + 1) / 2, -D); stageGroup.add(wall);
      }
      // Moonlight outdoors, a neutral room light indoors.
      hemi.color.set(outdoor ? '#6475a6' : '#c8d0c4'); hemi.groundColor.set(outdoor ? '#0b100b' : '#101210'); sun.color.set(outdoor ? '#b9c6ff' : '#ffffff');
      lastAmbient = -1;
      const tag = (text: string, cls: string, p: THREE.Vector3) => { const el = document.createElement('div'); el.className = 'stage-tag ' + cls; el.textContent = text; const o = new CSS2DObject(el); o.position.copy(p); stageGroup.add(o); };
      tag('AUDIENCE ↓', 'tag-audience', new THREE.Vector3(-W / 2 - 0.4, 0, Math.max(0.9, AD + 0.9)));
      if (AD > 0) tag('APRON', 'tag-size', new THREE.Vector3(0, 0, AD * 0.55));
      tag('UPSTAGE', 'tag-up', new THREE.Vector3(0, 0, -D - 0.6));
      tag('SR', 'tag-side', new THREE.Vector3(-W / 2 - 0.7, 0, -D / 2));
      tag('SL', 'tag-side', new THREE.Vector3(W / 2 + 0.7, 0, -D / 2));
      tag(`${W} × ${D} m`, 'tag-size', new THREE.Vector3(W / 2 - 0.9, 0, -0.35));
    }

    function buildTrusses(show: ShowState) {
      const seen = new Set<string>();
      for (const t of show.trusses) {
        seen.add(t.id);
        const sig = `${t.name}|${t.length}`;
        let o = trussObjs.get(t.id);
        if (o && o.sig !== sig) { trussGroup.remove(o.group); o.label.element.remove(); o = undefined; }
        if (!o) {
          const group = new THREE.Group();
          const box = new THREE.Mesh(new THREE.BoxGeometry(t.length, 0.29, 0.29), new THREE.MeshStandardMaterial({ color: '#4a514b', metalness: 0.7, roughness: 0.4, transparent: true, opacity: 0.95 }));
          box.userData.truss = t.id;
          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({ color: '#8a948b' }));
          const el = document.createElement('div'); el.className = 'truss-tag'; el.textContent = t.name;
          const label = new CSS2DObject(el); label.position.set(-t.length / 2 - 0.25, 0, 0); label.center.set(1, 0.5);
          group.add(box, edges, label);
          trussGroup.add(group);
          o = { group, box, label, sig };
          trussObjs.set(t.id, o);
        }
        const d = trussDrag.get(t.id);
        o.group.position.set(d?.x ?? t.x, t.y, d?.z ?? t.z);
        o.group.rotation.y = ((d?.angle ?? t.angle ?? 0) * Math.PI) / 180;
        const sel = propsRef.current.selectedTruss === t.id;
        (o.box.material as THREE.MeshStandardMaterial).emissive.set(sel ? '#3f6212' : '#000000');
        o.label.element.classList.toggle('selected', sel);
      }
      for (const [id, o] of trussObjs) if (!seen.has(id)) { trussGroup.remove(o.group); o.label.element.remove(); trussObjs.delete(id); }
      // Rotate handle at the right-hand end of the selected bar.
      const p = propsRef.current, st = p.show.trusses.find((t) => t.id === p.selectedTruss);
      rotHandle.visible = !!st && p.editable && view === 'plan' && !p.mini;
      if (st) { const d = trussDrag.get(st.id); const tt = { ...st, x: d?.x ?? st.x, z: d?.z ?? st.z, angle: d?.angle ?? st.angle }; const e = trussPoint(tt, st.length / 2 + 0.55); rotHandle.position.set(e.x, st.y + 0.05, e.z); }
    }

    function buildWall(show: ShowState) {
      const w = wallPlacement(show);
      const sig = JSON.stringify({ ...w, bar: w?.bar?.id }) + view;
      if (sig === wallSig) return;
      wallSig = sig;
      wallGroup.children.slice().forEach((c) => { wallGroup.remove(c); c.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); }); });
      wallScreen = null;
      if (!w) return;
      wallGroup.position.set(w.x, 0, w.z);
      wallGroup.rotation.y = (w.angle * Math.PI) / 180;
      // 3D: the screen with a thin black frame.
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w.width + 0.12, w.height + 0.12, 0.08), new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.8 }));
      frame.position.y = w.bottom + w.height / 2; frame.position.z = -0.05; frame.visible = view === '3d';
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(w.width, w.height), wallIdle);
      screen.position.y = w.bottom + w.height / 2; screen.visible = view === '3d';
      wallScreen = screen;
      wallGroup.add(frame, screen);
      // Plan: a cyan bar with a label.
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(w.width, 0.18).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#22d3ee', depthTest: false, transparent: true, opacity: 0.85 }));
      strip.position.y = 0.05; strip.renderOrder = 4; strip.visible = view === 'plan';
      wallGroup.add(strip);
      if (view === 'plan' && !propsRef.current.mini) {
        const el = document.createElement('div'); el.className = 'wall-tag'; el.textContent = `VIDEO WALL ${w.width}×${w.height} m`;
        const lab = new CSS2DObject(el); lab.position.set(0, 0, -0.35); wallGroup.add(lab);
      }
    }

    /** Keep the wall's video on the loaded piece's video and in time with the player. */
    function syncWallVideo() {
      // (Not on show — the plan view: its copy of the video isn't kept running for nothing.)
      if (!wallScreen || view !== '3d') { visualsOn = false; if (!wallVideo.paused) wallVideo.pause(); return; }
      const tr = player.track, ref = tr?.video || null;
      const key = ref?.mediaId || '';
      if (key !== wallSrcKey && key !== wallSrcLoading) {
        // The video that was up comes off at once: it mustn't play on unseen while the next one is fetched, nor be
        // taken for the next one if that one's file can't be found.
        wallSrcLoading = key; wallSrcKey = '';
        try { wallVideo.pause(); wallVideo.removeAttribute('src'); wallVideo.load(); } catch { /* nothing loaded */ }
        if (!key) wallSrcLoading = '';
        // (No file: `wallSrcLoading` stays as it is, so it isn't asked for again on every frame.)
        else void mediaUrl(key).then((u) => { if (wallSrcLoading !== key || !u) return; wallSrcKey = key; wallSrcLoading = ''; wallVideo.src = u; wallVideo.load(); });
      }
      const cfg = propsRef.current.show.videoWall;
      const live = cfg?.mode !== 'black' && !!key && key === wallSrcKey && wallVideo.readyState >= 2;
      visualsOn = !live && cfg?.mode === 'visuals';
      wallScreen.material = live ? wallLive : visualsOn ? wallVis : wallIdle;
      if (live) {
        const fx = fxNow(propsRef.current.show);
        if (fx.length && fxCtx) {
          // About 30 times a second, at the video's own shape.
          const now = performance.now();
          if (now - fxDrawn > 30) {
            fxDrawn = now;
            const vw = wallVideo.videoWidth || 640, vh = wallVideo.videoHeight || 360, h = Math.max(2, Math.round(640 * vh / vw));
            if (fxCanvas.height !== h) { fxCanvas.height = h; fxTex.dispose(); }
            drawFx(fxCtx, wallVideo, 640, h, fx); fxTex.needsUpdate = true;
          }
          if (wallLive.map !== fxTex) { wallLive.map = fxTex; wallLive.needsUpdate = true; }
        } else if (wallLive.map !== wallTex) { wallLive.map = wallTex; wallLive.needsUpdate = true; }
      }
      const bright = wallFade.now(cfg?.brightness ?? 1);   // part-way through a picture fade: where the fade has got to
      wallLive.color.setScalar(bright); wallVis.color.setScalar(bright);
      wallIdle.color.set(cfg?.mode === 'black' ? '#050606' : '#10161a');
      if (!key || key !== wallSrcKey) return;
      const want = player.time - (tr?.audio ? tr.videoOffset || 0 : 0);
      const loops = player.loop && !tr?.audio && !(player.start > 0) && player.end === Infinity;
      if (wallVideo.loop !== loops) wallVideo.loop = loops;
      followClock(wallVideo, want, player.playing, loops ? player.duration : 0);
    }

    function buildCurtains(list: Curtain[]) {
      const sel = propsRef.current.selectedCurtain;
      const sig = JSON.stringify(list) + '|' + sel + '|' + view;
      if (sig === curtainSig) return;
      curtainSig = sig;
      curtainGroup.children.slice().forEach((c) => { curtainGroup.remove(c); c.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); });
      for (const c of list) {
        const on = c.id === sel;
        for (let i = 0; i < c.points.length - 1; i++) {
          const a = c.points[i], b = c.points[i + 1];
          const len = Math.hypot(b.x - a.x, b.z - a.z); if (len < 0.01) continue;
          const ang = -Math.atan2(b.z - a.z, b.x - a.x);
          // 3D: pleated drape hanging from its height to the floor.
          const geo = new THREE.PlaneGeometry(len, c.height, Math.max(2, Math.ceil(len * 8)), 1);
          const pos = geo.getAttribute('position') as THREE.BufferAttribute;
          for (let k = 0; k < pos.count; k++) pos.setZ(k, Math.sin((pos.getX(k) + len / 2) * Math.PI * 4) * 0.06);
          geo.computeVertexNormals();
          const drape = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: c.color, roughness: 0.95, side: THREE.DoubleSide, emissive: on ? '#3f6212' : '#000000' }));
          drape.position.set((a.x + b.x) / 2, c.height / 2, (a.z + b.z) / 2); drape.rotation.y = ang;
          drape.visible = view === '3d';
          drape.userData.curtain = c.id;
          curtainGroup.add(drape);
          // Plan: a thick coloured line you can click.
          const strip = new THREE.Mesh(new THREE.PlaneGeometry(len + 0.08, on ? 0.2 : 0.14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: on ? '#a3e635' : c.color, depthTest: false, transparent: true, opacity: 0.95 }));
          strip.position.set((a.x + b.x) / 2, 0.04, (a.z + b.z) / 2); strip.rotation.y = ang; strip.renderOrder = 4;
          strip.visible = view === 'plan';
          strip.userData.curtain = c.id;
          curtainGroup.add(strip);
        }
        if (view === 'plan' && c.points.length && !propsRef.current.mini) {
          const el = document.createElement('div'); el.className = 'curtain-tag' + (on ? ' selected' : ''); el.textContent = c.name;
          const lab = new CSS2DObject(el); lab.position.set(c.points[0].x, 0, c.points[0].z); lab.center.set(1.05, 0.5); curtainGroup.add(lab);
        }
      }
    }

    function buildFixture(f: Fixture, groupColor?: string): FxObj {
      const root = new THREE.Group();
      const kind = f.kind in shared.symbols ? f.kind : 'other';
      const symbol = new THREE.Mesh(shared.symbols[kind], new THREE.MeshBasicMaterial({ color: OFF.clone(), depthTest: false, transparent: true }));
      symbol.renderOrder = 6;
      const outline = new THREE.LineSegments(shared.outlines[kind], shared.outlineMat); outline.renderOrder = 7;
      const ring = new THREE.Mesh(shared.ring, shared.ringMat); ring.renderOrder = 5;
      const groupDot = new THREE.Mesh(shared.dot, new THREE.MeshBasicMaterial({ color: groupColor || '#000', depthTest: false, transparent: true }));
      groupDot.position.set(0.3, 0, -0.3); groupDot.renderOrder = 8; groupDot.visible = !!groupColor;
      const head = new THREE.Group();
      let mount: THREE.Group | undefined;
      const body: THREE.Mesh[] = [];
      if (kind === 'bar') { const m = new THREE.Mesh(shared.barBody, shared.bodyMat); head.add(m); body.push(m); }
      else { const m = new THREE.Mesh(shared.head, shared.bodyMat); head.add(m); body.push(m); }
      const lens = new THREE.Mesh(kind === 'bar' ? new THREE.PlaneGeometry(0.86, 0.08).rotateX(Math.PI / 2).translate(0, -0.105, 0) : shared.lens, new THREE.MeshBasicMaterial({ color: '#000', side: THREE.DoubleSide }));
      head.add(lens);
      root.add(head);
      if (kind === 'mover') {
        const up = f.hang === 'up';
        // The base and yoke sit in a group that turns the way the fixture is rigged (facing, tipped, leaned).
        mount = new THREE.Group(); root.add(mount);
        const base = new THREE.Mesh(shared.base, shared.bodyMat); base.position.y = up ? -0.22 : 0.22; mount.add(base); body.push(base);
        const yoke = new THREE.Mesh(shared.yoke, shared.bodyMat); yoke.position.y = up ? -0.08 : 0.08; mount.add(yoke); body.push(yoke);
      }
      const cone = new THREE.Mesh(shared.cone, new THREE.ShaderMaterial({ vertexShader: coneVertex, fragmentShader: coneFragment, uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      cone.frustumCulled = false; cone.renderOrder = 2;
      const spot = new THREE.Mesh(shared.spot, new THREE.ShaderMaterial({ vertexShader: spotVertex, fragmentShader: spotFragment, uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uGobo: { value: WHITE }, uHasGobo: { value: 0 }, uRot: { value: 0 }, uSoft: { value: 0 }, uIris: { value: 1 }, uN: { value: 1 }, uLinear: { value: 0 }, uSpread: { value: RING }, uPRot: { value: 0 }, uScale: { value: 1 }, uBlade: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }, uBlades: { value: 0 }, uHead: { value: new THREE.Vector2(0, 1) }, uGate: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      spot.renderOrder = 1;
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.3, depthTest: false }));
      line.frustumCulled = false; line.renderOrder = 3;
      const pick = new THREE.Mesh(shared.pick, shared.pickMat); pick.userData.fixture = f.id;
      const el = document.createElement('div'); el.className = 'fx-tag'; el.innerHTML = `<b>${f.fid}</b><span>${escapeHtml(f.name)}</span>`;
      const label = new CSS2DObject(el); label.center.set(0.5, -0.35);
      root.add(symbol, outline, ring, groupDot, pick, label);
      fixtureGroup.add(root);
      beamGroup.add(cone, spot, line);
      return { sig: fixtureSig(f, groupColor), root, head, mount, lens, body, symbol, outline, ring, groupDot, cone, spot, line, pick, label, facets: [] };
    }

    function disposeFixture(o: FxObj) {
      fixtureGroup.remove(o.root); beamGroup.remove(o.cone, o.spot, o.line, ...o.facets);
      o.facets.forEach((m) => (m.material as THREE.Material).dispose());
      o.label.element.remove();
      (o.cone.material as THREE.Material).dispose(); (o.spot.material as THREE.Material).dispose(); (o.symbol.material as THREE.Material).dispose();
      o.line.geometry.dispose(); o.framed?.dispose();
    }

    function sync() {
      const p = propsRef.current;
      buildGrid(p.show, !!p.gridH, !!p.gridV);
      buildStage(p.show);
      buildTrusses(p.show);
      buildCurtains(p.show.curtains || []);
      buildWall(p.show);
      const seen = new Set<number>();
      for (const f of p.show.fixtures) {
        if (!f.position && !dragPos.has(f.id)) continue;
        seen.add(f.id);
        const gc = p.groupColor?.[f.id];
        let o = fxObjs.get(f.id);
        if (o && o.sig !== fixtureSig(f, gc)) { disposeFixture(o); o = undefined; }
        if (!o) { o = buildFixture(f, gc); fxObjs.set(f.id, o); }
      }
      for (const [id, o] of fxObjs) if (!seen.has(id)) { disposeFixture(o); fxObjs.delete(id); }
      for (const id of [...sfxVis.keys()]) if (!seen.has(id)) dropSfx(id);
      applyView();
      // A new bar out front (or a bigger apron) stays in view until the operator zooms or pans by hand.
      if (autoFit && view === 'plan') { const t = persp.position.clone(), o = orbit.target.clone(); fit(); persp.position.copy(t); orbit.target.copy(o); orbit.update(); }
    }

    function applyView() {
      const isPlan = view === 'plan';
      orbit.enabled = !isPlan; plan.enabled = isPlan;
      for (const o of fxObjs.values()) {
        o.symbol.visible = o.outline.visible = isPlan;
        o.groupDot.visible = isPlan && !!(o.groupDot.material as THREE.MeshBasicMaterial).color.getHex();
        o.head.visible = !isPlan; o.body.forEach((b) => (b.visible = !isPlan));
        o.label.element.classList.toggle('in-3d', !isPlan);
      }
      stageGroup.children.forEach((c) => { if (c instanceof THREE.Mesh && c.geometry instanceof THREE.PlaneGeometry && c.position.y > 0.1) c.visible = !isPlan; });
      buildCurtains(propsRef.current.show.curtains || []);
      buildWall(propsRef.current.show);
      buildTrusses(propsRef.current.show);
      container.classList.toggle('is-plan', isPlan);
    }

    /** Jump the 3D camera to a set view, sized to the whole rig (stage, trusses and the highest light). */
    function goView(v: CamView) {
      if (mini || view !== '3d') return;
      const sh = propsRef.current.show, { width: W, depth: D } = sh.stage;
      const top = Math.max(sh.stage.height || 6, 4, ...sh.fixtures.map((f) => f.position?.y ?? 0), ...sh.trusses.map((t) => t.y ?? 0)) + 0.8;
      const halfW = Math.max(W / 2 + 1.5, ...sh.trusses.map((t) => Math.abs(t.x) + t.length / 2 + 1), ...sh.fixtures.map((f) => Math.abs(f.position?.x ?? 0) + 1));
      const zs = [0, -D, ...sh.fixtures.map((f) => f.position?.z ?? 0), ...sh.trusses.map((t) => t.z)], zMin = Math.min(...zs) - 1, zMax = Math.max(...zs) + 1;
      const cz = (zMin + zMax) / 2, halfD = (zMax - zMin) / 2, cy = top / 2;
      const rect = container.getBoundingClientRect(), aspect = rect.width / Math.max(1, rect.height);
      const tv = Math.tan((persp.fov * Math.PI) / 360), th = tv * aspect;
      // How far back the camera sits to hold a box `w` wide and `h` high.
      const back = (w: number, h: number) => Math.max(h / tv, w / th) * 1.12;
      const set = (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => { autoFit = false; orbit.target.set(tx, ty, tz); persp.position.set(px, Math.max(0.4, py), pz); orbit.update(); };
      if (v === 'front') set(0, cy, zMax + back(halfW, top / 2), 0, cy, cz);
      else if (v === 'side') set(halfW + back(halfD, top / 2), cy, cz, 0, cy, cz);
      else if (v === 'top') set(0, top + back(halfW, halfD), cz + 0.05, 0, 0, cz);
      else if (v === 'close') set(W * 0.08, 2.2, Math.max(3.5, W * 0.38), 0, 1.8, -D * 0.45);
      else { const d = back(Math.hypot(halfW, halfD), top / 2); set(d * 0.55, top * 0.75, zMax + d * 0.72, 0, cy * 0.9, cz); }
    }
    const offGo = camMove.onGo(goView);

    function fit() {
      autoFit = true;
      const { width: W, depth: D } = propsRef.current.show.stage;
      const rect = container.getBoundingClientRect();
      const aspect = rect.width / Math.max(1, rect.height);
      const zMin = Math.min(-D - 1.6, ...propsRef.current.show.trusses.map((t) => t.z - 1));
      const zMax = Math.max(2.2, (propsRef.current.show.stage.apronDepth || 0) + 2, ...propsRef.current.show.trusses.map((t) => t.z + 1.2));
      const xHalf = Math.max(W / 2 + 1.6, (propsRef.current.show.stage.apronDepth ? (propsRef.current.show.stage.apronWidth || 0) : 0) / 2 + 1.6, ...propsRef.current.show.trusses.map((t) => Math.abs(t.x) + t.length / 2 + 1.4));
      const cz = (zMin + zMax) / 2;
      let halfH = (zMax - zMin) / 2, halfW = xHalf;
      if (halfW / halfH > aspect) halfH = halfW / aspect; else halfW = halfH * aspect;
      Object.assign(ortho, { left: -halfW, right: halfW, top: halfH, bottom: -halfH, zoom: 1 });
      ortho.position.set(0, 60, cz); plan.target.set(0, 0, cz); ortho.lookAt(0, 0, cz); ortho.updateProjectionMatrix(); plan.update();
      persp.position.set(W * 0.12, 3.4, Math.max(10, W * 0.95)); orbit.target.set(0, 2.4, -D * 0.45); orbit.update();
      // Outdoors: from the front-of-house riser, with the roof and the wall in frame.
      if (propsRef.current.show.stage.outdoor) { persp.position.set(W * 0.12, 6.8, Math.max(18, W * 1.25)); orbit.target.set(0, propsRef.current.show.stage.height * 0.42, -D * 0.4); orbit.update(); }
      // The corner preview frames the stage tighter, straight on.
      if (mini) { persp.position.set(0, 3.2, Math.max(5.5, W * 0.6)); orbit.target.set(0, 2.6, -D * 0.55); persp.lookAt(orbit.target); }
    }

    function resize() {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, rect.width), h = Math.max(1, rect.height);
      renderer.setSize(w, h); labels.setSize(w, h);
      persp.aspect = w / h; persp.updateProjectionMatrix();
      if (autoFit) { const t = persp.position.clone(), o = orbit.target.clone(); fit(); persp.position.copy(t); orbit.target.copy(o); orbit.update(); return; }
      const halfH = (ortho.top - ortho.bottom) / 2, cy = (ortho.top + ortho.bottom) / 2;
      ortho.left = -halfH * (w / h); ortho.right = halfH * (w / h); ortho.top = cy + halfH; ortho.bottom = cy - halfH; ortho.updateProjectionMatrix();
    }

    const tmpDir = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpU = new THREE.Vector3(), tmpW = new THREE.Vector3(), tmpV = new THREE.Vector3();
    const headUp = new THREE.Vector3(), headQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), tmpM = new THREE.Matrix4(), tmpY = new THREE.Vector3();
    const picBase = typeof window === 'undefined' ? '' : `http://${window.location.hostname || '127.0.0.1'}:8787`;
    // Moving heads turn at their motors' real speed in the view (not instantly).
    const motors = new MotorSim();
    // Endless pan / tilt (spin channels) keeps turning the head round.
    const spins = new SpinSim();
    function frame(now: number) {
      const p = propsRef.current;
      const show = p.show;
      p.engine.compute(); // show time, so a paused show holds still here too
      const isPlan = view === 'plan';
      const sel = new Set(p.selection);
      const haze = 0.15 + show.haze * 0.55;
      const amb = show.ambient ?? 1;
      if (amb !== lastAmbient) {
        lastAmbient = amb;
        hemi.intensity = 0.1 + 1.3 * amb; sun.intensity = 1.2 * amb;
        for (const d of dimmables) d.mat.color.copy(d.base).multiplyScalar(0.25 + 0.75 * amb);
        renderer.setClearColor(new THREE.Color('#0a0c0b').multiplyScalar(0.4 + 0.6 * amb));
      }
      const out3d = outdoor && !isPlan;
      outdoorGroup.visible = out3d; sky.visible = out3d; scene.fog = out3d ? nightFog : null;
      if (indoorFloor) indoorFloor.visible = !out3d;
      if (out3d) sky.position.copy(persp.position);
      let rigR = 0, rigG = 0, rigB = 0, rigN = 0;
      const byId = new Map(show.fixtures.map((f) => [f.id, f]));
      for (const [id, o] of fxObjs) {
        const f = byId.get(id); if (!f) continue;
        // A light taken off the stage (or a new rig with the same numbers, not placed yet): hide it until it's placed.
        const pos = dragPos.get(id) || f.position;
        o.root.visible = !!pos;
        if (!pos) { o.cone.visible = false; o.spot.visible = false; o.line.visible = false; continue; }
        o.root.position.set(pos.x, pos.y, pos.z);
        const vs = visualState(f, p.engine.output.get(id) || [], now);
        const mv = vs.moving ? motors.step(f, vs.pan, vs.tilt, now) : null;
        const sp = mv ? spins.step(f, p.engine.output.get(id) || [], now) : null;
        const panAt = mv ? mv.pan + (sp!.pan / (f.panRange || 540)) * (f.invertPan ? -1 : 1) : 0, tiltAt = mv ? mv.tilt + (sp!.tilt / (f.tiltRange || 270)) * (f.invertTilt ? -1 : 1) : 0;
        const d = mv ? directionFor(f, panAt, tiltAt) : staticDirection({ ...f, position: pos }, show);
        tmpDir.set(d.x, d.y, d.z);
        // The head's own "up" across the beam: the way the beam goes as the head tilts up (for a fixed light, the far
        // side of its beam). Gobo, prism and blades are fixed to it. `hx`, `hy`: the same, as the floor spot sees it.
        const hl = Math.hypot(d.x, d.z), ezx = hl > 1e-6 ? d.x / hl : 0, ezz = hl > 1e-6 ? d.z / hl : 1, ady = Math.abs(d.y);
        tmpU.set(ezx * ady, hl * (d.y < 0 ? 1 : -1), ezz * ady);
        if (mv) { const a = directionFor(f, panAt, tiltAt + 0.002), b = directionFor(f, panAt, tiltAt - 0.002); headUp.set(a.x - b.x, a.y - b.y, a.z - b.z).multiplyScalar(f.invertTilt ? -1 : 1); } else headUp.copy(tmpU);
        headUp.addScaledVector(tmpDir, -headUp.dot(tmpDir));
        if (headUp.lengthSq() < 1e-12) headUp.copy(tmpU);
        headUp.normalize();
        let hx = headUp.x * ezz - headUp.z * ezx, hy = headUp.dot(tmpU); { const hn = Math.hypot(hx, hy) || 1; hx /= hn; hy /= hn; }
        tmpQ.setFromUnitVectors(UP, tmpDir);
        o.head.quaternion.copy(tmpQ);
        if (o.mount) o.mount.rotation.set(((f.rotX || 0) * Math.PI) / 180, ((f.yaw || 0) * Math.PI) / 180, ((f.rotZ || 0) * Math.PI) / 180, 'YXZ');
        const hit = floorHit(pos, d, 40);
        const look = f.kind !== 'sfx' ? beamLook(f, p.engine.output.get(id) || [], now) : null;
        const half = (vs.beam / 2) * (look?.iris ?? 1);
        const r = Math.max(0.05, hit.length * Math.tan(half * Math.PI / 180));
        // Pyro & SFX don't shine: they show their effect while they fire.
        const isSfx = f.kind === 'sfx';
        const lit = !isSfx && vs.intensity > 0.01;
        let firing = 0;
        if (isSfx && f.sfx) {
          const out = p.engine.output.get(id) || [];
          firing = sfxLevel(f.sfx, out);
          let sv = sfxVis.get(id);
          if (sv && sv.type !== f.sfx.type) { dropSfx(id); sv = undefined; }
          if (!sv && firing > 0.04 && !isPlan) { sv = new SfxVisual(f.sfx.type); sfxVis.set(id, sv); beamGroup.add(sv.obj); }
          if (sv) {
            const hi = f.channelNames.findIndex((n) => /height/i.test(n));
            sv.obj.position.set(pos.x, pos.y + 0.25, pos.z);
            sv.update(isPlan ? 0 : firing, now, hi >= 0 ? 0.3 + 0.7 * (out[hi] || 0) / 255 : 1);
          }
        }
        const color = new THREE.Color(vs.rgb[0], vs.rgb[1], vs.rgb[2]);
        if (lit && f.kind !== 'sfx') { rigR += vs.rgb[0] * vs.intensity; rigG += vs.rgb[1] * vs.intensity; rigB += vs.rgb[2] * vs.intensity; rigN += vs.intensity; }
        (o.lens.material as THREE.MeshBasicMaterial).color.copy(color).multiplyScalar(lit ? 0.25 + vs.intensity * 0.75 : 0.02);
        // Framing blades: the beam's shape once they've cut it. Nothing left = no light gets out.
        const cuts = look?.blades || null, shape = cuts ? framedOutline(cuts, look!.iris) : null, shut = !!shape && shape.length < 3;
        o.cone.visible = !isPlan && lit && !shut;
        const prism = look?.prism || null, nBeams = prism ? prism.n : 1;
        // card right = beam x up; the framed beam is drawn in the Framing card's own picture (x right, -y along the beam, z down).
        tmpW.crossVectors(tmpDir, headUp).normalize();
        let coneGeo: THREE.BufferGeometry = shared.cone;
        if (o.cone.visible && shape) {
          const key = shape.map((q) => `${q[0].toFixed(3)},${q[1].toFixed(3)}`).join(' ');
          if (!o.framed) o.framed = new THREE.BufferGeometry();
          if (o.framedKey !== key) { setFramedCone(o.framed, shape); o.framedKey = key; }
          coneGeo = o.framed;
          tmpY.copy(tmpDir).negate(); tmpV.copy(headUp).negate();
          headQ.setFromRotationMatrix(tmpM.makeBasis(tmpW, tmpY, tmpV));
        }
        const framed = coneGeo !== shared.cone;
        if (o.cone.geometry !== coneGeo) o.cone.geometry = coneGeo;
        if (o.cone.visible) {
          const u = (o.cone.material as THREE.ShaderMaterial).uniforms; u.uColor.value.copy(color); u.uAlpha.value = vs.intensity * haze * 0.5 / Math.sqrt(nBeams);
          if (!prism) { o.cone.position.set(pos.x, pos.y, pos.z); o.cone.quaternion.copy(framed ? headQ : tmpQ); o.cone.scale.set(r, hit.length, r); }
          else {
            // One beam per facet, each tipped out from the middle by about a beam's width: round a ring, or along a line.
            while (o.facets.length < nBeams - 1) { const m = new THREE.Mesh(shared.cone, (o.cone.material as THREE.ShaderMaterial).clone()); m.frustumCulled = false; m.renderOrder = 2; beamGroup.add(m); o.facets.push(m); }
            // (Laid out the same way round as the copies on the floor, so each beam lands on its own spot.)
            tmpU.copy(tmpW).negate(); tmpW.copy(headUp).negate();
            const pr = (prism.angle * Math.PI) / 180, halfR = (half * Math.PI) / 180;
            for (let k = 0; k < nBeams; k++) {
              const m = k === 0 ? o.cone : o.facets[k - 1];
              let th: number, ph: number;
              if (prism.linear) { const t = k - (nBeams - 1) / 2; th = Math.abs(t) * halfR * LINE; ph = pr + (t < 0 ? Math.PI : 0); }
              else { th = halfR * RING; ph = pr + (k / nBeams) * Math.PI * 2; }
              tmpV.copy(tmpU).multiplyScalar(Math.cos(ph)).addScaledVector(tmpW, Math.sin(ph)).multiplyScalar(Math.sin(th)).addScaledVector(tmpDir, Math.cos(th)).normalize();
              m.visible = true; m.position.set(pos.x, pos.y, pos.z); m.scale.set(r, hit.length, r);
              if (m.geometry !== coneGeo) m.geometry = coneGeo;
              if (framed) m.quaternion.copy(tmpQ2.setFromUnitVectors(tmpDir, tmpV)).multiply(headQ); else m.quaternion.setFromUnitVectors(UP, tmpV);
              if (k) { const uk = (m.material as THREE.ShaderMaterial).uniforms; uk.uColor.value.copy(color); uk.uAlpha.value = u.uAlpha.value; }
            }
          }
        }
        for (let k = (o.cone.visible && prism ? nBeams - 1 : 0); k < o.facets.length; k++) o.facets[k].visible = false;
        o.spot.visible = lit && hit.hits && !shut;
        if (o.spot.visible) {
          const stretch = 1 / Math.max(0.3, Math.abs(d.y));
          o.spot.position.set(hit.point.x, 0.01, hit.point.z);
          o.spot.rotation.set(0, Math.atan2(d.x, d.z), 0);
          o.spot.scale.set(r, 1, r * stretch);
          const u = (o.spot.material as THREE.ShaderMaterial).uniforms; u.uColor.value.copy(color); u.uAlpha.value = vs.intensity * (isPlan ? 0.55 : 0.85);
          // Gobo, its rotation, softness, iris and the prism's copies; the disc grows to hold them.
          const g = look?.gobo;
          const pic = g ? goboPicInfo(show.goboPics, picBase, f, g.channel, g.label) : undefined;
          u.uGobo.value = g ? goboTexture(g.label, g.res, g.seed, pic?.url, pic?.circle) : WHITE; u.uHasGobo.value = g ? 1 : 0;
          u.uHead.value.set(hx, hy); u.uGate.value = look?.iris ?? 1; u.uBlades.value = cuts ? cuts.length : 0;
          if (cuts) cuts.forEach((c, k) => { if (k < 4) u.uBlade.value[k].set(c[0], c[1], c[2]); });
          u.uRot.value = ((look?.goboAngle ?? 0) * Math.PI) / 180; u.uSoft.value = look?.hardEdge ? look.soft : 0.6; u.uIris.value = 1;
          u.uN.value = prism ? prism.n : 1; u.uLinear.value = prism?.linear ? 1 : 0; u.uSpread.value = prism?.linear ? LINE : RING;
          u.uPRot.value = ((prism?.angle ?? 0) * Math.PI) / 180;
          const grow = prism ? (prism.linear ? 1 + LINE * (prism.n - 1) / 2 : 1 + RING) : 1;
          u.uScale.value = grow; o.spot.scale.multiplyScalar(grow); o.spot.scale.y = 1;
        }
        // Move in black: set up in the dark for a cue coming up — a red line shows where it's been pointed (and its
        // number goes red) until it comes on. Every other pointing line is white.
        if (vs.intensity > 0.002 && p.engine.mibReady.has(id)) p.engine.mibReady.delete(id);
        const mib = p.engine.mibReady.has(id);
        // Only lights that move (with pan / tilt) get a line showing where they point.
        o.line.visible = caps(f).hasPosition && ((isPlan && (lit || sel.has(id))) || mib);
        if (o.line.visible) {
          const a = o.line.geometry.getAttribute('position') as THREE.BufferAttribute;
          const end = hit.hits ? hit.point : { x: pos.x + d.x * 3, y: 0, z: pos.z + d.z * 3 };
          a.setXYZ(0, pos.x, 0.05, pos.z); a.setXYZ(1, end.x, 0.05, end.z); a.needsUpdate = true;
          const m = o.line.material as THREE.LineBasicMaterial; m.color.copy(mib ? MIB_RED : LINE_WHITE); m.opacity = mib ? 0.9 : lit ? 0.3 + vs.intensity * 0.4 : 0.35;
        }
        (o.symbol.material as THREE.MeshBasicMaterial).color.copy(OFF).lerp(isSfx ? SFX_ON : color, isSfx ? firing : lit ? 0.25 + vs.intensity * 0.75 : 0);
        o.ring.visible = sel.has(id);
        if (!isPlan) o.body.forEach((b) => (b.material = sel.has(id) ? shared.bodySel : shared.bodyMat));
        o.label.element.classList.toggle('selected', sel.has(id));
        o.label.element.classList.toggle('mib', mib);
      }
      drawLine.visible = isPlan && !!p.curtainMode && drawPts.length > 0;
      if (drawLine.visible) {
        const pts = [...drawPts, ...(drawCursor ? [drawCursor] : [])].map((q) => new THREE.Vector3(q.x, 0.06, q.z));
        drawLine.geometry.setFromPoints(pts); drawLine.computeLineDistances();
      }
      if (visualsOn) {
        // The wall follows the rig's colour and pulses on the show's beat.
        const bpm = p.engine.tempo?.bpm || 120, ph = (((now - (p.engine.tempo?.anchor || 0)) / 60000) * bpm) % 1;
        visuals.draw(now, rigN > 0.4 ? new THREE.Color(rigR / rigN, rigG / rigN, rigB / rigN) : null, ph < 0 ? ph + 1 : ph);
      }
      syncWallVideo();
      syncPeople();
      if (isPlan) plan.update(); else orbit.update();
      // No outlines (3D, when running the show): everything is still drawn and lit, but the drawn lines — edges of
      // trusses, the stage outline, the grid, light outlines, the line down each beam — are left out of this frame.
      const bare = !isPlan && !p.editable && beamsOnly.on;
      if (bare) {
        const hid: THREE.Object3D[] = [];
        scene.traverseVisible((o) => { if ((o as THREE.Line).isLine) hid.push(o); });
        if (gridGroup.visible) hid.push(gridGroup);
        hid.forEach((o) => { o.visible = false; });
        renderer.render(scene, camera());
        hid.forEach((o) => { o.visible = true; });
      } else renderer.render(scene, camera());
      labels.render(scene, camera());
    }

    /* ---------- pointer interaction ---------- */
    const raycaster = new THREE.Raycaster();
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const ndc = new THREE.Vector2();
    function setNdc(e: { clientX: number; clientY: number }) {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera());
    }
    function floorPoint(e: { clientX: number; clientY: number }): Vec3 | null {
      setNdc(e);
      const v = new THREE.Vector3();
      return raycaster.ray.intersectPlane(floorPlane, v) ? { x: v.x, y: 0, z: v.z } : null;
    }
    function pickFixture(e: PointerEvent): number | null {
      setNdc(e);
      const hits = raycaster.intersectObjects([...fxObjs.values()].map((o) => o.pick), false);
      return hits.length ? (hits[0].object.userData.fixture as number) : null;
    }
    function pickTruss(e: PointerEvent): string | null {
      setNdc(e);
      const hits = raycaster.intersectObjects([...trussObjs.values()].map((o) => o.box), false);
      return hits.length ? (hits[0].object.userData.truss as string) : null;
    }
    function pickCurtain(e: PointerEvent): string | null {
      setNdc(e);
      const hits = raycaster.intersectObjects(curtainGroup.children.filter((c) => c.visible && c.userData.curtain), false);
      return hits.length ? (hits[0].object.userData.curtain as string) : null;
    }
    const snap = (v: number, on: boolean) => (on ? Math.round(v / 0.25) * 0.25 : v);

    type Gesture =
      | { kind: 'fixtures'; start: Vec3; ids: number[]; origin: Map<number, Vec3>; moved: boolean; sx: number; sy: number }
      | { kind: 'rotate'; id: string; moved: boolean; sx: number; sy: number; angle: number }
      | { kind: 'truss'; id: string; start: Vec3; origin: { x: number; z: number }; moved: boolean; sx: number; sy: number }
      | { kind: 'band'; sx: number; sy: number; moved: boolean; additive: boolean }
      | { kind: 'click'; sx: number; sy: number; moved: boolean; fixture: number | null };
    let gesture: Gesture | null = null;
    // Right-button pointing: held down, the selected lights follow the mouse across the floor (once per frame).
    let menuDown: { x: number; y: number } | null = null;
    let aiming = false, aimAt: Vec3 | null = null, aimRaf = 0;
    const aimTo = (e: { clientX: number; clientY: number }) => {
      const fp = floorPoint(e); if (!fp) return;
      cursor.visible = true; cursor.position.set(fp.x, 0.03, fp.z);
      aimAt = fp;
      if (!aimRaf) aimRaf = requestAnimationFrame(() => { aimRaf = 0; if (aimAt && aiming) propsRef.current.onPoint?.(aimAt, true); });
    };

    function finishDrawing() {
      const pts = drawPts.filter((q, i) => i === 0 || Math.hypot(q.x - drawPts[i - 1].x, q.z - drawPts[i - 1].z) > 0.05);
      drawPts = []; drawCursor = null;
      if (pts.length >= 2) propsRef.current.onDrawCurtain?.(pts);
    }
    function onKey(e: KeyboardEvent) {
      if (!propsRef.current.curtainMode || !drawPts.length) return;
      if (e.key === 'Enter') { e.preventDefault(); finishDrawing(); }
      if (e.key === 'Escape') { drawPts = []; drawCursor = null; }
      if (e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); drawPts.pop(); }
    }
    function onDouble() { if (propsRef.current.curtainMode) finishDrawing(); }

    function onDown(e: PointerEvent) {
      const p = propsRef.current;
      // Control: the right button is for pointing lights, so the camera doesn't take it (left still orbits in 3D;
      // the middle button pans).
      orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: p.rightPoint ? THREE.MOUSE.PAN : THREE.MOUSE.DOLLY, RIGHT: p.rightPoint ? (null as unknown as THREE.MOUSE) : THREE.MOUSE.PAN };
      plan.mouseButtons = { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.PAN, RIGHT: p.rightPoint ? (null as unknown as THREE.MOUSE) : THREE.MOUSE.PAN };
      // Move camera (3D, running the show): every drag belongs to the camera — nothing is selected or pointed.
      if (camMove.on && view === '3d' && !p.editable) {
        if (e.target !== renderer.domElement) return;
        const slide = camMove.mode === 'slide';
        orbit.mouseButtons = { LEFT: slide ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: slide ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN };
        orbit.touches = { ONE: slide ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
        orbit.screenSpacePanning = true; orbit.enabled = true; gesture = null;
        return;
      }
      // Right button where it isn't for pointing: a light's menu, on release, if the mouse didn't move (moving pans).
      if (e.button === 2 && !p.rightPoint && e.target === renderer.domElement) menuDown = { x: e.clientX, y: e.clientY };
      if (e.button === 2 && p.rightPoint && e.target === renderer.domElement) {
        e.preventDefault();
        aiming = true; p.onPointDrag?.(true); aimTo(e);
        return;
      }
      // Only clicks on the stage itself — not on the buttons and sliders laid over it.
      if (e.button !== 0 || e.target !== renderer.domElement) return;
      const additive = e.shiftKey || e.metaKey || e.ctrlKey;
      if (p.curtainMode && view === 'plan') {
        const fp = floorPoint(e);
        if (fp) drawPts.push({ x: snap(fp.x, !e.altKey), z: snap(fp.z, !e.altKey) });
        return;
      }
      if (rotHandle.visible && p.selectedTruss) {
        setNdc(e);
        if (raycaster.intersectObject(rotHandle, true).length) {
          const t = p.show.trusses.find((x) => x.id === p.selectedTruss)!;
          gesture = { kind: 'rotate', id: t.id, moved: false, sx: e.clientX, sy: e.clientY, angle: t.angle || 0 };
          return;
        }
      }
      const fid = pickFixture(e);
      if (fid == null && p.onPickPerson && tracker.running && tracker.people.length) {
        const fp = floorPoint(e);
        const near = fp && tracker.people.filter((q) => q.stage.feet).map((q) => ({ id: q.id, d: Math.hypot(q.stage.feet!.x - fp.x, q.stage.feet!.z - fp.z) })).sort((a, b) => a.d - b.d)[0];
        if (near && near.d < 0.6) { p.onPickPerson(near.id); gesture = null; return; }
      }
      if (fid != null) {
        const already = p.selection.includes(fid);
        if (additive) p.onSelect([fid], 'toggle'); else if (!already) p.onSelect([fid], 'replace');
        p.onSelectTruss?.(null);
        if (p.editable && !(additive && already)) {
          const ids = additive || already ? Array.from(new Set([...p.selection, fid])) : [fid];
          const start = floorPoint(e);
          if (start) {
            const origin = new Map<number, Vec3>();
            for (const id of ids) { const f = p.show.fixtures.find((x) => x.id === id); if (f?.position) origin.set(id, { ...f.position }); }
            gesture = { kind: 'fixtures', start, ids: [...origin.keys()], origin, moved: false, sx: e.clientX, sy: e.clientY };
            orbit.enabled = false;
          }
        } else gesture = { kind: 'click', sx: e.clientX, sy: e.clientY, moved: false, fixture: fid };
        return;
      }
      if (p.editable && view === 'plan' && p.onSelectCurtain) {
        const cid = pickCurtain(e);
        if (cid) { p.onSelectCurtain(cid); p.onSelectTruss?.(null); p.onSelect([], 'replace'); gesture = null; return; }
      }
      if (p.editable && view === 'plan') {
        const tid = pickTruss(e);
        if (tid) {
          const t = p.show.trusses.find((x) => x.id === tid)!;
          p.onSelectTruss?.(tid);
          p.onSelectCurtain?.(null);
          const start = floorPoint(e);
          if (start) gesture = { kind: 'truss', id: tid, start, origin: { x: t.x, z: t.z }, moved: false, sx: e.clientX, sy: e.clientY };
          return;
        }
      }
      if (view === 'plan' && !p.pointMode) gesture = { kind: 'band', sx: e.clientX, sy: e.clientY, moved: false, additive };
      else gesture = { kind: 'click', sx: e.clientX, sy: e.clientY, moved: false, fixture: null };
    }

    function onMove(e: PointerEvent) {
      const p = propsRef.current;
      if (aiming) { aimTo(e); return; }
      if (p.pointMode) {
        const fp = floorPoint(e);
        cursor.visible = !!fp; if (fp) cursor.position.set(fp.x, 0.03, fp.z);
      } else cursor.visible = false;
      if (p.curtainMode && drawPts.length) { const fp = floorPoint(e); if (fp) drawCursor = { x: snap(fp.x, !e.altKey), z: snap(fp.z, !e.altKey) }; }
      if (!gesture) return;
      const dist = Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy);
      if (dist > 4) gesture.moved = true;
      if (!gesture.moved) return;
      if (gesture.kind === 'fixtures') {
        const fp = floorPoint(e); if (!fp) return;
        const primary = gesture.origin.get(gesture.ids[0])!;
        let px = snap(primary.x + fp.x - gesture.start.x, !e.altKey);
        let pz = snap(primary.z + fp.z - gesture.start.z, !e.altKey);
        const truss = trussUnder(p.show.trusses, primary.x + fp.x - gesture.start.x, primary.z + fp.z - gesture.start.z);
        if (truss) { const l = trussLocal(truss, primary.x + fp.x - gesture.start.x, primary.z + fp.z - gesture.start.z); const q = trussPoint(truss, e.altKey ? l.s : Math.round(l.s / 0.25) * 0.25); px = q.x; pz = q.z; }
        const dx = px - primary.x, dz = pz - primary.z;
        for (const id of gesture.ids) {
          const o = gesture.origin.get(id)!;
          dragPos.set(id, { x: o.x + dx, y: truss ? truss.y : o.y, z: o.z + dz });
        }
        setHint(truss ? `On ${truss.name} · x ${px.toFixed(2)} m` : `x ${px.toFixed(2)} m · depth ${(-pz).toFixed(2)} m${e.altKey ? '' : ' · hold ⌥ to move freely'}`);
      } else if (gesture.kind === 'rotate') {
        const fp = floorPoint(e); if (!fp) return;
        const rid = gesture.id;
        const t = p.show.trusses.find((x) => x.id === rid); if (!t) return;
        let a = (Math.atan2(-(fp.z - t.z), fp.x - t.x) * 180) / Math.PI;
        if (!e.altKey) a = Math.round(a / 5) * 5;
        if (a > 90) a -= 180; if (a < -90) a += 180;
        gesture.angle = a;
        trussDrag.set(t.id, { x: t.x, z: t.z, angle: a });
        const delta = a - (t.angle || 0);
        for (const f of p.show.fixtures) if (f.trussId === t.id && f.position) { const q = rotateAbout(t.x, t.z, f.position.x, f.position.z, delta); dragPos.set(f.id, { x: q.x, y: f.position.y, z: q.z }); }
        buildTrusses(p.show);
        setHint(`${t.name} angled ${a}°${e.altKey ? '' : ' · ⌥ for fine angles'}`);
      } else if (gesture.kind === 'truss') {
        const fp = floorPoint(e); if (!fp) return;
        const x = snap(gesture.origin.x + fp.x - gesture.start.x, !e.altKey), z = snap(gesture.origin.z + fp.z - gesture.start.z, !e.altKey);
        trussDrag.set(gesture.id, { x, z });
        const dx = x - gesture.origin.x, dz = z - gesture.origin.z;
        for (const f of p.show.fixtures) if (f.trussId === gesture.id && f.position) dragPos.set(f.id, { x: f.position.x + dx, y: f.position.y, z: f.position.z + dz });
        buildTrusses(p.show);
        setHint(`Truss at depth ${(-z).toFixed(2)} m`);
      } else if (gesture.kind === 'band') {
        const rect = container.getBoundingClientRect();
        setBand({ x: Math.min(gesture.sx, e.clientX) - rect.left, y: Math.min(gesture.sy, e.clientY) - rect.top, w: Math.abs(e.clientX - gesture.sx), h: Math.abs(e.clientY - gesture.sy) });
      }
    }

    function onUp(e: PointerEvent) {
      const p = propsRef.current;
      if (e.button === 2 && menuDown) {
        const d = menuDown; menuDown = null;
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) {
          const id = pickFixture(e);
          if (id != null) { p.onFixtureMenu?.(id, e); return; }
          const tid = p.onTrussMenu ? pickTruss(e) : null;
          if (tid) { p.onTrussMenu!(tid, e); return; }
          const cid = p.onCurtainMenu && view === 'plan' ? pickCurtain(e) : null;
          if (cid) { p.onCurtainMenu!(cid, e); return; }
          const fp = floorPoint(e); if (fp && p.onFloorMenu) p.onFloorMenu(fp, e);
        }
        return;
      }
      if (aiming) {
        aiming = false; cursor.visible = !!p.pointMode;
        if (aimRaf) { cancelAnimationFrame(aimRaf); aimRaf = 0; }
        if (aimAt) p.onPoint?.(aimAt);
        aimAt = null; p.onPointDrag?.(false);
        return;
      }
      const g = gesture; gesture = null;
      orbit.enabled = view === '3d';
      setHint('');
      if (!g) return;
      if (g.kind === 'fixtures') {
        if (g.moved) {
          const moves = g.ids.map((id) => {
            const pos = dragPos.get(id)!;
            const t = trussUnder(p.show.trusses, pos.x, pos.z);
            const onTruss = t && Math.abs(trussLocal(t, pos.x, pos.z).d) < 1e-3;
            return { id, position: onTruss ? { ...pos, y: t!.y } : pos, trussId: onTruss ? t!.id : null };
          });
          p.onMoveFixtures?.(moves);
          requestAnimationFrame(() => g.ids.forEach((id) => dragPos.delete(id)));
        }
        return;
      }
      if (g.kind === 'rotate') {
        if (g.moved) {
          p.onRotateTruss?.(g.id, g.angle);
          requestAnimationFrame(() => { trussDrag.delete(g.id); for (const f of p.show.fixtures) if (f.trussId === g.id) dragPos.delete(f.id); buildTrusses(propsRef.current.show); });
        }
        return;
      }
      if (g.kind === 'truss') {
        if (g.moved) {
          const d = trussDrag.get(g.id)!;
          p.onMoveTruss?.(g.id, d.x, d.z);
          requestAnimationFrame(() => { trussDrag.delete(g.id); for (const f of p.show.fixtures) if (f.trussId === g.id) dragPos.delete(f.id); });
        }
        return;
      }
      if (g.kind === 'band') {
        setBand(null);
        if (g.moved) {
          const rect = renderer.domElement.getBoundingClientRect();
          const x1 = Math.min(g.sx, e.clientX), x2 = Math.max(g.sx, e.clientX), y1 = Math.min(g.sy, e.clientY), y2 = Math.max(g.sy, e.clientY);
          const ids: number[] = [];
          const v = new THREE.Vector3();
          for (const [id, o] of fxObjs) {
            v.copy(o.root.position).project(camera());
            const sx = rect.left + ((v.x + 1) / 2) * rect.width, sy = rect.top + ((1 - v.y) / 2) * rect.height;
            if (sx >= x1 && sx <= x2 && sy >= y1 && sy <= y2) ids.push(id);
          }
          const order = p.show.fixtures.filter((f) => ids.includes(f.id)).sort((a, b) => (a.position!.x - b.position!.x) || a.fid - b.fid).map((f) => f.id);
          p.onSelect(order, g.additive ? 'add' : 'replace');
          return;
        }
      }
      if (!g.moved) {
        if (p.pointMode) { const fp = floorPoint(e); if (fp) p.onPoint?.(fp); return; }
        if (g.kind === 'band' || (g.kind === 'click' && g.fixture == null)) {
          if (!(e.shiftKey || e.metaKey || e.ctrlKey)) { p.onSelect([], 'replace'); p.onSelectTruss?.(null); p.onSelectCurtain?.(null); }
        }
      }
    }

    function onDragOver(e: DragEvent) { if (e.dataTransfer?.types.includes('text/lumen-fixtures')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; const fp = floorPoint(e); cursor.visible = !!fp; if (fp) cursor.position.set(fp.x, 0.03, fp.z); } }
    function onDrop(e: DragEvent) {
      const raw = e.dataTransfer?.getData('text/lumen-fixtures');
      cursor.visible = false;
      if (!raw) return;
      e.preventDefault();
      const fp = floorPoint(e);
      if (fp) propsRef.current.onDropFixtures?.(JSON.parse(raw), { x: snap(fp.x, true), y: 0, z: snap(fp.z, true) });
    }
    function onLeave() { cursor.visible = false; }

    if (!mini) {
      container.addEventListener('pointerdown', onDown, true);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      container.addEventListener('dragover', onDragOver);
      container.addEventListener('drop', onDrop);
      container.addEventListener('pointerleave', onLeave);
      container.addEventListener('dblclick', onDouble);
      window.addEventListener('keydown', onKey, true);
      renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    } else { orbit.enabled = false; plan.enabled = false; plan.enableZoom = false; }

    const ro = new ResizeObserver(() => resize());
    ro.observe(container);
    resize(); sync(); fit();
    renderer.setAnimationLoop(frame);
    api.current = { fit, sync, setView: (v) => { view = v; applyView(); }, go: goView };
    if (propsRef.current.fixedView) goView(propsRef.current.fixedView);

    return () => {
      renderer.setAnimationLoop(null);
      offGo();
      ro.disconnect();
      container.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      container.removeEventListener('dragover', onDragOver);
      container.removeEventListener('drop', onDrop);
      container.removeEventListener('pointerleave', onLeave);
      container.removeEventListener('dblclick', onDouble);
      window.removeEventListener('keydown', onKey, true);
      wallVideo.pause(); wallVideo.removeAttribute('src'); wallTex.dispose(); fxTex.dispose(); visuals.dispose(); wallVis.dispose(); for (const id of [...sfxVis.keys()]) dropSfx(id);
      orbit.dispose(); plan.dispose();
      for (const o of fxObjs.values()) disposeFixture(o);
      renderer.dispose();
      renderer.domElement.remove(); labels.domElement.remove();
    };
  }, []);

  useEffect(() => { api.current?.sync(); }, [props.show.fixtures, props.show.trusses, props.show.stage, props.show.curtains, props.show.videoWall, props.groupColor, props.selectedTruss, props.selectedCurtain, props.editable, props.gridH, props.gridV]);
  useEffect(() => { api.current?.setView(props.view); if (props.fixedView) api.current?.go(props.fixedView); }, [props.view, props.fixedView]);
  useEffect(() => { api.current?.fit(); }, [props.show.stage.width, props.show.stage.depth, props.show.stage.apronDepth]);

  return (
    <div className={'stage-view' + (props.pointMode ? ' point-mode' : '') + (props.curtainMode ? ' draw-mode' : '') + (props.editable ? ' editable' : '') + (props.mini ? ' mini' : '')} ref={wrap}>
      {band && <div className="rubber-band" style={{ left: band.x, top: band.y, width: band.w, height: band.h }} />}
      <div className="stage-overlay">{props.children}</div>
      {hint && <div className="stage-hint">{hint}</div>}
      {!props.mini && <button className="stage-fit" title="Fit stage to view" onClick={() => api.current?.fit()}>Fit</button>}
    </div>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
