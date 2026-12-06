import { emptySlots, findFormation, nearestRow, type Formation } from './formation';
import { everyFrame, onTick } from './frames';
import { apparentHeight, cameraFromHomography, floorFromHead, project, type CameraModel } from './camera';
import { applyHomography, fitHomography, inv3, type Homography, type Pt } from './homography';

// Camera people-tracking. A camera up high at the front of house watches the stage (or a rehearsal video of it
// plays instead). The heavy lifting runs in a worker (public/tracking/worker.js), off the main thread:
//   • every person is found separately with a person detector run over overlapping tiles of the stage, so a
//     crowd of 30–40 dancers comes out as 30–40 people, not a few merged skeletons;
//   • each person's body pose (head, hands, feet…) is read from a crop around just them;
//   • each gets a colour signature.
// Here, people are matched frame to frame (where they should be now from how they were moving, how much their
// boxes overlap, their size and their colours), so each keeps their number. Someone hidden for a moment is held,
// then remembered; reappearing nearby gives them their number back. Groups are boxes drawn round several people
// that then move with them across the stage.

export type BodyPart = 'body' | 'head' | 'leftHand' | 'rightHand' | 'feet';
export const bodyParts: [BodyPart, string][] = [['body', 'Body'], ['head', 'Head'], ['leftHand', 'Left hand'], ['rightHand', 'Right hand'], ['feet', 'Feet']];
type P2 = { u: number; v: number; vis: number };
export type Box = { x: number; y: number; w: number; h: number };
type StagePt = { x: number; y: number; z: number };
export type Person = {
  id: number;
  /** Their own colour, so people are easy to tell apart on screen. */
  color: string;
  name: string;
  /** Bounding box in the picture, 0..1. */
  box: Box;
  /** Feet in the picture, 0..1. */
  u: number; v: number;
  /** Where the person stands on stage (metres), once calibrated. */
  x: number | null; z: number | null;
  /** Each body part in the picture, and on stage (x across, y height, z depth) once calibrated. */
  parts: Record<BodyPart, P2>;
  stage: Partial<Record<BodyPart, StagePt>>;
  /** All 33 pose points (for drawing the skeleton), when their body has been read recently. */
  pose: P2[];
  score: number;
  lastSeen: number;
  /** Not seen this moment (hidden behind someone) — held where they're heading. */
  held: boolean;
  /** Their feet are hidden behind someone in front, so how far up- or downstage they are comes from their size. */
  feetHidden: boolean;
  /** 1 = fully there; fades to 0 as they leave the stage area (or vanish) — for drawing. */
  fade: number;
  /** Their spot comes from the floor tracking (calibrated stage). */
  floorTracked?: boolean;
};
export type TrackedGroup = {
  id: number; name: string; color: string;
  /** The group's box in the picture; it moves with the people in it. */
  box: Box;
  members: number[];
  /** The middle of the group on stage, and how wide it is (metres). */
  x: number | null; z: number | null; spread: number;
  stage: Partial<Record<BodyPart, StagePt>>;
};

type Track = {
  id: number; // 0 until confirmed (seen in a couple of frames running)
  box: Box; vx: number; vy: number; // centre velocity, picture units per ms
  hits: number; misses: number; lastSeen: number; score: number;
  /** Not seen because someone is standing in front of them (held, still shown, until they come out again). */
  occluded?: boolean;
  /** Frames in a row the floor position has disagreed a lot with where they were heading. */
  jumpy?: number;
  /** Looked like a copy of someone else (when): hidden, but kept — if it gets its own sighting again it's back. */
  dupAt?: number;
  /** When it was first seen (a new person needs to be seen for a moment before getting a number). */
  bornAt?: number;
  sig: Float32Array | null;
  pose: { rel: P2[]; at: number } | null;
  /** Where they are on the floor (metres) and how fast they're moving there (m/s) — the tracking runs on this. */
  floor?: { x: number; z: number; vx: number; vz: number; at: number };
};
type Det = Box & { score: number; sig: Float32Array | null; /** RTMO: the 33-point skeleton, in picture coordinates. */ lm?: [number, number, number][]; /** Their spot on the floor (metres), worked out on arrival. */ fl?: Pt | null; feetHidden?: boolean };
type WorkerResult = { type: 'result'; backend?: string; seq: number; dets: Det[]; poses: { id: number; lm: [number, number, number][] }[]; scanned: Box[]; tiles?: number; detectMs?: number; poseMs?: number; w?: number; h?: number; error?: string; skipped?: boolean };

/** Skeleton lines between pose points, for drawing. */
export const skeleton: [number, number][] = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [0, 11], [0, 12]];
/** A distinct colour for each number (golden-angle hues, so neighbours never look alike). */
export const personColor = (id: number) => `hsl(${Math.round((id * 137.508) % 360)}, 90%, 62%)`;
export const groupColors = ['#f472b6', '#38bdf8', '#fbbf24', '#a78bfa', '#34d399', '#fb7185'];

const cx = (b: Box) => b.x + b.w / 2, cy = (b: Box) => b.y + b.h / 2;
function overlap(a: Box, b: Box) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return i / (a.w * a.h + b.w * b.h - i || 1);
}
/** How much of box a is covered by box b (0..1). */
function overlapOf(a: Box, b: Box) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  return (Math.max(0, x1 - x0) * Math.max(0, y1 - y0)) / (a.w * a.h || 1);
}
/** How much of the smaller box lies inside the other (0..1). */
function contained(a: Box, b: Box) {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (ix * iy) / (Math.min(a.w * a.h, b.w * b.h) || 1);
}
/** Is box a just part of box b — inside it, shorter, and starting at the same head height (an upper body, an arm)? */
function partOf(a: Box, b: Box) {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (ix * iy) / (a.w * a.h || 1) > 0.6 && a.h < b.h * 0.8 && Math.abs(a.y - b.y) < b.h * 0.15;
}
/** 0 = same colours, 1 = nothing alike. */
function sigDist(a: Float32Array | null, b: Float32Array | null) {
  if (!a || !b || a.length !== b.length) return 0.35;
  let s = 0; for (let i = 0; i < a.length; i++) s += Math.sqrt(a[i] * b[i]);
  return Math.max(0, Math.min(1, 1 - s / (a.length / 16)));
}
/**
 * The tracker's matching settings (tuned on real rehearsal footage — WDYTYA: dense crowds, crossings, dancers
 * hidden behind each other). Exported so tests can try others.
 */
export const TUNE = {
  gateBase: 0.55, topSpeed: 4, wDist: 0.55, wBox: 0.25, wSig: 0.2, matchLimit: 0.78, confirmHits: 3,
  occCover: 0.3, hold: 1500, holdHidden: 4000, behind: 0.12, dupOverlap: 0.55, relinkSecs: 4,
  sameIoU: 0.7, sameContained: 0.8, sameCentre: 99, mergeSeenOnly: true, jumpLimit: 0.8, staleIoU: 0.75, staleFeet: 0.05, frontBy: 0.03, dupKeep: false, dupPenalty: 0.15, dupHold: 2000, confirmMs: 350, tentMisses: 4, debug: false,
};
/** (Tests) why confirmed tracks were dropped. */
export const DROPS: { id: number; at: number; why: string; other?: number; box: Box; misses?: number; occ?: boolean }[] = [];
/** How far past the calibrated stage's edge (sides ×, front +) someone still counts as on stage. */
const EDGE_SIDE = 1.06, EDGE_FRONT = 0.06;
/** Distance from a point to a line segment. */
function segDist([x, y]: Pt, [ax, ay]: Pt, [bx, by]: Pt) {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
function inside(poly: Pt[], [x, y]: Pt) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** Least-cost one-to-one matching (Hungarian). cost[i][j]; returns the column for each row, or -1. */
export function assign(cost: number[][]): number[] {
  const n = cost.length, m0 = n ? cost[0].length : 0;
  if (!n || !m0) return new Array(n).fill(-1);
  const m = Math.max(n, m0), BIG = 1e6;
  const a = (i: number, j: number) => (i < n && j < m0 ? cost[i][j] : BIG);
  const u = new Array(m + 1).fill(0), v = new Array(m + 1).fill(0), p = new Array(m + 1).fill(0), way = new Array(m + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    p[0] = i; let j0 = 0;
    const minv = new Array(m + 1).fill(Infinity), used = new Array(m + 1).fill(false);
    do {
      used[j0] = true; const i0 = p[j0]; let delta = Infinity, j1 = 0;
      for (let j = 1; j <= m; j++) if (!used[j]) {
        const cur = a(i0 - 1, j - 1) - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) { if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const out = new Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j] && p[j] <= n && j <= m0) out[p[j] - 1] = j - 1;
  return out;
}

export class PersonTracker {
  video: HTMLVideoElement | null = null;
  running = false;
  loading = false;
  source: 'camera' | 'file' | 'rehearsal' | null = null;
  error = '';
  people: Person[] = [];
  groups: TrackedGroup[] = [];
  fps = 0;
  /** How sure the detector must be that something is a person (0.2 – 0.9). */
  minScore = 0.3;
  /** 0 = raw (every twitch), 0.9 = very smooth. */
  smoothing = 0.35;
  /** Performer height used to place head, chest and hands above the floor (metres). */
  personHeight = 1.75;
  /**
   * Which tracker: 'rtmo' — one pass gives every person's box and skeleton (OpenMMLab RTMO from Hugging Face, made for
   * crowds); 'classic' — MediaPipe person detector, then bodies read one by one.
   */
  engine: 'rtmo' | 'classic' = (() => {
    try {
      // Classic (the old MediaPipe tracker) is several times slower; anyone left on it from when RTMO had trouble
      // is moved to RTMO once (they can still pick Classic again).
      if (localStorage.getItem('lumen-tracking-engine') === 'classic' && !localStorage.getItem('lumen-tracking-rtmo-fast')) { localStorage.setItem('lumen-tracking-engine', 'rtmo'); localStorage.setItem('lumen-tracking-model', 'full'); }
      localStorage.setItem('lumen-tracking-rtmo-fast', '1');
      return localStorage.getItem('lumen-tracking-engine') === 'classic' ? 'classic' : 'rtmo';
    } catch { return 'rtmo'; }
  })();
  /** How strongly people are pulled onto the formation they're in (0 = off, 1 = exactly onto it). */
  /** How smoothly the characters glide (0 = straight to each new reading, 1 = very smooth). */
  glide = (() => { try { const v = localStorage.getItem('lumen-tracking-glide'); return v != null && Number.isFinite(Number(v)) ? Number(v) : 0.5; } catch { return 0.5; } })();
  private lastNotify = 0;
  private glideState = new Map<number, { x: number; z: number; vx: number; vz: number; t: number }>();
  formationSnap = (() => { try { const v = Number(localStorage.getItem('lumen-tracking-formation')); return Number.isFinite(v) && localStorage.getItem('lumen-tracking-formation') != null ? v : 0.5; } catch { return 0.5; } })();
  /** The shape the dancers are in now (rows, grid, line, circle), once it has held for a moment. */
  formation: Formation | null = null;
  formationLabel = '';
  /**
   * Cast members who can't be seen right now but whose place in the formation is plain (a gap in a row or along an
   * arm): where they most likely are. Shown faded, and a follow spot on them stays on that spot.
   */
  ghosts: { id: number; x: number; z: number; u: number; v: number }[] = [];
  private formKind = 'none';
  /** Formations: each dancer's feet averaged over about a second, the stage's size, and a shape waiting to be sure. */
  private formAvg = new Map<number, { x: number; z: number; t: number; n: number }>();
  private stageBox: { x0: number; x1: number; z0: number; z1: number } | null = null;
  private candKind = 'none';
  private candSince = 0;
  private formSince = 0;
  private formAt = 0;
  /**
   * What each person is wearing (their colours, head to toe), remembered for the whole session — so someone who
   * goes off into the wings and comes back later gets their own number back, not a new one.
   */
  wardrobe = new Map<number, { sig: Float32Array; n: number; lastAt: number; side: 'left' | 'right' | 'mid' }>();
  /** Where each dancer is planted (standing on their spot), and whether they're on the move. */
  private fades = new Map<number, number>();
  /** People who walked out of the tracking area (last seen at its edge): not shown, and not counted as missing. */
  private exited = new Map<number, number>();
  /** Numbers that have just gone, and when (not given to anyone else for a few seconds). */
  private retired = new Map<number, { at: number; box: Box; floor?: Track['floor'] }>();
  private lastEmitAt = 0;
  private plant = new Map<number, { x: number; z: number; moving: boolean; still: number }>();
  /** Smoothing state for each person's position on stage. */
  private filt = new Map<number, { x: number; z: number; vx: number; vz: number; t: number; sx: number; sz: number }>();
  /** Set when the graphics card turned out too slow to start (this session): run on the processor. */
  private gpuBlocked = false;
  /** What it's running on ('Graphics card' / 'Processor'), once loaded. */
  backend = '';
  /** 'best' = Best (RTMO-m: the most accurate, needs a good graphics card); 'full' = Fine; 'lite' = Fast. */
  model: 'best' | 'full' | 'lite' = (() => { try { const m = localStorage.getItem('lumen-tracking-model'); return m === 'lite' || m === 'best' ? m : 'full'; } catch { return 'full'; } })();
  /** Run on the graphics card (faster, but some drivers return nothing). */
  useGpu = (() => { try { return localStorage.getItem('lumen-tracking-gpu') !== '0'; } catch { return true; } })();
  /** People whose body detail matters most (being followed) — read every frame; everyone else takes turns. */
  priority = new Set<number>();
  /** Names given to people, by number. */
  names = new Map<number, string>();
  /** For the rehearsal source: the show clock to follow. */
  clock: (() => { time: number; playing: boolean }) | null = null;
  rehearsalUrl = '';
  /** Last frame's timings (for the status line). */
  stats = { tiles: 0, sweep: 0, detectMs: 0, poseMs: 0, found: 0, onStage: 0, hi: 0 };
  private h: Homography | null = null;
  private quad: Pt[] | null = null;
  private worker: Worker | null = null;
  private workerReady: Promise<void> | null = null;
  /** Frames sent to the worker and not back yet (two at a time, so it never waits for the next picture). */
  private inFlight = 0;
  private tileAge: number[] = [];
  private seq = 0;
  private stream: MediaStream | null = null;
  private raf = 0;
  private lastSent = 0;
  private lastEmit = 0;
  private nextId = 1;
  private nextGroup = 1;
  private tracks: Track[] = [];
  private lost: (Track & { lostAt: number })[] = [];
  private rr = 0;
  /** Search-tile size in picture pixels (about twice a dancer's height), and where the rolling sweep is up to. */
  private tile = 0;
  private sweep = 0;
  private frameW = 1920;
  private frameH = 1080;
  /** How long a frame takes to come back (ms, smoothed) — timings scale with it, so slow Macs behave like fast ones. */
  private frameMs = 200;
  private lastResult = 0;
  /** Frames in a row the tracker couldn't read, restarts so far, and the watchdog that notices a stuck tracker. */
  private errRun = 0;
  private restarts = 0;
  private restartedAt = 0;
  private watchdog = 0;
  private stopPump: (() => void) | null = null;
  private stopReplayLoop: (() => void) | null = null;
  private lastRaf = 0;
  /** Run one step of the tracking loop now (used while the page is in the background, where screen frames stop). */
  private kick: (() => void) | null = null;
  /** Paused video: the picture isn't changing, so tracking holds still. */
  frozen = false;
  private frameKey = '';
  private sameFrames = 0;
  /**
   * How tall a person looks at each depth: height in the picture ≈ a × (where their feet are) + b. Learnt all the
   * time from people whose feet can be seen, then used for anyone whose feet are hidden behind someone in front —
   * their head is still visible, and their size says how far upstage they are.
   */
  private heightFit: { a: number; b: number } | null = null;
  private listeners = new Set<() => void>();
  private frames: number[] = [];
  private groupPrev = new Map<number, Map<number, Pt>>();

  set(patch: Partial<Pick<PersonTracker, 'minScore' | 'smoothing' | 'personHeight' | 'formationSnap' | 'glide'>>) {
    Object.assign(this, patch);
    if (patch.glide != null) try { localStorage.setItem('lumen-tracking-glide', String(patch.glide)); } catch { /* ignore */ }
    if (patch.formationSnap != null) try { localStorage.setItem('lumen-tracking-formation', String(patch.formationSnap)); } catch { /* ignore */ } this.present(performance.now()); this.emit(); }
  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach((f) => f()); }

  /**
   * Calibrate from points clicked on the picture and where they are on the stage: the four corners, or more (edge
   * middles and centre) for a better fit. The first four are the stage corners (the stage area).
   */
  setCalibration(img: Pt[] | null, stage: Pt[] | null) {
    const n = img && stage ? Math.min(img.length, stage.length) : 0;
    this.h = n >= 4 ? fitHomography(img!.slice(0, n), stage!.slice(0, n)) : null;
    this.hInv = this.h ? inv3(this.h) : null;
    this.quad = this.h ? img!.slice(0, 4) : null;
    const sc = this.h ? stage!.slice(0, 4) : null;
    this.stageBox = sc ? { x0: Math.min(...sc.map((p) => p[0])), x1: Math.max(...sc.map((p) => p[0])), z0: Math.min(...sc.map((p) => p[1])), z1: Math.max(...sc.map((p) => p[1])) } : null;
    // How far each clicked point lands from where it should be (metres) — shows how good the calibration is.
    this.calErrors = this.h ? img!.slice(0, n).map((p, i) => { const q = applyHomography(this.h!, p); return Math.hypot(q[0] - stage![i][0], q[1] - stage![i][1]); }) : [];
    this.camCache = null;
    this.present(performance.now());
    this.emit();
  }
  get calibrated() { return !!this.h; }
  calErrors: number[] = [];
  private hInv: Homography | null = null;
  private camCache: { aspect: number; cam: CameraModel | null } | null = null;
  /** The camera worked out from the calibration (height, angle, zoom), or null. */
  get camera(): CameraModel | null {
    if (!this.h) return null;
    const v = this.video, aspect = v && v.videoWidth ? v.videoWidth / v.videoHeight : this.frameW / this.frameH;
    if (!this.camCache || Math.abs(this.camCache.aspect - aspect) > 1e-3) this.camCache = { aspect, cam: cameraFromHomography(this.h, aspect) };
    return this.camCache.cam;
  }
  /** Where a spot on the floor (metres) is in the picture (0..1). */
  toImage(x: number, z: number): Pt | null { return this.hInv ? applyHomography(this.hInv, [x, z]) : null; }

  // ── Cast ────────────────────────────────────────────────────────────────────────────────────────────────
  /** How many dancers are in the piece (0 = any number). Numbers are then always 1…cast. */
  cast = 0;
  /** Where each number was last seen on the floor — someone reappearing is given the free number last seen nearest. */
  private lastFloor = new Map<number, { x: number; z: number; at: number }>();
  /**
   * The rehearsal, as a guide for live tracking: where each dancer was at this moment of the piece in the analysed
   * rehearsal. New people get the number of whoever stood nearest there, so live numbers match the rehearsal's,
   * and a hidden dancer is shown where they were in rehearsal.
   */
  private prior: (() => { id: number; x: number; z: number }[]) | null = null;
  setPrior(fn: (() => { id: number; x: number; z: number }[]) | null) { this.prior = fn; }
  /** Where the analysed rehearsal says each dancer is right now (live camera, or the rehearsal video tracked live). */
  private priorNow() { try { return (this.source === 'camera' || this.source === 'rehearsal') && this.prior ? this.prior() : []; } catch { return []; } }
  /** Is the rehearsal guide giving positions at the moment? (shown on the Tracking screen) */
  get guided() { return this.priorNow().length > 0; }
  /** How long each live number has disagreed with the rehearsal (someone standing where another number should be). */
  private disagree = new Map<number, { to: number; since: number }>();
  private lastCheck = 0;
  /**
   * Double-check live numbers against the analysed rehearsal, a few times a second: if a person keeps standing where the
   * rehearsal has a different (free) dancer, and nowhere near where their own number should be, they take that number.
   */
  private checkAgainstRehearsal(now: number) {
    if (now - this.lastCheck < 250) return; this.lastCheck = now;
    const prior = this.priorNow(); if (prior.length < 2) { this.disagree.clear(); return; }
    const live = this.tracks.filter((t) => t.id && t.floor && !t.occluded);
    // Pair everyone seen with the rehearsal's dancers, closest pairs first (each used once, within a step).
    const pairs: { t: Track; id: number; d: number }[] = [];
    for (const t of live) for (const q of prior) { const d = Math.hypot(q.x - t.floor!.x, q.z - t.floor!.z); if (d < 0.9) pairs.push({ t, id: q.id, d }); }
    pairs.sort((x, y) => x.d - y.d);
    const usedT = new Set<Track>(), usedId = new Set<number>(), want = new Map<Track, number>();
    for (const pr of pairs) { if (usedT.has(pr.t) || usedId.has(pr.id)) continue; usedT.add(pr.t); usedId.add(pr.id); want.set(pr.t, pr.id); }
    // A number that keeps disagreeing with the rehearsal for a second is corrected — swaps included (two dancers
    // who got each other's numbers both change at once).
    const change = new Map<Track, number>();
    for (const t of live) {
      const to = want.get(t);
      if (to == null || to === t.id || (this.cast && to > this.cast)) { this.disagree.delete(t.id); continue; }
      const d = this.disagree.get(t.id);
      if (!d || d.to !== to) { this.disagree.set(t.id, { to, since: now }); continue; }
      if (now - d.since > 1000) change.set(t, to);
    }
    if (!change.size) return;
    const leaving = new Set([...change.keys()].map((t) => t.id));
    for (const [t, to] of change) {
      // Only take a number nobody keeps (or that its holder is giving up in this same change).
      const holder = this.tracks.find((o) => o !== t && o.id === to);
      if (holder && !leaving.has(holder.id)) continue;
      const old = t.id; t.id = to; this.disagree.delete(old); this.lastFloor.delete(old);
      this.renamed?.(old, to);
    }
  }
  /** Told when the rehearsal check renumbers someone (old → new), so follow spots can move with them. */
  renamed: ((from: number, to: number) => void) | null = null;
  setCast(n: number) { this.cast = Math.max(0, Math.round(n || 0)); this.emit(); }
  /** Cast numbers not on stage right now (and where they were last seen). */
  missing() {
    if (!this.cast) return [] as { id: number; x: number | null; z: number | null }[];
    const on = new Set([...this.tracks.filter((t) => t.id).map((t) => t.id), ...this.people.filter((p) => (this.replay || !p.held) && p.fade > 0.3).map((p) => p.id)]);
    return Array.from({ length: this.cast }, (_, i) => i + 1).filter((id) => !on.has(id) && !this.exited.has(id)).map((id) => ({ id, x: this.lastFloor.get(id)?.x ?? null, z: this.lastFloor.get(id)?.z ?? null }));
  }
  /** Areas of the picture to ignore (polygons, 0..1). */
  masks: Pt[][] = [];
  /** Inverted masks: only inside them is tracked. */
  maskInvert = false;
  /** Is this point in an area that isn't tracked? */
  ignored(pt: Pt) { const inAny = this.masks.some((m) => inside(m, pt)); return this.maskInvert ? this.masks.length > 0 && !inAny : inAny; }
  setMasks(m: Pt[][] | null | undefined, invert = false) {
    this.masks = (m || []).filter((p) => p.length >= 3);
    this.maskInvert = invert;
    // Anyone already being tracked in a newly masked area goes straight away.
    this.tracks = this.tracks.filter((t) => !this.ignored([cx(t.box), t.box.y + t.box.h]));
    this.present(performance.now()); this.emit();
  }
  toStage(u: number, v: number): Pt | null { return this.h ? applyHomography(this.h, [u, v]) : null; }

  async devices() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { return []; }
  }

  private loadWorker() {
    if (this.workerReady) return this.workerReady;
    this.loading = true; this.emit();
    const w = new Worker('/tracking/worker.js');
    this.worker = w;
    this.workerReady = new Promise<void>((res, rej) => {
      const first = (e: MessageEvent) => {
        if (e.data.type === 'ready') { this.backend = e.data.backend || ''; w.removeEventListener('message', first); res(); }
        else if (e.data.type === 'error') { w.removeEventListener('message', first); rej(new Error(e.data.message)); }
      };
      w.addEventListener('message', first);
      w.addEventListener('error', (e) => rej(new Error(e.message || 'Tracker failed to start')));
    }).finally(() => { this.loading = false; this.emit(); });
    w.addEventListener('message', (e: MessageEvent) => {
      if (w !== this.worker) return; // an old tracker that's been replaced
      if (e.data.type !== 'result') return;
      if (this.batchWait) { const b = this.batchWait; this.batchWait = null; b(e.data as WorkerResult); return; }
      this.onResult(e.data as WorkerResult);
      // Hidden tab (another window full screen, or Kinelight behind another tab): the screen-frame loop stops, so
      // carry on straight from each answer — tracking and the lights on people keep going.
      if (typeof document !== 'undefined' && document.hidden) this.kick?.();
    });
    w.postMessage({ type: 'init', origin: location.origin, engine: this.engine, fine: this.model !== 'lite', best: this.model === 'best', gpu: this.useGpu && !this.gpuBlocked });
    return this.workerReady;
  }

  /** Change model / graphics card; the tracker reloads. */
  async configure(patch: { model?: 'best' | 'full' | 'lite'; useGpu?: boolean; engine?: 'rtmo' | 'classic' }) {
    Object.assign(this, patch);
    if (patch.useGpu) this.gpuBlocked = false;
    this.backend = '';
    try { if (patch.engine) localStorage.setItem('lumen-tracking-engine', patch.engine); if (patch.model) localStorage.setItem('lumen-tracking-model', patch.model); if (patch.useGpu != null) localStorage.setItem('lumen-tracking-gpu', patch.useGpu ? '1' : '0'); } catch { /* ignore */ }
    this.worker?.terminate(); this.worker = null; this.workerReady = null; this.inFlight = 0;
    if (this.running) { this.running = false; cancelAnimationFrame(this.raf); await this.run(); }
    this.emit();
  }

  /** Start from a camera (a USB/HDMI capture camera, or the Mac's own). */
  async startCamera(deviceId = '') {
    this.stop();
    this.error = '';
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    } catch { this.error = 'Camera not available — allow camera access for this page'; this.emit(); throw new Error(this.error); }
    const v = this.ensureVideo();
    v.srcObject = this.stream; v.loop = false;
    await Promise.race([v.play().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    this.source = 'camera';
    await this.run();
  }

  /** Track people in a video file, looping on its own. */
  async startFile(url: string) {
    this.stop();
    this.error = '';
    const v = this.ensureVideo();
    v.srcObject = null; v.src = url; v.loop = true;
    // (play() can be left hanging when one video replaces another — don't wait for it forever.)
    await Promise.race([v.play().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    this.source = 'file';
    await this.run();
  }

  /** Track people in a piece's rehearsal video, kept in time with the piece as it plays (and when you scrub). */
  async startRehearsal(url: string, clock: () => { time: number; playing: boolean }) {
    this.stop();
    this.error = '';
    const v = this.ensureVideo();
    v.srcObject = null; v.loop = false;
    const ready = new Promise((r) => { v.onloadeddata = r; v.onerror = r; });
    v.src = url;
    this.clock = clock; this.rehearsalUrl = url;
    await ready;
    this.source = 'rehearsal';
    await this.run();
  }

  private ensureVideo() {
    if (!this.video) { this.video = document.createElement('video'); this.video.muted = true; this.video.playsInline = true; }
    if (!this.video.isConnected) this.park();
    return this.video;
  }

  /**
   * Keep the camera's video on the page (out of sight) when the Tracking screen isn't showing it — browsers pause
   * a video that's taken off the page, which would stop the tracking.
   */
  park() {
    const v = this.video; if (!v || typeof document === 'undefined') return;
    let lot = document.getElementById('lumen-video-park');
    if (!lot) { lot = document.createElement('div'); lot.id = 'lumen-video-park'; lot.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1'; document.body.appendChild(lot); }
    if (v.parentElement !== lot) { const playing = !v.paused; lot.appendChild(v); if (playing || this.source === 'camera' || this.source === 'file') v.play().catch(() => {}); }
  }

  /** The part of the picture worth searching: the calibrated stage, plus room above it for people's bodies. */
  private roi(): Box {
    if (!this.quad) return { x: 0, y: 0, w: 1, h: 1 };
    const xs = this.quad.map((p) => p[0]), ys = this.quad.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const padX = (x1 - x0) * 0.05, up = Math.max(0.12, (y1 - y0) * 0.6);
    // Below the front edge too: dancers right at the lip (or on an apron) stand past the calibrated corners.
    const x = Math.max(0, x0 - padX), y = Math.max(0, y0 - up), xe = Math.min(1, x1 + padX), ye = Math.min(1, y1 + 0.13);
    return { x, y, w: xe - x, h: ye - y };
  }

  private async run(): Promise<void> {
    try { await this.loadWorker(); } catch (e) {
      // The graphics card was too slow to start: run on the processor instead (for this session).
      if (e instanceof Error && e.message === 'GPU_SLOW') { this.gpuBlocked = true; this.worker?.terminate(); this.worker = null; this.workerReady = null; return this.run(); }
      this.error = 'Could not load the people tracker' + (e instanceof Error && e.message ? ` (${e.message})` : ''); this.stop(); this.emit(); return; }
    this.running = true; this.emit();
    clearInterval(this.watchdog);
    this.watchdog = window.setInterval(() => this.checkAlive(), 1000);
    // Screen frames stop whenever Kinelight's window is covered (another app full screen, another Space, behind a
    // window) — then a timer carries the tracking on, so it never stalls while you're looking at something else.
    this.stopPump?.();
    this.stopPump = onTick((t) => { if (this.running && t - this.lastRaf > 120) loop(t, false); });
    const loop = (now: number, viaRaf = true) => {
      if (!this.running) return;
      if (viaRaf) this.lastRaf = performance.now();
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame((t) => loop(t));
      const v = this.video;
      if (!v) return;
      // A live camera or a looping video should always be playing (moving it round the page can pause it).
      if ((this.source === 'camera' || this.source === 'file') && v.paused && v.readyState >= 2) v.play().catch(() => {});
      if (this.source === 'rehearsal' && this.clock) {
        const c = this.clock();
        if (Math.abs(v.currentTime - c.time) > 0.15) { try { v.currentTime = c.time; } catch { /* not ready */ } }
        if (c.playing && v.paused) v.play().catch(() => {});
        if (!c.playing && !v.paused) v.pause();
      }
      // Between camera results, keep people (and the lights on them) gliding where they're heading.
      // (Worked out every screen frame so they glide; the screens are told about 30 times a second.)
      if (this.tracks.length && !this.frozen) { this.present(now); if (now - this.lastNotify > 30) { this.lastNotify = now; this.emit(); } }
      // A paused video (or a scrub that's stopped) shows the same picture: once the whole stage has been searched a
      // couple of times on it, stop — everyone stays exactly where they are instead of jittering.
      if (this.source !== 'camera') {
        const key = `${v.currentTime.toFixed(3)}|${v.paused}`;
        if (key !== this.frameKey) { this.frameKey = key; this.sameFrames = 0; this.frozen = false; }
        if (v.paused && this.sameFrames > Math.max(2, this.stats.sweep + 3)) {
          if (!this.frozen) { this.frozen = true; for (const t of this.tracks) { t.vx = 0; t.vy = 0; } this.present(now); this.emit(); }
          return;
        }
      } else this.frozen = false;
      if (this.inFlight >= 2 || now - this.lastSent < 30 || v.readyState < 2 || !v.videoWidth) return;
      this.sameFrames++;
      this.lastSent = now; this.inFlight++;
      // RTMO looks at the whole stage in one stacked pass, which only needs a 1280-wide picture (quicker to grab
      // and hand over, especially from a 4K video); Classic's close-up tiles want more detail.
      const stack = this.engine === 'rtmo';
      const scale = Math.min(1, (stack ? 1280 : 1920) / v.videoWidth);
      createImageBitmap(v, { resizeWidth: Math.round(v.videoWidth * scale), resizeHeight: Math.round(v.videoHeight * scale) }).then((bitmap) => {
        if (!this.worker || !this.running) { bitmap.close(); this.inFlight = Math.max(0, this.inFlight - 1); return; }
        this.frameW = bitmap.width; this.frameH = bitmap.height;
        const roi = this.roi();
        const stacks = stack ? this.stacks(roi, this.model === 'best') : null;
        if (stacks) { this.stats.sweep = 1; this.tile = 0; }
        this.worker.postMessage({ type: 'frame', seq: ++this.seq, bitmap, roi, rects: stacks ? [] : this.searchAreas(roi, now), stacks, poses: this.poseRequests(now), masks: this.masks, maskInvert: this.maskInvert }, [bitmap]);
      }, () => { this.inFlight = Math.max(0, this.inFlight - 1); });
    };
    this.kick = () => loop(performance.now(), false);
    this.raf = requestAnimationFrame(loop);
  }

  /** Watchdog: frames went to the tracker and nothing has come back for a while — it's stuck, so restart it. */
  private checkAlive() {
    if (!this.running || this.replay || this.frozen || !this.worker || this.loading) return;
    const now = performance.now();
    const quiet = now - Math.max(this.lastResult, this.lastSent, this.restartedAt + 30000);
    if (this.inFlight > 0 && quiet > Math.max(8000, this.frameMs * 10)) this.recover('no answer from the tracker');
    // Hidden page with nothing in flight: nudge the loop (screen frames don't run in the background).
    else if (this.inFlight === 0 && typeof document !== 'undefined' && document.hidden) this.kick?.();
  }

  /**
   * The tracker stopped answering, or every frame is failing (the graphics card ran out of memory or was reset):
   * start it again. If the graphics card keeps failing, carry on with the processor for the rest of the session.
   */
  private recover(reason: string) {
    this.restarts++;
    this.restartedAt = performance.now();
    const toCpu = this.useGpu && !this.gpuBlocked && this.restarts >= 2;
    if (toCpu) this.gpuBlocked = true;
    console.warn('[Kinelight tracker] restarting —', reason, toCpu ? '(switching to the processor)' : '');
    this.error = `Tracker restarted${toCpu ? ' on the processor' : ''} — ${reason}`;
    this.errRun = 0;
    this.worker?.terminate(); this.worker = null; this.workerReady = null; this.inFlight = 0; this.backend = '';
    if (this.running) { this.running = false; cancelAnimationFrame(this.raf); void this.run(); }
    this.emit();
  }

  /**
   * RTMO, live: the stage cut into side-by-side strips (2 for a usual wide stage) that the tracker stacks into one
   * square picture — the whole stage in a single run of the model, every frame. The strips overlap by about a
   * dancer's width so anyone standing on a join is whole in one of them.
   */
  /**
   * What the model looks at in one frame: the whole stage as stacked strips — and, when detail matters (analysing a
   * rehearsal, or Best), a second stack over the back half of the stage, where dancers are smallest, seen closer up.
   */
  private stacks(roi: Box, detailed: boolean): Box[][] {
    const out = [this.strips(roi)];
    if (detailed) out.push(this.strips({ x: roi.x, y: roi.y, w: roi.w, h: roi.h * 0.55 }));
    return out;
  }
  private strips(roi: Box): Box[] {
    const W = this.frameW, H = this.frameH;
    const rw = roi.w * W, rh = roi.h * H;
    const n = Math.max(1, Math.min(3, Math.round(Math.sqrt(rw / Math.max(1, rh)))));
    if (n === 1) return [roi];
    const hs = this.tracks.filter((t) => t.id).map((t) => t.box.h * H).sort((a, b) => a - b);
    const typical = hs.length >= 3 ? hs[Math.floor(hs.length * 0.5)] : H * 0.18;
    const ov = Math.min(rw / n, Math.max(40, typical * 0.7));
    const sw = (rw + (n - 1) * ov) / n;
    return Array.from({ length: n }, (_, i) => ({ x: roi.x + (i * (sw - ov)) / W, y: roi.y, w: sw / W, h: roi.h }));
  }

  /**
   * Where to look this frame. The stage is cut into square tiles about twice a dancer's height (worked out from the
   * people being tracked — so far-away dancers are zoomed in on enough to be found) and a few tiles are searched
   * each frame in turn, sweeping the whole stage every few frames. Anyone being followed also gets a close look
   * every frame, so the lights on them stay quick.
   */
  private searchAreas(roi: Box, now: number, full = false): Box[] {
    const W = this.frameW, H = this.frameH;
    // RTMO takes in a bigger area at once (and every body in it), so its tiles are about four dancers tall.
    const rt = this.engine === 'rtmo';
    const k = rt ? (this.model !== 'lite' ? 3.6 : 4.5) : this.model !== 'lite' ? 1.8 : 2.4;
    const hs = this.tracks.filter((t) => t.id).map((t) => t.box.h * H).sort((a, b) => a - b);
    const typical = hs.length >= 3 ? hs[Math.floor(hs.length * 0.5)] : H * 0.18;
    const rx = roi.x * W, ry = roi.y * H, rw = roi.w * W, rh = roi.h * H;
    // Tile size where the tile's bottom edge is: people further back (higher in the picture) look smaller, so tiles
    // there are smaller (more zoomed in) and grow towards the front — from how tall people look at each depth.
    const fit = this.heightFit;
    // (With the camera worked out from the calibration, how tall a dancer looks at each depth is exact.)
    const cam = this.camera;
    const camH = (bottomPx: number) => { if (!cam || !this.h) return null; const fp = applyHomography(this.h, [0.5, bottomPx / H]); const a = apparentHeight(cam, fp[0], fp[1], this.personHeight); return a && a > 0 ? a * H : null; };
    const sizeAt = (bottomPx: number) => Math.max(rt ? 320 : 200, Math.min(Math.min(rw, rh * 1.6), k * (camH(bottomPx) ?? (fit ? Math.max(0.02, fit.a * (bottomPx / H) + fit.b) * H : typical))));
    const grid: Box[] = [];
    const row = (top: number, S: number) => {
      const th = Math.min(S, ry + rh - top), tw = Math.min(S, rw), step = tw * 0.72;
      const cols = rw <= tw ? 1 : Math.ceil((rw - tw) / step) + 1;
      for (let c = 0; c < cols; c++) grid.push({ x: (rx + (cols > 1 ? ((rw - tw) * c) / (cols - 1) : 0)) / W, y: top / H, w: tw / W, h: th / H });
    };
    for (let top = ry, guard = 0; top < ry + rh - 4 && guard < 12; guard++) {
      let S = sizeAt(top + typical * k); S = sizeAt(top + S);
      if (top + S > ry + rh) top = Math.max(ry, ry + rh - S);
      row(top, S);
      if (top + S >= ry + rh - 1) break;
      top += S * 0.72;
    }
    // A coarse pass too, for anyone big and close (or before the sizes are learnt).
    row(ry, Math.min(rh, rw));
    this.tile = typical * k;
    // Close looks round the people being followed.
    const focus: Box[] = [];
    for (const t of this.tracks) {
      if (!t.id || !this.priority.has(t.id)) continue;
      const b = this.predict(t, now), side = Math.max(t.box.h * H * 2, 200);
      const fw = Math.min(1, side / W), fh = Math.min(1, side / H);
      const f = { x: Math.max(0, Math.min(1 - fw, cx(b) - fw / 2)), y: Math.max(0, Math.min(1 - fh, cy(b) - fh / 2)), w: fw, h: fh };
      if (!focus.some((o) => overlap(o, f) > 0.4)) focus.push(f);
    }
    // RTMO: as many areas a frame as fit in about a quarter of a second — on a Mac's graphics card that's usually the
    // whole stage every frame, so everyone is seen every time.
    const perArea = this.stats.tiles ? this.stats.detectMs / this.stats.tiles : 400;
    const budget = rt ? Math.min(grid.length, Math.max(3, Math.floor(260 / Math.max(25, perArea)))) : Math.max(2, (this.model !== 'lite' ? 9 : 5) - Math.floor(focus.length / 2));
    const pick: Box[] = [];
    if (full) return grid; // analysing a rehearsal video: every area, every frame
    // Which areas: the ones not looked at for longest, but areas with someone moving in them count extra — dancers
    // standing on their spot hardly need looking at, so the ones travelling are seen more often.
    if (this.tileAge.length !== grid.length) this.tileAge = grid.map((_, i) => (grid.length - i) * 0.01);
    const movers = this.tracks.filter((t) => t.id && (this.travel(t.id) > 0.35 || Math.hypot(t.vx, t.vy) * 1000 > t.box.h * 0.5)).map((t) => this.predict(t, now));
    const score = grid.map((g, i) => this.tileAge[i] + 2 * movers.filter((b) => inside([[g.x, g.y], [g.x + g.w, g.y], [g.x + g.w, g.y + g.h], [g.x, g.y + g.h]], [cx(b), b.y + b.h])).length);
    const order = grid.map((_, i) => i).sort((a, b) => score[b] - score[a]).slice(0, Math.min(budget, grid.length));
    for (let i = 0; i < grid.length; i++) this.tileAge[i] += 1;
    for (const i of order) { pick.push(grid[i]); this.tileAge[i] = 0; }
    this.sweep = (this.sweep + pick.length) % grid.length;
    this.stats.sweep = Math.ceil(grid.length / Math.max(1, budget));
    return [...pick, ...focus.slice(0, rt ? 3 : 8)];
  }

  /** Whose body to read this frame: everyone being followed, plus a few others in turn. */
  private poseRequests(now: number) {
    if (this.engine === 'rtmo') return []; // RTMO already reads everyone's body
    const conf = this.tracks.filter((t) => t.id && t.misses === 0);
    const want = conf.filter((t) => this.priority.has(t.id));
    const rest = conf.filter((t) => !this.priority.has(t.id)).sort((a, b) => (a.pose?.at ?? 0) - (b.pose?.at ?? 0));
    const extra = this.model !== 'lite' ? 4 : 2;
    this.rr++;
    return [...want, ...rest.slice(0, extra)].map((t) => ({ id: t.id, box: this.predict(t, now) }));
  }

  private predict(t: Track, now: number): Box {
    if (this.frozen) return t.box;
    const dt = Math.min(500, Math.max(0, now - t.lastSeen));
    // Someone standing still (moving less than a third of their height a second) isn't extrapolated at all — tiny
    // made-up "velocities" from detection noise were making still people drift and snap back.
    if (Math.hypot(t.vx, t.vy) * 1000 < t.box.h * 0.33) return t.box;
    return { ...t.box, x: t.box.x + t.vx * dt, y: t.box.y + t.vy * dt };
  }

  private onResult(r: WorkerResult, at?: number) {
    this.inFlight = Math.max(0, this.inFlight - 1);
    if (r.skipped) return; // a newer frame went instead
    if (at == null && (!this.running || this.frozen)) return; // paused: a late result mustn't move anyone
    const now = at ?? performance.now();
    if (this.lastResult) this.frameMs = this.frameMs * 0.8 + Math.min(3000, now - this.lastResult) * 0.2;
    this.lastResult = now;
    if (r.error && !r.dets.length) {
      if (r.error === 'not loaded') this.error = 'Tracker still loading…';
      else if (at == null) {
        // Every frame failing (it used to fail silently, and tracking just stopped): restart after a few.
        this.errRun++;
        if (this.errRun === 1) console.warn('[Kinelight tracker] frame failed —', r.error);
        if (this.errRun >= 4) { this.recover(r.error.length > 80 ? r.error.slice(0, 80) + '…' : r.error); return; }
      }
    } else {
      this.errRun = 0;
      if (this.restarts && now - this.restartedAt > 60000) this.restarts = 0; // a minute fine since: start counting again
      if (this.error === 'Tracker still loading…' || (this.error.startsWith('Tracker restarted') && now - this.restartedAt > 10000)) this.error = '';
    }
    if (r.backend) this.backend = r.backend;
    this.stats = { ...this.stats, tiles: r.tiles || 0, detectMs: Math.round(r.detectMs || 0), poseMs: Math.round(r.poseMs || 0), found: r.dets.length };
    // Only people standing on (or right at the edge of) the calibrated stage — not the audience or the set.
    // Nobody standing in a masked-out area (their feet, or the middle of them).
    let dets = r.dets.filter((d) => d.h > 0.025 && !this.ignored([cx(d), d.y + d.h]) && (this.maskInvert || !this.ignored([cx(d), cy(d)])));
    if (this.quad) {
      // A little room all round, and more at the front (the lip, an apron, the front row).
      const grown = this.grownQuad(1.1, 0.12);
      dets = dets.filter((d) => inside(grown, [cx(d), d.y + d.h]));
    }
    this.stats.onStage = dets.length;
    this.stats.hi = dets.filter((d) => d.score >= this.minScore).length;
    this.associate(dets, now, r.scanned || []);
    // Body poses that came back.
    for (const p of r.poses) {
      const t = this.tracks.find((x) => x.id === p.id);
      if (!t) continue;
      const b = t.box;
      t.pose = { at: now, rel: p.lm.map(([u, v, vis]) => ({ u: (u - b.x) / b.w, v: (v - b.y) / b.h, vis })) };
    }
    this.frames = [...this.frames.filter((t) => now - t < 1000), now];
    this.fps = this.frames.length;
    this.learnHeights();
    this.present(now);
    this.updateGroups();
    this.emit();
  }

  /** Is the bottom of this box covered by someone standing in front (lower in the picture)? */
  private covered(b: Box, others: Box[]) {
    const bottom = b.y + b.h;
    return others.some((o) => o !== b && o.y + o.h > bottom + b.h * 0.08 && o.y < bottom - b.h * 0.05 && Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x) > b.w * 0.35);
  }

  private learnHeights() {
    const boxes = this.tracks.filter((t) => t.id && !t.misses).map((t) => t.box);
    let pts = boxes.filter((b) => !this.covered(b, boxes) && b.y > 0.005 && b.y + b.h < 0.995).map((b) => [b.y + b.h, b.h]);
    // Leave out half-seen boxes (much shorter than everyone else).
    const med = [...pts].sort((x, y) => x[1] - y[1])[Math.floor(pts.length / 2)]?.[1] || 0;
    pts = pts.filter((p) => p[1] > med * 0.55);
    if (pts.length < 8) return;
    const vs = pts.map((p) => p[0]).sort((x, y) => x - y);
    if (vs[Math.floor(vs.length * 0.9)] - vs[Math.floor(vs.length * 0.1)] < 0.06) return; // everyone at one depth — nothing to learn
    const fit = (q: number[][]) => {
      const n = q.length, mx = q.reduce((s, p) => s + p[0], 0) / n, my = q.reduce((s, p) => s + p[1], 0) / n;
      const sxx = q.reduce((s, p) => s + (p[0] - mx) ** 2, 0), sxy = q.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0);
      const a = Math.max(0, Math.min(0.6, sxx > 1e-4 ? sxy / sxx : 0));
      return { a, b: my - a * mx };
    };
    // Fit, drop the worst-fitting third, fit again.
    let f = fit(pts);
    const res = pts.map((p) => Math.abs(p[1] - (f.a * p[0] + f.b))).sort((x, y) => x - y), cut = res[Math.floor(res.length * 0.67)];
    f = fit(pts.filter((p) => Math.abs(p[1] - (f.a * p[0] + f.b)) <= cut));
    const { a, b } = f;
    this.heightFit = this.heightFit ? { a: this.heightFit.a * 0.85 + a * 0.15, b: this.heightFit.b * 0.85 + b * 0.15 } : { a, b };
  }

  /**
   * Where a sighting stands on the floor: from their ankles when the skeleton shows them; if their feet are hidden
   * behind someone in front, from their head and the camera (how tall they'd look standing where); else the bottom
   * of their box.
   */
  private detFloor(d: Det, all: Det[]): Pt | null {
    if (!this.h) return null;
    const lm = d.lm;
    const ank = lm ? [lm[27], lm[28]].filter((l) => l && l[2] > 0.5) : [];
    if (ank.length) return applyHomography(this.h, [ank.reduce((s, l) => s + l[0], 0) / ank.length, Math.max(...ank.map((l) => l[1]))]);
    const cam = this.camera;
    if (cam && this.covered(d, all)) {
      const nose = lm && lm[0] && lm[0][2] > 0.4 ? lm[0] : null;
      const fl = nose ? floorFromHead(cam, this.h, nose[0], nose[1], this.personHeight * 0.93) : floorFromHead(cam, this.h, cx(d), d.y, this.personHeight);
      if (fl) {
        // Sanity: a dancer hidden behind someone is on the stage, and no nearer the front than the bottom of what
        // can be seen of them (a bad estimate from a bent or turned head was throwing people metres off).
        const bb = applyHomography(this.h, [cx(d), d.y + d.h]), sb = this.stageBox;
        let x = fl[0], z = Math.min(fl[1], bb[1]);
        if (sb) { x = Math.max(sb.x0 - 0.5, Math.min(sb.x1 + 0.5, x)); z = Math.max(sb.z0 - 0.5, Math.min(sb.z1 + 0.3, z)); }
        // Never more than a couple of metres behind where the visible part of them stands.
        z = Math.max(z, bb[1] - 2.5);
        d.feetHidden = true; return [x, z];
      }
    }
    return applyHomography(this.h, [cx(d), d.y + d.h]);
  }

  /** A track's floor position now (predicted from its speed). */
  private floorAt(t: Track, now: number) {
    const f = t.floor; if (!f) return null;
    const dt = this.frozen ? 0 : Math.min(0.6, Math.max(0, (now - f.at) / 1000));
    return { x: f.x + f.vx * dt, z: f.z + f.vz * dt };
  }

  private associate(dets: Det[], now: number, scanned: Box[]) {
    for (const d of dets) d.fl = this.detFloor(d, dets);
    const hi = dets.filter((d) => d.score >= this.minScore), lo = dets.filter((d) => d.score < this.minScore && d.score >= 0.15);
    const cost = (t: Track, d: Det) => {
      // On a calibrated stage, matching is done on the floor, in metres: someone can only have moved as far as a
      // dancer can run in the time since they were last seen (perspective no longer confuses near and far).
      const tf = this.floorAt(t, now);
      if (tf && d.fl) {
        const p = this.predict(t, now), hr = d.h / p.h;
        if (hr < 0.45 || hr > 2.2) return 9;
        const dist = Math.hypot(tf.x - d.fl[0], tf.z - d.fl[1]);
        const gate = TUNE.gateBase + TUNE.topSpeed * Math.min(1.5, (now - t.lastSeen) / 1000); // ≈ top speed, plus slack
        if (dist > gate) return 9;
        return TUNE.wDist * (dist / gate) + TUNE.wBox * (1 - overlap(p, d)) + TUNE.wSig * sigDist(t.sig, d.sig);
      }
      const p = this.predict(t, now);
      const hr = d.h / p.h;
      if (hr < 0.55 || hr > 1.8) return 9;
      const o = overlap(p, d), dc = Math.hypot(cx(p) - cx(d), cy(p) - cy(d)) / Math.max(p.h, d.h);
      // How far someone can have gone grows the longer they've been out of sight.
      const reach = 0.9 + Math.min(1.5, (now - t.lastSeen) / 1000);  // ~1.5 body-heights a second at most
      if (dc > reach && o < 0.05) return 9;
      return 0.45 * (1 - o) + 0.4 * Math.min(1, dc / reach) + 0.15 * sigDist(t.sig, d.sig);
    };
    const pen = (t: Track) => (t.dupAt ? TUNE.dupPenalty : 0);
    const match = (tracks: Track[], ds: Det[], limit: number) => {
      const a = assign(tracks.map((t) => ds.map((d) => cost(t, d) + pen(t))));
      const pairs: [Track, Det][] = [];
      a.forEach((j, i) => { if (j >= 0 && cost(tracks[i], ds[j]) + pen(tracks[i]) < limit) pairs.push([tracks[i], ds[j]]); });
      return pairs;
    };
    // 1. Everyone we know about against the confident detections — confirmed people first.
    const confirmed = this.tracks.filter((t) => t.id), tentative = this.tracks.filter((t) => !t.id);
    // Known people are matched against every sighting (even a doubtful one) — Confidence only decides when to start
    // tracking someone NEW. (High Confidence used to make known dancers drop out and come back as new numbers.)
    const all = [...hi, ...lo];
    const p1 = match(confirmed, all, TUNE.matchLimit);
    const usedD = new Set(p1.map((p) => p[1]));
    const p2 = match(tentative, hi.filter((d) => !usedD.has(d)), 0.7);
    p2.forEach((p) => usedD.add(p[1]));
    // 2. People not found yet against the less certain detections (someone half hidden).
    const matchedT = new Set([...p1, ...p2].map((p) => p[0]));
    const p3 = match(confirmed.filter((t) => !matchedT.has(t)), lo.filter((d) => !usedD.has(d)), 0.6);
    const base = 1 - this.smoothing * 0.75;
    for (const [t, d] of [...p1, ...p2, ...p3]) {
      matchedT.add(t);
      const p = this.predict(t, now), dt = Math.max(16, now - t.lastSeen);
      // Small differences are mostly the detector disagreeing with itself (different tiles see a person slightly
      // differently), so they're damped hard; real movement (a bigger shift) goes straight through.
      const shiftH = Math.hypot(cx(d) - cx(p), (d.y + d.h) - (p.y + p.h)) / Math.max(p.h, 1e-3);
      const a = base * Math.max(0.18, Math.min(1, shiftH / 0.15));
      const as = a * 0.5; // size changes slower still
      const nb: Box = { x: p.x + (d.x - p.x) * a, y: p.y + (d.y - p.y) * a, w: p.w + (d.w - p.w) * as, h: p.h + (d.h - p.h) * as };
      const vx = (cx(nb) - cx(t.box)) / dt, vy = (cy(nb) - cy(t.box)) / dt;
      t.vx = t.hits > 1 ? t.vx * 0.6 + vx * 0.4 : vx * 0.5; t.vy = t.hits > 1 ? t.vy * 0.6 + vy * 0.4 : vy * 0.5;
      // Floor position and speed (an α-β filter: smooth, but keeps up with someone running).
      if (d.fl) {
        const tf = this.floorAt(t, now), fdt = t.floor ? Math.max(0.02, (now - t.floor.at) / 1000) : 0;
        if (!t.floor || !tf) t.floor = { x: d.fl[0], z: d.fl[1], vx: 0, vz: 0, at: now };
        else {
          const rx = d.fl[0] - tf.x, rz = d.fl[1] - tf.z, res = Math.hypot(rx, rz);
          // A sudden leap (the feet estimate switching between their ankles and their head, a stray leg from the dancer
          // next to them) is only half believed — unless it keeps saying the same for a few frames (they really moved).
          t.jumpy = res > TUNE.jumpLimit ? (t.jumpy || 0) + 1 : 0;
          const al = t.jumpy && t.jumpy < 3 ? 0.12 : 0.35 + 0.5 * (1 - this.smoothing / 0.9) * 0.6 + Math.min(0.3, res * 0.25), be = t.jumpy && t.jumpy < 3 ? 0.02 : 0.12;
          let vx = t.floor.vx + (be * rx) / fdt, vz = t.floor.vz + (be * rz) / fdt; const sp = Math.hypot(vx, vz); if (sp > 6) { vx *= 6 / sp; vz *= 6 / sp; }
          t.floor = { x: tf.x + al * rx, z: tf.z + al * rz, vx, vz, at: now };
        }
      }
      t.box = nb; t.hits++; t.misses = 0; t.lastSeen = now; t.score = d.score;
      if (t.id && t.floor) this.lastFloor.set(t.id, { x: t.floor.x, z: t.floor.z, at: now });
      if (d.lm) {
        const rel = d.lm.map(([u, v, vis]) => ({ u: (u - nb.x) / nb.w, v: (v - nb.y) / nb.h, vis }));
        // The skeleton is eased the same way: steady when they're still, quick when arms really move.
        const old = t.pose && now - t.pose.at < 1500 ? t.pose.rel : null;
        const b = Math.max(0.3, Math.min(1, base * 1.2));
        t.pose = { at: now, rel: old && old.length === rel.length ? rel.map((q, i) => { const o = old[i], m = Math.hypot(q.u - o.u, q.v - o.v); const k = m > 0.12 ? 1 : b * Math.max(0.35, m / 0.12); return { u: o.u + (q.u - o.u) * k, v: o.v + (q.v - o.v) * k, vis: q.vis }; }) : rel };
      }
      if (d.sig) t.sig = t.sig && t.sig.length === d.sig.length ? t.sig.map((x, i) => x * 0.85 + d.sig![i] * 0.15) : d.sig;
      t.occluded = false;
      // A hidden "copy" that has a sighting of its own again (nobody else matched on top of it) is a person: back.
      if (t.dupAt && ![...p1, ...p2, ...p3].some(([o, od]) => o !== t && overlap(od, d) > 0.5)) t.dupAt = undefined;
      // A new person needs a few sightings over a moment before they get a number (stray detections never do); someone
      // reappearing where a number was just lost gets it straight back.
      if (!t.id && t.hits >= TUNE.confirmHits && (now - (t.bornAt ?? now) >= TUNE.confirmMs || this.relinkFor(t, now, this.cast ? new Set(this.missing().map((m) => m.id)) : null))) this.confirm(t, now);
    }
    this.checkAgainstRehearsal(now);
    // 3. Not found — but only counts if their part of the stage was searched this frame (the sweep moves on).
    //    Confirmed people are held (hidden behind someone) for a while, then remembered.
    const keep: Track[] = [];
    const masked = (b: Box) => this.ignored([cx(b), b.y + b.h]);
    for (const t of this.tracks) {
      if (masked(t.box)) { if (TUNE.debug && t.id) DROPS.push({ id: t.id, at: now, why: 'masked', box: t.box }); continue; } // standing in a masked-out area: not tracked
      // A "copy" that never got a sighting of its own goes after a couple of seconds (its number can come back).
      if (t.dupAt && now - t.dupAt > TUNE.dupHold) { this.lost.push({ ...t, dupAt: undefined, lostAt: now }); continue; }
      if (matchedT.has(t)) { keep.push(t); continue; }
      const b = this.predict(t, now);
      const looked = scanned.some((a) => b.x >= a.x - 0.002 && b.x + b.w <= a.x + a.w + 0.002 && b.y >= a.y - 0.004 && b.y + b.h <= a.y + a.h + 0.004);
      if (looked) t.misses++;
      // One full sweep of the stage takes this long:
      const sweepMs = Math.max(1, this.stats.sweep) * this.frameMs;
      if (!t.id) { if (t.misses < TUNE.tentMisses && now - t.lastSeen < Math.max(2500, sweepMs * 2.5)) keep.push(t); continue; }
      // Gone behind someone: another dancer (nearer the camera — feet lower in the picture) is standing where they
      // are. They're held where they were heading, for up to 4 s, until they step out again.
      const occ = this.tracks.some((o) => o !== t && matchedT.has(o) && o.box.y + o.box.h > b.y + b.h + b.h * TUNE.frontBy && overlapOf(b, o.box) > TUNE.occCover);
      if (occ) t.occluded = true;
      if (now - t.lastSeen < (t.occluded ? TUNE.holdHidden : Math.max(TUNE.hold, sweepMs * 1.5)) || (t.misses < 2 && now - t.lastSeen < Math.max(5000, sweepMs * 3))) { keep.push(t); continue; }
      this.lost.push({ ...t, lostAt: now });
      if (TUNE.debug) DROPS.push({ id: t.id, at: now, why: 'lost', box: t.box, misses: t.misses, occ: !!t.occluded });
      const w = this.wardrobe.get(t.id); if (w) w.side = cx(t.box) < 0.2 ? 'left' : cx(t.box) > 0.8 ? 'right' : 'mid';
    }
    this.lost = this.lost.filter((t) => now - t.lostAt < 4000);
    // Forget clothes seen only briefly (a passing mis-detection), once they've been gone a while.
    for (const [id, w] of this.wardrobe) if (w.n < 40 && now - w.lastAt > 30000 && !this.tracks.some((t) => t.id === id)) this.wardrobe.delete(id);
    // 4. Confident detections nobody matched are someone new (once seen twice) — unless it's just part of someone
    //    already tracked (their top half, an arm): same head height, inside their box, shorter.
    for (const d of hi) {
      if (usedD.has(d)) continue;
      // (Two dancers at the same depth can't be more than half inside each other — that's the same person.)
      // (Someone half behind another dancer has their feet higher up the picture — that's a second person, not part
      // of the first, so overlapping only counts when they stand at the same depth.)
      if (keep.some((t) => { const b = this.predict(t, now); const behind = b.y + b.h - (d.y + d.h) > Math.max(b.h, d.h) * TUNE.behind; return (overlap(b, d) > TUNE.dupOverlap && !behind) || partOf(d, b) || (contained(b, d) > 0.5 && !behind); })) continue;
      const nt: Track = { id: 0, bornAt: now, box: { x: d.x, y: d.y, w: d.w, h: d.h }, vx: 0, vy: 0, hits: 1, misses: 0, lastSeen: now, score: d.score, sig: d.sig, ...(d.fl ? { floor: { x: d.fl[0], z: d.fl[1], vx: 0, vz: 0, at: now } } : {}), pose: d.lm ? { at: now, rel: d.lm.map(([u, v, vis]) => ({ u: (u - d.x) / d.w, v: (v - d.y) / d.h, vis })) } : null };
      keep.push(nt);
    }
    // Newer tracks that turn out to be part of someone else (same head, inside their box) are dropped.
    // Two numbers on one body (same box, same height, feet on the same line — someone behind would have their feet
    // higher up the picture): keep the longer-standing one.
    // (Strict: dancers shoulder to shoulder in a crowd overlap a lot too — only near-identical boxes, centred on each
    // other, are one person tracked twice. A looser test was merging real neighbours and renumbering them.)
    // (And only between two people both seen this frame: someone held behind a neighbour sits right on top of them
    // — that's a hidden dancer, not a copy.)
    const sameBody = (a: Track, b: Track) => {
      const A0 = this.predict(a, now), B0 = this.predict(b, now);
      // One held and sitting exactly on someone seen — same size, feet on the same line: a stale copy, not a hidden
      // dancer (a hidden dancer is BEHIND someone: their feet higher up the picture).
      if (TUNE.mergeSeenOnly && (a.misses > 0 || b.misses > 0)) return overlap(A0, B0) > TUNE.staleIoU && Math.abs(A0.y + A0.h - (B0.y + B0.h)) < Math.max(A0.h, B0.h) * TUNE.staleFeet && A0.h / B0.h > 0.8 && A0.h / B0.h < 1.25;
      const A = A0, B = B0; const r = A.h / B.h; return (overlap(A, B) > TUNE.sameIoU || contained(A, B) > TUNE.sameContained) && Math.abs(cx(A) - cx(B)) < Math.min(A.w, B.w) * TUNE.sameCentre && r > 0.75 && r < 1.33 && Math.abs(A.y + A.h - (B.y + B.h)) < Math.max(A.h, B.h) * 0.08; };
    const older = (o: Track, t: Track) => (o.id && t.id ? o.id < t.id : !!o.id || o.hits > t.hits);
    const before = this.tracks;
    this.tracks = keep.filter((t) => {
      const o = keep.find((o) => o !== t && !o.dupAt && older(o, t) && (sameBody(o, t) || (t.hits <= 6 && partOf(t.box, o.box))));
      if (!o) return true;
      if (TUNE.debug && t.id) DROPS.push({ id: t.id, at: now, why: sameBody(o, t) ? 'same-as' : 'part-of', other: o.id, box: t.box });
      // A numbered person who looks like a copy is hidden, not deleted: a real dancer who steps clear of their neighbour
      // keeps their number. (Deleting them renumbered dancers in every tight crowd.) Unnumbered ones just go.
      if (TUNE.dupKeep && t.id) { if (!t.dupAt) t.dupAt = now; return true; }
      return false;
    });
    // A number that's just gone (a duplicate merged away, someone dropped) isn't handed to somebody else for a few
    // seconds — otherwise it pops up on a different dancer across the stage.
    const still = new Set(this.tracks.map((t) => t.id));
    for (const t of before) if (t.id && !still.has(t.id) && !this.lost.some((l) => l.id === t.id)) this.retired.set(t.id, { at: now, box: t.box, floor: t.floor });
    for (const [id, r] of this.retired) if (now - r.at > 6000) this.retired.delete(id);
  }

  /** Give a newly confirmed person a number — their old one if they look like someone who just went out of view. */
  /** A number lost a moment ago (≤ a few seconds) right where this new sighting is — it's that person back. */
  private relinkFor(t: Track, now: number, free: Set<number> | null) {
    let best: { id: number } | null = null, bs = Infinity;
    const recentlyGone = [...this.lost, ...[...this.retired.entries()].map(([id, r]) => ({ id, box: r.box, floor: r.floor, lostAt: r.at }))];
    for (const l of recentlyGone) {
      if (this.tracks.some((x) => x.id === l.id)) continue;
      if (free && !free.has(l.id)) continue;
      const gone = (now - l.lostAt) / 1000;
      if (gone > TUNE.relinkSecs) continue;
      const dm = l.floor && t.floor ? Math.hypot(l.floor.x - t.floor.x, l.floor.z - t.floor.z) : null;
      const d = dm != null ? dm / (0.8 + gone * 1.5) : Math.hypot(cx(l.box) - cx(t.box), (l.box.y + l.box.h) - (t.box.y + t.box.h)) / Math.max(l.box.h, t.box.h) / (1 + gone * 0.8);
      if (d > 1) continue;
      if (d < bs) { bs = d; best = l; }
    }
    return best;
  }

  private confirm(t: Track, now: number) {
    // A fixed cast: only numbers 1…cast that aren't on stage are available. None free → this is a duplicate or a
    // mistake (not a new dancer), so it stays unnumbered and fades away.
    const free = this.cast ? new Set(this.missing().map((m) => m.id)) : null;
    if (free && !free.size) return;
    // Only continuity: someone lost a moment ago (≤ 4 s), right where this person has appeared, keeps their number.
    // (No remembering people by their clothes or from the rehearsal — that gave wrong numbers.)
    const best = this.relinkFor(t, now, free);
    // The analysed rehearsal: whoever stood right here at this moment of the piece — if that's clear (nobody else
    // close), and their number isn't on stage already.
    const prior = !best && t.floor ? this.priorNow() : [];
    const onIds = new Set(this.tracks.filter((x) => x.id).map((x) => x.id));
    const near = prior.filter((q) => !onIds.has(q.id) && (!free || free.has(q.id))).map((q) => ({ id: q.id, d: Math.hypot(q.x - t.floor!.x, q.z - t.floor!.z) })).sort((a, b) => a.d - b.d);
    const fromRehearsal = near[0] && near[0].d < 0.9 && (!near[1] || near[1].d - near[0].d > 0.2) ? near[0].id : null;
    if (best) { const id = best.id; t.id = id; this.lost = this.lost.filter((l) => l.id !== id); this.retired.delete(id); }
    else if (fromRehearsal != null) { t.id = fromRehearsal; this.lost = this.lost.filter((l) => l.id !== t.id); this.retired.delete(t.id); this.nextId = Math.max(this.nextId, t.id + 1); }
    else if (free) {
      // The free number last seen nearest to here (or the lowest, if nobody's been placed yet).
      const ids = [...free].sort((a, b) => a - b);
      // A number seen nearby in the last few seconds, else the lowest free one.
      const recent = (id: number) => { const l = this.lastFloor.get(id); return l && now - l.at < 6000 ? l : null; };
      const last = t.floor ? ids.map((id) => ({ id, d: recent(id) ? Math.hypot(recent(id)!.x - t.floor!.x, recent(id)!.z - t.floor!.z) : 50 })).sort((a, b) => a.d - b.d)[0] : null;
      t.id = last && last.d < 2 ? last.id : ids[0];
      this.lost = this.lost.filter((l) => l.id !== t.id);
    } else {
      // The lowest number nobody has (or had in the last few seconds, or is being followed) — numbers stay small.
      const taken = new Set([...this.tracks.map((x) => x.id), ...this.lost.map((x) => x.id), ...this.retired.keys(), ...this.priority, ...this.names.keys()]);
      let id = 1; while (taken.has(id)) id++;
      t.id = id; this.nextId = Math.max(this.nextId, id + 1);
    }
  }

  /** Learn what someone's wearing (a running average of their colours, while clearly seen and not overlapping). */
  private learnWardrobe(t: Track, sig: Float32Array, now: number) {
    // Skip while they overlap someone (the colours would mix).
    if (this.tracks.some((o) => o !== t && o.id && overlap(o.box, t.box) > 0.15)) return;
    const w = this.wardrobe.get(t.id);
    if (!w || w.sig.length !== sig.length) { this.wardrobe.set(t.id, { sig: Float32Array.from(sig), n: 1, lastAt: now, side: 'mid' }); return; }
    const k = 1 / Math.min(w.n + 1, 40);
    for (let i = 0; i < sig.length; i++) w.sig[i] += (sig[i] - w.sig[i]) * k;
    w.n++; w.lastAt = now;
  }

  /**
   * Someone new on stage — is it someone seen before (by what they're wearing)? Only if one remembered person
   * clearly matches and nobody else comes close (in matching costumes this is a guess, so it's left alone).
   */
  private recognise(t: Track): number | null {
    if (!t.sig) return null;
    const enter = cx(t.box) < 0.2 ? 'left' : cx(t.box) > 0.8 ? 'right' : 'mid';
    const cands = [...this.wardrobe.entries()].filter(([id, w]) => w.n >= 5 && !this.tracks.some((x) => x.id === id) && !this.lost.some((l) => l.id === id))
      .map(([id, w]) => ({ id, d: sigDist(w.sig, t.sig) - (w.side !== 'mid' && w.side === enter ? 0.02 : 0) }))
      .sort((a, b) => a.d - b.d);
    if (!cands.length || cands[0].d > 0.2) return null;
    if (cands[1] && cands[1].d - cands[0].d < 0.05) return null;
    return cands[0].id;
  }

  /** How many people's clothes are remembered, and whether costumes are too alike to tell people apart by them. */
  wardrobeInfo() {
    const ws = [...this.wardrobe.values()].filter((w) => w.n >= 5);
    let close = 0, pairs = 0;
    for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) { pairs++; if (sigDist(ws[i].sig, ws[j].sig) < 0.15) close++; }
    return { count: ws.length, alike: pairs > 0 && close / pairs > 0.5 };
  }

  /** The main colour of someone's top, middle and legs (for showing what Kinelight remembers). */
  outfit(id: number): string[] {
    const w = this.wardrobe.get(id); if (!w) return [];
    return [0, 16, 32].map((o) => {
      let bi = 0; for (let i = 1; i < 16; i++) if (w.sig[o + i] > w.sig[o + bi]) bi = i;
      return bi < 12 ? `hsl(${bi * 30 + 15}, 75%, 50%)` : `hsl(0, 0%, ${[8, 35, 62, 90][bi - 12]}%)`;
    });
  }

  /**
   * Is this point at the edge of the tracking area — within a step of the stage's sides / back / front on the floor,
   * or close to the edge of the calibrated area or of an "only track inside" area in the picture?
   */
  /** The calibrated stage area in the picture, grown a little all round (more at the front: the lip, an apron). */
  private grownQuad(side: number, front: number): Pt[] {
    const q = this.quad!; const mid: Pt = [q.reduce((s, p) => s + p[0], 0) / 4, q.reduce((s, p) => s + p[1], 0) / 4];
    return q.map(([x, y]) => [mid[0] + (x - mid[0]) * side, y > mid[1] ? y + front : mid[1] + (y - mid[1]) * (1 + (side - 1) * 1.2)] as Pt);
  }
  private nearEdge(u: number, v: number, floor: { x: number; z: number } | null, vel?: { vx: number; vz: number }) {
    const sb = this.stageBox;
    if (sb && floor) {
      // The wings and the front: a step from the edge. The back only if heading upstage — the back row is often
      // hidden for a moment behind the dancers in front, and they haven't left.
      if (Math.min(floor.x - sb.x0, sb.x1 - floor.x) < 0.9 || sb.z1 - floor.z < 0.5) return true;
      if (floor.z - sb.z0 < 0.6 && (vel?.vz ?? 0) < -0.2) return true;
      return false;
    }
    const near = (poly: Pt[]) => poly.some((a, i) => segDist([u, v], a, poly[(i + 1) % poly.length]) < 0.035);
    if (this.quad && near(this.quad)) return true;
    if (this.maskInvert && this.masks.length) { const m = this.masks.find((q) => inside(q, [u, v])); if (!m || near(m)) return true; }
    return false;
  }

  /** Turn tracks into people (with body parts and stage positions), gliding along between camera results. */
  private present(now: number) {
    this.lastEmitAt = this.lastEmit || now;
    this.lastEmit = now;
    const fresh = this.frozen ? Infinity : Math.max(this.model !== 'lite' ? 1200 : 1600, Math.max(1, this.stats.sweep) * this.frameMs * 2.2);
    const people0 = this.tracks.filter((t) => t.id).map((t) => {
      const held = t.misses > 0;
      const box = this.predict(t, Math.min(now, t.lastSeen + (held ? 900 : 350)));
      const pose = t.pose && now - t.pose.at < fresh ? t.pose.rel.map((q) => ({ u: box.x + q.u * box.w, v: box.y + q.v * box.h, vis: q.vis })) : [];
      const fromBox: Record<BodyPart, P2> = {
        head: { u: box.x + box.w / 2, v: box.y + box.h * 0.07, vis: 0.4 },
        body: { u: box.x + box.w / 2, v: box.y + box.h * 0.32, vis: 0.6 },
        leftHand: { u: box.x + box.w * 0.85, v: box.y + box.h * 0.45, vis: 0 },
        rightHand: { u: box.x + box.w * 0.15, v: box.y + box.h * 0.45, vis: 0 },
        feet: { u: box.x + box.w / 2, v: box.y + box.h, vis: 0.6 },
      };
      const parts = { ...fromBox };
      if (pose.length) {
        const avg = (ix: number[]): P2 | null => {
          const ok = ix.map((i) => pose[i]).filter((l) => l.vis >= 0.35);
          return ok.length ? { u: ok.reduce((s, l) => s + l.u, 0) / ok.length, v: ok.reduce((s, l) => s + l.v, 0) / ok.length, vis: Math.max(...ok.map((l) => l.vis)) } : null;
        };
        parts.head = pose[0].vis >= 0.35 ? pose[0] : avg([2, 5, 7, 8]) || parts.head;
        parts.body = avg([11, 12]) && avg([23, 24]) ? { u: (avg([11, 12])!.u + avg([23, 24])!.u) / 2, v: avg([11, 12])!.v * 0.7 + avg([23, 24])!.v * 0.3, vis: 0.9 } : parts.body;
        parts.leftHand = avg([15, 17, 19]) || parts.leftHand;
        parts.rightHand = avg([16, 18, 20]) || parts.rightHand;
        const feet = [27, 28, 31, 32].map((i) => pose[i]).filter((l) => l.vis > 0.3);
        if (feet.length) parts.feet = { u: feet.reduce((s, l) => s + l.u, 0) / feet.length, v: Math.max(...feet.map((l) => l.v)), vis: 0.9 };
      }
      // On a calibrated stage, where they stand comes from the floor tracking (metres, smoothed, with speed).
      let feetHiddenNow = false;
      const ff = this.floorAt(t, now);
      if (ff) { const im = this.toImage(ff.x, ff.z); if (im) { parts.feet = { u: im[0], v: im[1], vis: parts.feet.vis }; feetHiddenNow = im[1] > box.y + box.h + box.h * 0.04; } }
      // Fading: someone who's left the stage area (or the tracked area) or not been seen for a moment fades out.
      // Off stage: past the stage's edge by more than a little (dancers right at the lip or the wing line are on it —
      // calibration clicks are never exact to the centimetre).
      const out = (this.quad && !inside(this.grownQuad(EDGE_SIDE, EDGE_FRONT), [parts.feet.u, parts.feet.v])) || this.ignored([parts.feet.u, parts.feet.v]);
      // Walked off: lost while at the edge of the tracking area (or heading out of it) — gone at once, not held.
      if (!held) { if (out) this.exited.set(t.id, now); else this.exited.delete(t.id); }
      else if (out || this.nearEdge(parts.feet.u, parts.feet.v, ff, t.floor || undefined)) this.exited.set(t.id, now);
      const leaving = held && this.exited.has(t.id);
      const gone = held ? Math.max(0, (now - t.lastSeen) / (t.occluded ? TUNE.holdHidden : 1200)) : 0;
      const fadeTo = out || leaving || t.dupAt ? 0 : 1 - Math.min(1, gone);
      const prev = this.fades.get(t.id) ?? 1;
      const fade = this.frozen ? prev : prev + (fadeTo - prev) * Math.min(1, (now - this.lastEmitAt) / (fadeTo === 0 ? 120 : 350));
      this.fades.set(t.id, fade);
      return { id: t.id, color: personColor(t.id), name: this.names.get(t.id) || '', box, parts, pose, u: parts.feet.u, v: parts.feet.v, x: null, z: null, stage: {}, score: t.score, lastSeen: t.lastSeen, held, feetHidden: feetHiddenNow, fade, floorTracked: !!ff } as Person;
    });
    // Someone whose feet are behind a dancer in front: their visible box stops short, so the bottom of it isn't the
    // floor. Work out where their feet must be from the top of their head and how tall people look at each depth.
    const boxes = people0.map((p) => p.box), fit = this.heightFit;
    this.people = people0.map((p) => {
      const feetSeen = p.pose.length > 0 && [27, 28, 31, 32].some((i) => p.pose[i]?.vis > 0.6);
      if (!p.floorTracked && fit && !feetSeen && this.covered(p.box, boxes)) {
        // top + height(feet) = feet  →  feet = (top + b) / (1 − a)
        const v = Math.min(1.2, (p.box.y + fit.b) / (1 - fit.a));
        if (v > p.box.y + p.box.h) { p.parts = { ...p.parts, feet: { ...p.parts.feet, v, vis: 0.3 } }; p.v = v; p.feetHidden = true; }
      }
      return this.place(p);
    }).sort((a, b) => a.id - b.id);
    this.people = this.glideAll(this.onStage(this.people, now), now);
    for (const g of this.groups) this.placeGroup(g);
  }

  /**
   * Where people stand on stage, made steady:
   *  1. Their feet position goes through a One-Euro filter — smooth while they stand or sway, quick when they
   *     really move (so the lights glide, and don't lag behind a dancer running across).
   *  2. If the dancers are in a formation (rows, a grid, a diagonal line, a circle), each is pulled part of the way
   *     onto it — by "Formation" (0 = off). Anyone moving fast is left alone (they're changing formation), and
   *     anyone whose feet are hidden is put in the row behind the person in front of them.
   * Head, hands and chest move with the feet.
   */
  /**
   * Last step: glide. Every screen frame each character moves smoothly towards where the tracker says they are
   * (a critically damped spring — no overshoot, no wobble), carrying on at their speed between readings, so they
   * move like a person instead of hopping from reading to reading. "Smooth" sets how soft the spring is.
   */
  private glideAll(people: Person[], now: number): Person[] {
    const g = Math.max(0, Math.min(1, this.glide));
    if (g < 0.02 || this.frozen) { for (const p of people) if (p.x != null) this.glideState.set(p.id, { x: p.x, z: p.z!, vx: 0, vz: 0, t: now }); return people; }
    const w0 = 30 * (1 - g) + 6 * g; // spring speed when standing still (rad/s): 30 ≈ instant, 6 ≈ a sixth of a second
    const seen = new Set<number>();
    const out = people.map((p) => {
      if (p.x == null || p.z == null) return p;
      seen.add(p.id);
      let s = this.glideState.get(p.id);
      if (!s || Math.hypot(s.x - p.x, s.z - p.z) > 3) { s = { x: p.x, z: p.z, vx: 0, vz: 0, t: now }; this.glideState.set(p.id, s); return p; }
      const dt = Math.max(0, Math.min(0.1, (now - s.t) / 1000)); s.t = now;
      // Smooth while standing (no wobble), quick while travelling (no lag): the spring stiffens with their speed,
      // so even at full Smooth the dot keeps up with someone running across the stage.
      const w = Math.min(40, w0 + 14 * this.travel(p.id));
      // Exact critically-damped step towards the target.
      const step = (x: number, v: number, to: number) => { const e = Math.exp(-w * dt), d = x - to, c = v + w * d; return [to + (d + c * dt) * e, (v - w * c * dt) * e] as const; };
      [s.x, s.vx] = step(s.x, s.vx, p.x); [s.z, s.vz] = step(s.z, s.vz, p.z);
      const dx = s.x - p.x, dz = s.z - p.z;
      if (!dx && !dz) return p;
      const stage: Person['stage'] = {};
      for (const [k, v] of Object.entries(p.stage) as [BodyPart, StagePt][]) stage[k] = { x: v.x + dx, y: v.y, z: v.z + dz };
      const im = this.toImage(s.x, s.z);
      return { ...p, x: s.x, z: s.z, stage, ...(im ? { u: im[0], v: im[1] } : {}) };
    });
    for (const id of [...this.glideState.keys()]) if (!seen.has(id)) this.glideState.delete(id);
    return out;
  }

  /** Roughly how fast someone is travelling across the stage (m/s), ignoring jitter. */
  private travel(id: number) { const f = this.filt.get(id); return f ? Math.hypot(f.x - f.sx, f.z - f.sz) / 1.0 : 0; }

  private onStage(people: Person[], now: number): Person[] {
    const shift = (p: Person, dx: number, dz: number): Person => {
      if (p.x == null || p.z == null || (!dx && !dz)) return p;
      const stage: Person['stage'] = {};
      for (const [k, v] of Object.entries(p.stage) as [BodyPart, StagePt][]) stage[k] = { x: v.x + dx, y: v.y, z: v.z + dz };
      return { ...p, x: p.x + dx, z: p.z + dz, stage };
    };
    // 1. Smooth.
    const s = this.smoothing / 0.9; // 0..1 from the Steadiness slider
    const minCut = 2.5 * (1 - s) + 0.25 * s, beta = 0.9;
    const alpha = (cut: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
    const seen = new Set<number>();
    let out = people.map((p) => {
      if (p.x == null || p.z == null) return p;
      seen.add(p.id);
      const f = this.filt.get(p.id);
      if (!f) { this.filt.set(p.id, { x: p.x, z: p.z, vx: 0, vz: 0, t: now, sx: p.x, sz: p.z }); return p; }
      const dt = Math.max(0.005, Math.min(0.5, (now - f.t) / 1000));
      const rvx = (p.x - f.x) / dt, rvz = (p.z - f.z) / dt, ad = alpha(1, dt);
      f.vx += (rvx - f.vx) * ad; f.vz += (rvz - f.vz) * ad;
      const a = alpha(minCut + beta * Math.hypot(f.vx, f.vz), dt);
      const nx = f.x + (p.x - f.x) * a, nz = f.z + (p.z - f.z) * a;
      const dx = nx - p.x, dz = nz - p.z;
      f.x = nx; f.z = nz; f.t = now;
      // A slow follower (about a second behind): how far ahead of it someone is says how fast they're really
      // travelling — jitter while standing averages out, walking doesn't.
      const as = 1 - Math.exp(-dt / 1.0);
      f.sx += (nx - f.sx) * as; f.sz += (nz - f.sz) * as;
      return shift(p, dx, dz);
    });
    for (const id of [...this.filt.keys()]) if (!seen.has(id) && !this.tracks.some((t) => t.id === id)) { this.filt.delete(id); this.plant.delete(id); }
    // 1b. Planted. Dancers spend most of their time on a spot: while someone stays within a step of where they
    //     stopped, they're held exactly there (dancing on the spot doesn't wobble the lights). Once they step away
    //     they're followed freely, and planted again where they settle.
    out = out.map((p) => {
      if (p.x == null || p.z == null) return p;
      const sp = this.travel(p.id);
      let pl = this.plant.get(p.id);
      if (!pl) { pl = { x: p.x, z: p.z, moving: false, still: now }; this.plant.set(p.id, pl); }
      const away = Math.hypot(p.x - pl.x, p.z - pl.z), step = p.feetHidden ? 0.6 : 0.32;
      if (!pl.moving) {
        if (away > step || sp > 0.6) { pl.moving = true; return p; }
        // (Very slowly settle onto where they really are, so a first guess doesn't stick.)
        const k = Math.min(1, 0.4 * Math.max(0.005, (now - pl.still) / 1000));
        pl.x += (p.x - pl.x) * k * 0.05; pl.z += (p.z - pl.z) * k * 0.05; pl.still = now;
        return shift(p, pl.x - p.x, pl.z - p.z);
      }
      pl.x = p.x; pl.z = p.z;
      if (sp > 0.2) pl.still = now;
      else if (now - pl.still > 600) { pl.moving = false; pl.still = now; }
      return p;
    });
    // 2. Formation (worked out from the people who can be seen properly; refreshed a few times a second).
    const placed = out.filter((p) => p.x != null && p.z != null);
    if (now - this.formAt > 250) {
      this.formAt = now;
      // Who counts: seen properly (feet visible), not travelling, and actually on the stage — not someone in the
      // wings, the front row or a face on the video wall.
      const sb = this.stageBox, m = 0.4;
      const solid = placed.filter((p) => !p.held && !p.feetHidden && this.travel(p.id) < 0.6 && (!sb || (p.x! > sb.x0 - m && p.x! < sb.x1 + m && p.z! > sb.z0 - m && p.z! < sb.z1 + m)));
      // Each dancer's feet averaged over about a second: the shape comes from where they're standing, not from the
      // frame-to-frame wobble of the camera's depth (which was splitting and merging rows).
      for (const p of solid) {
        const a = this.formAvg.get(p.id), k = a ? Math.min(1, (now - a.t) / 900) : 1;
        this.formAvg.set(p.id, a && now - a.t < 1500 ? { x: a.x + (p.x! - a.x) * k, z: a.z + (p.z! - a.z) * k, t: now, n: a.n + 1 } : { x: p.x!, z: p.z!, t: now, n: 1 });
      }
      for (const [id, a] of this.formAvg) if (now - a.t > 3000) this.formAvg.delete(id);
      const pts = solid.filter((p) => (this.formAvg.get(p.id)?.n ?? 0) >= 2).map((p) => { const a = this.formAvg.get(p.id)!; return { id: p.id, x: a.x, z: a.z }; });
      const fit = findFormation(pts);
      const kind = fit.formation.kind === 'shape' ? `shape:${fit.formation.name}` : fit.formation.kind;
      // A new shape has to hold for over a second before it's believed (a spread-out moment mid-transition isn't a
      // formation); the shape already showing stays until then. Losing it takes a little longer than finding it.
      if (kind !== this.candKind) { this.candKind = kind; this.candSince = now; }
      if (kind !== this.formKind && now - this.candSince > (kind === 'none' ? 1500 : this.formKind === 'none' ? 800 : 1200)) { this.formKind = kind; this.formSince = now; }
      if (kind === this.formKind) {
        this.formation = fit.formation.kind !== 'none' ? fit.formation : null;
        this.formationLabel = this.formation ? fit.label : '';
      }
      this.updateGhosts(placed);
    }
    const f = this.formation, w = this.formationSnap;
    if (!f || w <= 0) return out;
    out = out.map((p) => {
      if (p.x == null || p.z == null) return p;
      const sp = this.travel(p.id);
      const k = w * Math.max(0, 1 - sp / 1.2); // moving fast → leave them be
      if (k <= 0.01) return p;
      let tx = p.x, tz = p.z;
      if (f.kind === 'rows') {
        if (p.feetHidden) {
          // Hidden feet: in the row behind whoever is in front of them.
          // (The dancer covering their feet in the picture: box overlapping theirs, reaching lower down.)
          const pb = p.box.y + p.box.h;
          const front = placed.filter((q) => q !== p && !q.feetHidden && q.box.y + q.box.h > pb + p.box.h * 0.08 && q.box.y < pb && Math.min(p.box.x + p.box.w, q.box.x + q.box.w) - Math.max(p.box.x, q.box.x) > p.box.w * 0.3).sort((a, b) => (a.box.y + a.box.h) - (b.box.y + b.box.h))[0];
          const rz = nearestRow(f, p.z, front?.z ?? undefined);
          if (rz != null) return shift(p, 0, (rz - p.z) * Math.min(1, w * 1.6));
        }
        const row = f.rows.reduce((b, r) => (Math.abs(r.z - p.z!) < Math.abs(b.z - p.z!) ? r : b), f.rows[0]);
        if (Math.abs(row.z - p.z) < 0.6) tz = row.z;
        const col = f.cols.length ? f.cols.reduce((b, c) => (Math.abs(c.x - p.x!) < Math.abs(b.x - p.x!) ? c : b), f.cols[0]) : null;
        if (col && Math.abs(col.x - p.x) < 0.4) tx = col.x;
      } else if (f.kind === 'line') {
        const t = (p.x - f.cx) * f.dx + (p.z - f.cz) * f.dz;
        const ox = f.cx + t * f.dx, oz = f.cz + t * f.dz;
        if (Math.hypot(ox - p.x, oz - p.z) < 0.6) { tx = ox; tz = oz; }
      } else if (f.kind === 'shape') {
        // V / M / W / zig-zag: onto the nearest arm.
        let bx = p.x, bz = p.z, bd = Infinity;
        for (let i = 1; i < f.corners.length; i++) {
          const A = f.corners[i - 1], B = f.corners[i], ux = B.x - A.x, uz = B.z - A.z, L2 = ux * ux + uz * uz || 1;
          const t = Math.max(0, Math.min(1, ((p.x - A.x) * ux + (p.z - A.z) * uz) / L2)), qx = A.x + ux * t, qz = A.z + uz * t, d = Math.hypot(qx - p.x, qz - p.z);
          if (d < bd) { bd = d; bx = qx; bz = qz; }
        }
        if (bd < 0.6) { tx = bx; tz = bz; }
      } else if (f.kind === 'circle') {
        const a = Math.atan2(p.z - f.cz, p.x - f.cx), d = Math.hypot(p.x - f.cx, p.z - f.cz);
        if (Math.abs(d - f.r) < 0.6) { tx = f.cx + Math.cos(a) * f.r; tz = f.cz + Math.sin(a) * f.r; }
      }
      return shift(p, (tx - p.x) * k, (tz - p.z) * k);
    });
    return out;
  }

  /** Put a person's feet, head, chest and hands on the stage. */
  private place(p: Person): Person {
    const feet = this.toStage(p.parts.feet.u, p.parts.feet.v);
    if (!feet) return { ...p, x: null, z: null, stage: {} };
    // Vertical scale from the body itself: the person's box is about their height (a little more with arms up).
    const span = Math.max(0.02, p.pose.length || p.feetHidden ? p.parts.feet.v - p.parts.head.v : p.box.h * 0.93);
    const k = ((p.pose.length ? 0.92 : 1) * this.personHeight) / span;
    const cam = this.camera;
    // With the camera known: the height of a point is where, straight up from their feet, it would appear at that
    // spot in the picture — exact perspective, rather than a ratio of their size.
    const heightAt = (v: number, x: number, z: number) => {
      if (!cam) return null;
      let lo = 0, hi = 3.2;
      const v0 = project(cam, x, lo, z), v1 = project(cam, x, hi, z);
      if (!v0 || !v1 || !(v1[1] < v0[1])) return null;
      if (v >= v0[1]) return 0; if (v <= v1[1]) return hi;
      for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2, pm = project(cam, x, m, z); if (!pm) return null; if (pm[1] > v) lo = m; else hi = m; }
      return (lo + hi) / 2;
    };
    const stage: Person['stage'] = {};
    for (const [part] of bodyParts) {
      const q = p.parts[part];
      // Across: map the part straight down to the feet's level, so a raised arm lands to the side, not upstage.
      const at = this.toStage(q.u, p.parts.feet.v) || feet;
      const y = part === 'feet' ? 0.1 : heightAt(q.v, at[0], feet[1]) ?? Math.max(0, Math.min(3, (p.parts.feet.v - q.v) * k));
      stage[part] = { x: at[0], y, z: feet[1] };
    }
    return { ...p, x: feet[0], z: feet[1], stage };
  }

  // ── Groups ──────────────────────────────────────────────────────────────────────────────────────────────
  /** Make a group from a box drawn on the picture. Returns it (with the people inside). */
  addGroup(box: Box, name?: string) {
    const members = this.people.filter((p) => p.u >= box.x && p.u <= box.x + box.w && p.v >= box.y - box.h * 0.1 && p.v <= box.y + box.h * 1.1).map((p) => p.id);
    const id = this.nextGroup++;
    const g: TrackedGroup = { id, name: name || `Group ${String.fromCharCode(64 + (((id - 1) % 26) + 1))}`, color: groupColors[(id - 1) % groupColors.length], box, members, x: null, z: null, spread: 0, stage: {} };
    this.groups = [...this.groups, g];
    this.groupPrev.set(id, new Map(this.people.filter((p) => members.includes(p.id)).map((p) => [p.id, [p.u, p.v] as Pt])));
    this.placeGroup(g);
    this.emit();
    return g;
  }
  /** Groups from the formation: one per row (front to back), or one per arm of a V / M / W, or per side of a line. */
  groupsFromFormation() {
    const f = this.formation; if (!f) return [] as TrackedGroup[];
    const sets: [string, number[]][] = [];
    if (f.kind === 'rows') [...f.rows].sort((a, b) => b.z - a.z).forEach((r, i) => sets.push([`Row ${i + 1}`, r.ids]));
    else if (f.kind === 'shape') {
      // Each dancer to the nearest arm.
      const arms: number[][] = f.corners.slice(1).map(() => []);
      for (const p of this.people) {
        if (p.x == null || p.z == null || !f.ids.includes(p.id)) continue;
        let bi = 0, bd = Infinity;
        for (let i = 1; i < f.corners.length; i++) { const A = f.corners[i - 1], B = f.corners[i], ux = B.x - A.x, uz = B.z - A.z, L2 = ux * ux + uz * uz || 1; const t = Math.max(0, Math.min(1, ((p.x - A.x) * ux + (p.z - A.z) * uz) / L2)); const d = Math.hypot(A.x + ux * t - p.x, A.z + uz * t - p.z); if (d < bd) { bd = d; bi = i - 1; } }
        arms[bi].push(p.id);
      }
      const names = arms.length === 2 ? ['Left arm', 'Right arm'] : arms.map((_, i) => `Arm ${i + 1}`);
      arms.forEach((a, i) => a.length && sets.push([names[i], a]));
    } else if (f.kind === 'clusters') {
      f.groups.forEach((g, i) => sets.push([`Group ${i + 1}`, g]));
    } else {
      const ids = f.kind === 'none' ? [] : f.ids, ppl = this.people.filter((p) => ids.includes(p.id) && p.x != null).sort((a, b) => a.x! - b.x!);
      const half = Math.ceil(ppl.length / 2);
      sets.push(['Left half', ppl.slice(0, half).map((p) => p.id)], ['Right half', ppl.slice(half).map((p) => p.id)]);
    }
    const made: TrackedGroup[] = [];
    for (const [name, ids] of sets) {
      const ms = this.people.filter((p) => ids.includes(p.id));
      if (!ms.length) continue;
      // Box round their feet (that's what group membership goes by), a little padded.
      const fx0 = Math.min(...ms.map((p) => p.u)), fx1 = Math.max(...ms.map((p) => p.u)), fy0 = Math.min(...ms.map((p) => p.v)), fy1 = Math.max(...ms.map((p) => p.v));
      const pad = Math.max(...ms.map((p) => p.box.w)) * 0.5;
      const g = this.addGroup({ x: fx0 - pad, y: fy0 - pad * 0.6, w: fx1 - fx0 + pad * 2, h: fy1 - fy0 + pad * 1.2 }, name);
      // Exactly these dancers (the box may also catch a neighbour's feet).
      g.members = ids.filter((id) => this.people.some((p) => p.id === id));
      made.push(g);
    }
    this.emit();
    return made;
  }
  removeGroup(id: number) { this.groups = this.groups.filter((g) => g.id !== id); this.groupPrev.delete(id); this.emit(); }
  renameGroup(id: number, name: string) { this.groups = this.groups.map((g) => (g.id === id ? { ...g, name } : g)); this.emit(); }

  /** Each group's box moves with the people in it; whoever's feet are inside it is in the group. */
  private updateGroups() {
    this.groups = this.groups.map((g) => {
      const prev = this.groupPrev.get(g.id) || new Map<number, Pt>();
      // How the group's people moved since last time → where the box should be now.
      const moves = this.people.filter((p) => prev.has(p.id)).map((p) => [p.u - prev.get(p.id)![0], p.v - prev.get(p.id)![1]]);
      const dx = moves.length ? moves.reduce((s, m) => s + m[0], 0) / moves.length : 0, dy = moves.length ? moves.reduce((s, m) => s + m[1], 0) / moves.length : 0;
      const b = { ...g.box, x: g.box.x + dx, y: g.box.y + dy };
      // Who's in it now: feet inside the box (a little looser for people already in the group).
      const inBox = (p: Person, m: number) => p.u >= b.x - b.w * m && p.u <= b.x + b.w * (1 + m) && p.v >= b.y - b.h * m && p.v <= b.y + b.h * (1 + m);
      const members = this.people.filter((p) => inBox(p, g.members.includes(p.id) ? 0.12 : 0)).map((p) => p.id);
      const ms = this.people.filter((p) => members.includes(p.id));
      let box = b;
      if (ms.length) {
        // Ease the box towards fitting its people (their feet), without letting it balloon or collapse.
        const x0 = Math.min(...ms.map((p) => p.u)), x1 = Math.max(...ms.map((p) => p.u)), y0 = Math.min(...ms.map((p) => p.v)), y1 = Math.max(...ms.map((p) => p.v));
        const pad = Math.max(...ms.map((p) => p.box.w)) * 0.6;
        const fit = { x: x0 - pad, y: y0 - pad * 0.6, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 1.2 };
        const w = Math.max(b.w * 0.97, Math.min(b.w * 1.03, fit.w)), h = Math.max(b.h * 0.97, Math.min(b.h * 1.03, fit.h));
        const tx = fit.x + fit.w / 2 - w / 2, ty = fit.y + fit.h / 2 - h / 2;
        box = { x: b.x + (tx - b.x) * 0.25, y: b.y + (ty - b.y) * 0.25, w, h };
      }
      this.groupPrev.set(g.id, new Map(ms.map((p) => [p.id, [p.u, p.v] as Pt])));
      const ng = { ...g, box, members };
      this.placeGroup(ng);
      return ng;
    });
  }

  private placeGroup(g: TrackedGroup) {
    const ms = this.people.filter((p) => g.members.includes(p.id) && p.x != null);
    if (!ms.length) { const c = this.toStage(g.box.x + g.box.w / 2, g.box.y + g.box.h); g.x = c ? c[0] : null; g.z = c ? c[1] : null; g.spread = 0; g.stage = c ? { body: { x: c[0], y: 1.2, z: c[1] }, feet: { x: c[0], y: 0.1, z: c[1] }, head: { x: c[0], y: 1.6, z: c[1] } } : {}; return; }
    g.x = ms.reduce((s, p) => s + p.x!, 0) / ms.length; g.z = ms.reduce((s, p) => s + p.z!, 0) / ms.length;
    g.spread = Math.max(...ms.map((p) => p.x!)) - Math.min(...ms.map((p) => p.x!));
    g.stage = {};
    for (const [part] of bodyParts) {
      const pts = ms.map((p) => p.stage[part]).filter(Boolean) as StagePt[];
      if (pts.length) g.stage[part] = { x: pts.reduce((s, q) => s + q.x, 0) / pts.length, y: pts.reduce((s, q) => s + q.y, 0) / pts.length, z: pts.reduce((s, q) => s + q.z, 0) / pts.length };
    }
  }

  /** What someone is wearing (colour signature), for the rehearsal analysis. */
  signatureOf(id: number): Float32Array | null { return this.tracks.find((t) => t.id === id)?.sig ?? null; }

  // ── People ──────────────────────────────────────────────────────────────────────────────────────────────
  /** Name a person (shown next to their number). */
  setName(id: number, name: string) { if (name.trim()) this.names.set(id, name); else this.names.delete(id); this.present(performance.now()); this.emit(); }
  /** Give someone a different number — if another person has it, they swap (fixes two people mixed up). */
  setNumber(id: number, to: number) {
    if (!to || to === id) return;
    if (this.replay) {
      // Replaying: swap the two numbers from this moment on, and keep the change.
      const t = this.clock?.().time ?? 0;
      for (const f of this.replay.frames) if (f.t >= t - 0.05) for (const r of f.p) { if (r[0] === id) r[0] = to; else if (r[0] === to) r[0] = id; }
      this.replay.swapped?.(t - 0.05, id, to);
      this.replay.edited?.();
      this.people = this.replayAt(t); this.emit();
      return;
    }
    const a = this.tracks.find((t) => t.id === id), b = this.tracks.find((t) => t.id === to);
    if (!a) return;
    if (b) b.id = id;
    a.id = to;
    const wa = this.wardrobe.get(id), wb = this.wardrobe.get(to);
    this.wardrobe.delete(id); this.wardrobe.delete(to);
    if (wa) this.wardrobe.set(to, wa);
    if (wb) this.wardrobe.set(id, wb);
    this.filt.clear(); this.plant.clear();
    const na = this.names.get(id), nb = this.names.get(to);
    this.names.delete(id); this.names.delete(to);
    if (na) this.names.set(to, na);
    if (nb && b) this.names.set(id, nb);
    this.groups = this.groups.map((g) => ({ ...g, members: g.members.map((m) => (m === id ? to : m === to && b ? id : m)) }));
    this.lost = this.lost.filter((l) => l.id !== to);
    this.nextId = Math.max(this.nextId, to + 1);
    this.present(performance.now()); this.emit();
  }

  // ── Analysing a rehearsal video (frame by frame, at full quality, not in real time) ─────────────────────
  private batchWait: ((r: WorkerResult) => void) | null = null;
  /** Get ready to analyse: stop live tracking, load the tracker, start from nobody. */
  async beginBatch() {
    this.stop();
    await this.loadWorker();
    this.tracks = []; this.lost = []; this.people = []; this.filt.clear(); this.plant.clear(); this.fades.clear(); this.exited.clear(); this.retired.clear(); this.lastFloor.clear(); this.wardrobe.clear();
    this.nextId = 1; this.frozen = false; this.tile = 0;
  }
  /** Analyse one frame (taken at time `tMs` of the video): every area of the stage, then match everyone. */
  async analyseFrame(bitmap: ImageBitmap, tMs: number): Promise<Person[]> {
    this.frameW = bitmap.width; this.frameH = bitmap.height;
    const roi = this.roi();
    const res = await new Promise<WorkerResult>((resolve) => {
      this.batchWait = resolve;
      // RTMO: the whole stage in one stacked pass, plus a closer one over the back half — a few times quicker than
      // searching tile by tile, so analysing a whole piece takes minutes, not most of an hour.
      const stacks = this.engine === 'rtmo' ? this.stacks(roi, true) : null;
      this.worker!.postMessage({ type: 'frame', seq: ++this.seq, bitmap, roi, rects: stacks ? [] : this.searchAreas(roi, tMs, true), stacks, poses: [], masks: this.masks, maskInvert: this.maskInvert }, [bitmap]);
    });
    this.onResult(res, tMs);
    return this.people;
  }

  // ── Replaying an analysed rehearsal (no live detection: exact, smooth, instant to scrub) ─────────────────
  replay: { frames: { t: number; p: number[][] }[]; edited?: () => void; swapped?: (t: number, a: number, b: number) => void; spans?: Map<number, [number, number][]> } | null = null;
  /** Play back analysed tracking in time with the piece; the rehearsal video plays alongside for the picture. */
  async startReplay(url: string, frames: { t: number; p: number[][] }[], clock: () => { time: number; playing: boolean }, edited?: () => void, swapped?: (t: number, a: number, b: number) => void) {
    this.stop();
    this.error = '';
    const v = this.ensureVideo();
    v.srcObject = null; v.loop = false;
    const ready = new Promise((r) => { v.onloadeddata = r; v.onerror = r; });
    v.src = url;
    this.clock = clock; this.rehearsalUrl = url;
    await ready;
    this.source = 'rehearsal';
    this.replay = { frames, edited, swapped };
    this.running = true;
    this.stopReplayLoop?.();
    const loop = () => {
      if (!this.running || !this.replay) { this.stopReplayLoop?.(); this.stopReplayLoop = null; return; }
      const c = this.clock!();
      if (Math.abs(v.currentTime - c.time) > 0.15) { try { v.currentTime = c.time; } catch { /* not ready */ } }
      if (c.playing && v.paused) v.play().catch(() => {});
      if (!c.playing && !v.paused) v.pause();
      this.people = this.replayAt(c.time);
      this.frozen = !c.playing;
      this.formationFromPeople(performance.now());
      this.emit();
    };
    // (Carries on when Kinelight's window is covered — the lights keep following the analysed rehearsal.)
    this.stopReplayLoop = everyFrame(loop);
    this.emit();
  }
  /** New paths for the replay that's running (after a fix or a better pass) — no need to reload the video. */
  setReplayFrames(frames: { t: number; p: number[][] }[]) {
    if (!this.replay) return;
    this.replay.frames = frames; this.replay.spans = undefined;
    this.people = this.replayAt(this.clock?.().time ?? 0); this.emit();
  }
  /** When each number is on stage in the replay (for fading in and out instead of popping). */
  private spansOf(F: { t: number; p: number[][] }[]) {
    const m = new Map<number, [number, number][]>();
    for (const f of F) for (const r of f.p) { const s = m.get(r[0]) || []; const l = s[s.length - 1]; if (l && f.t - l[1] < 0.35) l[1] = f.t; else s.push([f.t, f.t]); m.set(r[0], s); }
    return m;
  }
  /** Everyone at a moment of the analysed rehearsal: a smooth curve through the frames either side, fading in and out. */
  private replayAt(time: number): Person[] {
    const R = this.replay!, F = R.frames; if (!F.length) return [];
    if (!R.spans || (R as { spanN?: number }).spanN !== F.length) { R.spans = this.spansOf(F); (R as { spanN?: number }).spanN = F.length; }
    let i = 0, j = F.length - 1;
    while (j - i > 1) { const m = (i + j) >> 1; if (F[m].t <= time) i = m; else j = m; }
    const a = F[i], b = F[j], k = b.t > a.t ? Math.max(0, Math.min(1, (time - a.t) / (b.t - a.t))) : 0;
    const A0 = F[Math.max(0, i - 1)], B1 = F[Math.min(F.length - 1, j + 1)];
    const get = (f: { p: number[][] }, id: number) => f.p.find((r) => r[0] === id);
    const out: Person[] = [];
    const ids = new Set([...a.p.map((r) => r[0]), ...b.p.map((r) => r[0])]);
    for (const id of ids) {
      const ra = get(a, id), rb = get(b, id);
      // Fade in over 0.3 s at the start of a stretch, out over 0.3 s at its end (holding the first / last place).
      const span = R.spans.get(id)?.find(([s, e]) => time >= s - 0.3 && time <= e + 0.3);
      if (!span) continue;
      const fade = Math.max(0, Math.min(1, (time - span[0] + 0.3) / 0.3, (span[1] + 0.3 - time) / 0.3));
      if (fade <= 0.02) continue;
      const base = ra || rb!, other = rb || ra!;
      const r = base.map((v, n) => (n === 0 ? v : v + ((other[n] ?? v) - v) * (ra && rb ? k : 0)));
      if (ra && rb) {
        // Catmull-Rom through the frame before, these two and the one after (floor position only).
        const p0 = get(A0, id) || ra, p3 = get(B1, id) || rb, t2 = k * k, t3 = t2 * k;
        for (const n of [1, 2]) r[n] = 0.5 * (2 * ra[n] + (-p0[n] + rb[n]) * k + (2 * p0[n] - 5 * ra[n] + 4 * rb[n] - p3[n]) * t2 + (-p0[n] + 3 * ra[n] - 3 * rb[n] + p3[n]) * t3);
      }
      const [, x, z, u, v, bx, by, bw, bh, hy, cy2, lhx, lhy, lhz, rhx, rhy, rhz, hid] = r;
      const sure = r.length > 18 ? r[18] : 1;
      const P = (uu: number, vv: number, vis = 1) => ({ u: uu, v: vv, vis });
      out.push({
        id, color: personColor(id), name: this.names.get(id) || '', box: { x: bx, y: by, w: bw, h: bh }, u, v, x, z,
        parts: { feet: P(u, v), head: P(bx + bw / 2, by + bh * 0.07), body: P(bx + bw / 2, by + bh * 0.32), leftHand: P(bx + bw * 0.85, by + bh * 0.45, 0), rightHand: P(bx + bw * 0.15, by + bh * 0.45, 0) },
        stage: { feet: { x, y: 0.1, z }, head: { x, y: hy, z }, body: { x, y: cy2, z }, leftHand: { x: lhx, y: lhy, z: lhz }, rightHand: { x: rhx, y: rhy, z: rhz } },
        // Not actually seen around now (hidden, worked out from where they were heading): shown as a placement.
        pose: [], score: sure, lastSeen: performance.now(), held: sure < 0.5, feetHidden: hid > 0.5, fade, floorTracked: true,
      });
    }
    return out.sort((p, q) => p.id - q.id);
  }
  /** The formation, worked out from whoever's on stage now (replay). */
  private formationFromPeople(now: number) {
    if (now - this.formAt < 250) return;
    this.formAt = now;
    const fit = findFormation(this.people.filter((p) => p.x != null).map((p) => ({ id: p.id, x: p.x!, z: p.z! })));
    this.formation = fit.formation.kind !== 'none' ? fit.formation : null;
    this.formationLabel = this.formation ? fit.label : '';
    this.updateGhosts(this.people.filter((p) => p.x != null));
  }

  /** Put missing cast members into the gaps of the formation (nearest to where they were last seen first). */
  private updateGhosts(placed: Person[]) {
    const prior = this.priorNow();
    // Who's missing: the cast numbers not on stage — or, with no cast set, the rehearsal's dancers not on stage.
    const onNow = new Set([...placed.map((p) => p.id), ...this.tracks.filter((t) => t.id && !t.occluded).map((t) => t.id)]);
    const missing = this.cast ? this.missing() : prior.filter((q) => !onNow.has(q.id) && !this.exited.has(q.id)).map((q) => ({ id: q.id, x: this.lastFloor.get(q.id)?.x ?? q.x, z: this.lastFloor.get(q.id)?.z ?? q.z }));
    if (!missing.length || (!this.formation && !prior.length)) { this.ghosts = []; return; }
    const slots = (this.formation ? emptySlots(this.formation, placed.map((p) => ({ id: p.id, x: p.x!, z: p.z! }))) : [])
      // Not on top of someone who is there.
      .filter((s) => placed.every((p) => Math.hypot(p.x! - s.x, p.z! - s.z) > 0.45));
    const out: typeof this.ghosts = [];
    // From the rehearsal first: a missing dancer is where they stood at this moment (if nobody's there now).
    for (const m of missing) {
      const q = prior.find((r) => r.id === m.id);
      if (!q || placed.some((p) => Math.hypot(p.x! - q.x, p.z! - q.z) < 0.45)) continue;
      const im = this.toImage(q.x, q.z); if (!im) continue;
      out.push({ id: m.id, x: q.x, z: q.z, u: im[0], v: im[1] });
      const si = slots.findIndex((s) => Math.hypot(s.x - q.x, s.z - q.z) < 0.8); if (si >= 0) slots.splice(si, 1);
    }
    const used = new Set<number>();
    const pairs: { id: number; si: number; d: number }[] = [];
    for (const m of missing) slots.forEach((s, si) => pairs.push({ id: m.id, si, d: m.x != null && m.z != null ? Math.hypot(m.x - s.x, m.z - s.z) : 20 }));
    pairs.sort((a, b) => a.d - b.d);
    const done = new Set<number>(out.map((g) => g.id));
    for (const q of pairs) {
      if (done.has(q.id) || used.has(q.si) || q.d > 3.5) continue;
      const s = slots[q.si], im = this.toImage(s.x, s.z);
      if (!im) continue;
      done.add(q.id); used.add(q.si);
      out.push({ id: q.id, x: s.x, z: s.z, u: im[0], v: im[1] });
    }
    // Hold each ghost still unless its slot moved properly (no flicker between neighbouring gaps) — but a placement
    // from the rehearsal moves with the piece (it's where they are now, not a gap in a shape).
    const fromPrior = new Set(prior.map((q) => q.id));
    this.ghosts = out.map((g) => { const o = this.ghosts.find((h) => h.id === g.id); return o && !fromPrior.has(g.id) && Math.hypot(o.x - g.x, o.z - g.z) < 0.25 ? o : g; }).sort((a, b) => a.id - b.id);
  }

  stop() {
    this.running = false;
    clearInterval(this.watchdog); this.stopPump?.(); this.stopPump = null; this.stopReplayLoop?.(); this.stopReplayLoop = null; this.kick = null;
    this.replay = null;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) { this.video.pause(); this.video.srcObject = null; }
    this.source = null; this.clock = null; this.rehearsalUrl = '';
    this.people = []; this.tracks = []; this.lost = []; this.groups = []; this.fps = 0; this.inFlight = 0;
    this.filt.clear(); this.plant.clear(); this.formation = null; this.formationLabel = ''; this.formKind = 'none'; this.candKind = 'none'; this.formAvg.clear(); this.ghosts = []; this.exited.clear();
    this.emit();
  }

  /** A second tracker with the same calibration, masks and settings — for improving an analysis in the background. */
  spare() {
    const t = new PersonTracker();
    Object.assign(t, { engine: this.engine, model: this.model, useGpu: this.useGpu, gpuBlocked: this.gpuBlocked, personHeight: this.personHeight, smoothing: this.smoothing, minScore: this.minScore, masks: this.masks, maskInvert: this.maskInvert, cast: this.cast, h: this.h, hInv: this.hInv, quad: this.quad, calErrors: this.calErrors });
    return t;
  }
  /** Shut its worker down (a spare tracker, when it's finished). */
  dispose() { this.worker?.terminate(); this.worker = null; this.workerReady = null; }

  /** Renumber everyone from 1, left to right across the picture (e.g. at the top of a scene). */
  resetIds() {
    this.lost = []; this.nextId = 1; this.names.clear(); this.filt.clear(); this.plant.clear();
    const map = new Map<number, number>();
    for (const t of this.tracks.filter((x) => x.id).sort((a, b) => cx(a.box) - cx(b.box))) { map.set(t.id, this.nextId); t.id = this.nextId++; }
    this.wardrobe = new Map([...this.wardrobe.entries()].filter(([id]) => map.has(id)).map(([id, w]) => [map.get(id)!, w]));
    this.groups = this.groups.map((g) => ({ ...g, members: g.members.map((m) => map.get(m) ?? m) }));
    this.groupPrev.clear();
    this.present(performance.now()); this.emit();
  }
}

export const tracker = new PersonTracker();
// Handy for checking the tracker from the browser console.
if (typeof window !== 'undefined') (window as unknown as { lumenTracker: PersonTracker }).lumenTracker = tracker;
