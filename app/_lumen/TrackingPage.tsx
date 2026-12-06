'use client';
import { BoxSelect, Camera, EyeOff, CameraOff, Clapperboard, Crosshair, Film, Plus, RotateCcw, ScanLine, Trash2, User, Users, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { findTrack, mapTracks } from './acts';
import { useLumen } from './context';
import { calibrationNames, defaultTracking, followWith } from './followspots';
import { mediaUrl } from './media';
import { player } from './player';
import { smpte } from './timeline';
import { analyseRehearsal, clearFixes, fixAnalysis, improveInBackground, keepImproving, loadAnalysis, replayAnalysis, replaying, saveAnalysis, type Analysis } from './rehearsal';
import { getIntensity, setIntensity } from './prog';
import { caps } from './roles';
import { skeleton, tracker } from './tracking';
import type { Box } from './tracking';
import type { FollowSpot, ShowState, TrackingSetup } from './types';
import { Button, Empty, NumberField, PageHead, Segmented, Slider } from './ui';

export const spotColors = ['#a3e635', '#38bdf8', '#f472b6', '#fbbf24', '#a78bfa', '#34d399'];

export function useTracker() {
  const [, setN] = useState(0);
  useEffect(() => tracker.subscribe(() => setN((n) => n + 1)), []);
  return tracker;
}

/**
 * Start tracking from the loaded piece's rehearsal video, in time with the piece. If the video has been analysed,
 * the analysis is replayed (exact and steady); otherwise it's tracked live. Returns false if there's no video.
 * `saveEdits` keeps number fixes made while replaying.
 */
export async function startRehearsalTracking(show: ShowState) {
  const t = player.track ? findTrack(show, player.track.id) : null;
  if (!t?.rehearsal) return false;
  const url = await mediaUrl(t.rehearsal.mediaId);
  if (!url) return false;
  const clock = () => ({ time: player.time, playing: player.playing });
  const a = t.analysis ? await loadAnalysis(t.analysis.mediaId) : null;
  if (a) {
    await replayAnalysis(t.id, url, a, clock);
    // Each time it's shown, make it a little better in the background.
    void improveInBackground(t.id, url, a, clock);
  } else await tracker.startRehearsal(url, clock);
  return true;
}

type Mode = 'calibrate' | 'group' | 'pick' | 'mask' | null;

/** How steady the analysed tracking is, the places worth a look (red marks on the piece), and one-click fixes. */
function SteadyCheck({ pieceId, fps }: { pieceId: number; fps: number }) {
  const [, setN] = useState(0);
  useEffect(() => { const f = () => setN((n) => n + 1); replaying.listeners.add(f); const id = setInterval(f, 250); return () => { replaying.listeners.delete(f); clearInterval(id); }; }, []);
  const a = replaying.pieceId === pieceId ? replaying.a : null;
  const [open, setOpen] = useState(false);
  if (!a?.score) return null;
  const sc = a.score, flags = (a.flags || []).filter((f) => f.kind !== 'gap' || f.to - f.t > 1.5);
  const dur = Math.max(1, a.duration), now = player.time;
  const go = (t: number) => { player.pause(); player.seek(Math.max(0, t - 0.4)); };
  const fixes = (a.fixes?.length || 0) + (a.removals?.length || 0);
  const kindName = { crossing: 'Crossing', missed: 'Missed', gap: 'Hidden', jump: 'Jump' } as const;
  return (
    <div className="steady">
      <div className="steady-head">
        <strong className={sc.steadiness >= 90 ? 'good' : sc.steadiness >= 75 ? 'ok' : 'bad'}>Steadiness {sc.steadiness}%</strong>
        <span>{flags.length ? `${flags.length} place${flags.length === 1 ? '' : 's'} to check` : 'nothing to check'} · {sc.people} people{sc.dropped ? ` · ${sc.dropped} bad readings ignored` : ''}</span>
        {flags.length > 0 && <button className="mini-btn wide" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button>}
      </div>
      <div className="steady-line" title="Red: places worth a look — click to go there">
        {flags.map((f, i) => <button key={i} className={'k-' + f.kind} style={{ left: `${(f.t / dur) * 100}%`, width: `${Math.max(0.6, ((f.to - f.t) / dur) * 100)}%` }} onClick={() => go(f.t)} title={`${smpte(f.t, fps).slice(3, 8)} · ${f.note}`} />)}
        <i style={{ left: `${(now / dur) * 100}%` }} />
      </div>
      {open && <div className="steady-list">
        {flags.map((f, i) => <div key={i} className={Math.abs(now - f.t) < 1 ? 'here' : ''}>
          <button className="steady-time" onClick={() => go(f.t)}>{smpte(f.t, fps).slice(3, 8)}</button>
          <span><b className={'k-' + f.kind}>{kindName[f.kind]}</b>{f.note}</span>
          {f.kind === 'crossing' && f.ids.length === 2 && <button className="mini-btn wide" onClick={() => fixAnalysis({ swap: { t: f.t, a: f.ids[0], b: f.ids[1] } })} title={`Swap ${f.ids[0]} and ${f.ids[1]} from here on`}>Swap {f.ids[0]} ↔ {f.ids[1]}</button>}
          {f.kind === 'gap' && f.ids.length === 1 && <button className="mini-btn wide" onClick={() => fixAnalysis({ remove: { id: f.ids[0], from: f.t, to: f.to } })} title="They weren't really there — don't place them during this gap">Not there</button>}
        </div>)}
        {fixes > 0 && <div className="steady-fixes"><span>{fixes} fix{fixes === 1 ? '' : 'es'} made by hand</span><button className="mini-btn wide" onClick={clearFixes}>Undo all</button></div>}
      </div>}
    </div>
  );
}

/** Tracking: an elevated camera at the front follows each person's body; follow spots keep moving lights on them. */
export default function TrackingPage() {
  const L = useLumen();
  const T = useTracker();
  const setup: TrackingSetup = L.show.tracking || defaultTracking(L.show);
  const setSetup = (fn: (t: TrackingSetup) => TrackingSetup) => L.setShow((s) => ({ ...s, tracking: fn(s.tracking || defaultTracking(s)) }));
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState(() => { try { return localStorage.getItem('lumen-camera') || ''; } catch { return ''; } });
  const [mode, setMode] = useState<Mode>(null);
  const [calPts, setCalPts] = useState<[number, number][]>([]);
  const [maskPts, setMaskPts] = useState<[number, number][]>([]);
  const [showGrid, setShowGrid] = useState(() => { try { return localStorage.getItem('lumen-tracking-grid') !== '0'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem('lumen-tracking-grid', showGrid ? '1' : '0'); } catch { /* ignore */ } }, [showGrid]);
  const [picking, setPicking] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ u0: number; v0: number; u1: number; v1: number } | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [numberTo, setNumberTo] = useState<number | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);

  useEffect(() => { T.devices().then(setDevices); }, [T, T.running]);
  // Show the tracker's own video element in this page.
  useEffect(() => { const h = holder.current, v = T.video; if (h && v && v.parentElement !== h) { const was = !v.paused; h.insertBefore(v as Node, h.firstChild); if (was) v.play().catch(() => {}); } });
  // Leaving the screen: park the video (still on the page, out of sight) so tracking carries on.
  useLayoutEffect(() => () => T.park(), [T]);
  const finishMask = () => {
    if (maskPts.length < 3) { L.notify('Click at least three points round the area to ignore'); return; }
    const pts = maskPts;
    setSetup((t) => ({ ...t, masks: [...(t.masks || []), pts] }));
    setMaskPts([]); setMode(null);
    L.notify('Masked out — nobody is tracked in that area now');
  };

  const finishCalibration = (pts: [number, number][]) => {
    if (pts.length < 4) { L.notify('Click the four stage corners first'); return; }
    setSetup((t) => ({ ...t, img: pts }));
    setMode(null); setCalPts([]); setShowGrid(true);
    L.notify(`Calibrated with ${pts.length} points — check the 1 m grid lines up with the floor`);
  };

  // Esc leaves calibrate / draw-a-group / pick mode.
  useEffect(() => {
    if (!mode) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMode(null); setPicking(null); setDrag(null); setCalPts([]); setMaskPts([]); }
      if (mode === 'mask' && e.key === 'Enter') { e.preventDefault(); finishMask(); }
      if (mode === 'calibrate' && e.key === 'Enter') { e.preventDefault(); finishCalibration(calPts); }
      if (mode === 'mask' && e.key === 'Backspace') { e.preventDefault(); setMaskPts((p) => p.slice(0, -1)); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, maskPts, calPts]);

  const loaded = player.track ? findTrack(L.show, player.track.id) : null;
  // Analysing the loaded piece's rehearsal video.
  const [analysing, setAnalysing] = useState<{ done: number; left: number; stop: AbortController } | null>(null);
  const keepAnalysis = async (pieceId: number, a: Analysis) => {
    const mediaId = await saveAnalysis(a);
    L.setShow((s) => mapTracks(s, (t) => (t.id === pieceId ? { ...t, analysis: { mediaId, fps: a.fps, duration: a.duration, madeAt: a.madeAt, dancers: new Set(a.frames.flatMap((f) => f.p.map((r) => r[0]))).size, formations: a.formations, passes: a.passes || 1 } } : t)));
  };
  // "Keep improving" (in the background) — shown on the card.
  const [, setKi] = useState(0);
  useEffect(() => { const f = () => setKi((n) => n + 1); keepImproving.listeners.add(f); return () => { keepImproving.listeners.delete(f); }; }, []);
  const ki = keepImproving.busy && keepImproving.busy.pieceId === loaded?.id ? keepImproving.busy : null;
  const analyse = async (fresh = false) => {
    if (!loaded?.rehearsal) { L.notify('Load a piece that has a rehearsal video first'); return; }
    keepImproving.busy?.stop.abort();
    // Again: another pass, merged with the ones before (finer and more exact each time). Start over: from scratch.
    const previous = !fresh && loaded.analysis ? await loadAnalysis(loaded.analysis.mediaId) : null;
    const url = await mediaUrl(loaded.rehearsal.mediaId);
    if (!url) { L.notify('The rehearsal video file is missing'); return; }
    const stop = new AbortController();
    setAnalysing({ done: 0, left: 0, stop });
    try {
      const a = await analyseRehearsal(url, { fps: T.model === 'lite' ? 6 : 12, cast: loaded.cast ?? setup.cast ?? 0, signal: stop.signal, previous, onProgress: (done, left) => setAnalysing({ done, left, stop }) });
      await keepAnalysis(loaded.id, a);
      L.notify(`Rehearsal analysed${(a.passes || 1) > 1 ? ` (pass ${a.passes} — finer and more exact)` : ''} — ${a.formations.length} formation${a.formations.length === 1 ? '' : 's'} found. Play or scrub the piece to see it.`);
      await replayAnalysis(loaded.id, url, a, () => ({ time: player.time, playing: player.playing }));
    } catch (e) {
      L.notify(e instanceof DOMException && e.name === 'AbortError' ? 'Analysis stopped' : `Couldn't analyse: ${e instanceof Error ? e.message : e}`);
    } finally { setAnalysing(null); }
  };
  const movers = L.selectedFixtures.filter((f) => caps(f).hasPosition && f.position);
  const start = async () => {
    try { localStorage.setItem('lumen-camera', deviceId); } catch { /* ignore */ }
    try { await T.startCamera(deviceId); L.notify('Camera on — following people'); } catch { L.notify(T.error || 'Could not start the camera'); }
  };
  const startFile = async (f?: File) => { if (!f) return; await T.startFile(URL.createObjectURL(f)); L.notify(`Tracking people in ${f.name}`); };
  const startRehearsal = async () => {
    if (await startRehearsalTracking(L.show)) L.notify(`Tracking ${loaded?.name}'s rehearsal video — it follows the piece as it plays`);
    else L.notify('Load a piece that has a rehearsal video (Shows screen, or Load from show on Control)');
  };
  const followed = new Map<number, string>();
  setup.spots.forEach((s, i) => { if (s.enabled && s.mode === 'person' && s.personId != null) followed.set(s.personId, spotColors[i % spotColors.length]); });

  // Draw every person in their own colour (box, skeleton, number), groups, the stage outline and what's being drawn.
  useEffect(() => {
    const c = overlay.current, v = T.video; if (!c) return;
    const r = c.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
    c.width = r.width * dpr; c.height = r.height * dpr;
    const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, r.width, r.height);
    const vw = v?.videoWidth || 16, vh = v?.videoHeight || 9, k = Math.min(r.width / vw, r.height / vh);
    const ox = (r.width - vw * k) / 2, oy = (r.height - vh * k) / 2, X = (u: number) => ox + u * vw * k, Y = (q: number) => oy + q * vh * k;
    // Masked-out areas: dark with stripes.
    const drawPoly = (pts: [number, number][], closed: boolean) => { g.beginPath(); pts.forEach(([u, q], i) => (i ? g.lineTo(X(u), Y(q)) : g.moveTo(X(u), Y(q)))); if (closed) g.closePath(); };
    if (setup.maskInvert && (setup.masks || []).length) {
      // Inverted: darken everything outside the drawn areas; the areas themselves are what's tracked.
      g.beginPath(); g.rect(0, 0, r.width, r.height);
      for (const m of setup.masks || []) { m.forEach(([u, q], i) => (i ? g.lineTo(X(u), Y(q)) : g.moveTo(X(u), Y(q)))); g.closePath(); }
      g.fillStyle = '#000000b0'; g.fill('evenodd');
      for (const m of setup.masks || []) { drawPoly(m, true); g.strokeStyle = '#a3e635'; g.lineWidth = 1.5; g.stroke(); }
    }
    for (const m of setup.maskInvert ? [] : setup.masks || []) {
      drawPoly(m, true); g.fillStyle = '#000000a8'; g.fill();
      g.save(); drawPoly(m, true); g.clip(); g.strokeStyle = '#f8717155'; g.lineWidth = 1;
      for (let x = -r.height; x < r.width; x += 10) { g.beginPath(); g.moveTo(x, r.height); g.lineTo(x + r.height, 0); g.stroke(); }
      g.restore(); drawPoly(m, true); g.strokeStyle = '#f87171'; g.lineWidth = 1.5; g.stroke();
    }
    if (maskPts.length) {
      drawPoly(maskPts, false); g.strokeStyle = '#f87171'; g.lineWidth = 2; g.setLineDash([5, 3]); g.stroke(); g.setLineDash([]);
      maskPts.forEach(([u, q], i) => { g.fillStyle = i === 0 ? '#fff' : '#f87171'; g.beginPath(); g.arc(X(u), Y(q), i === 0 ? 6 : 4, 0, Math.PI * 2); g.fill(); });
    }
    // A 1 m grid on the floor, drawn through the calibration: if it lines up with the real floor, the calibration's good.
    if (showGrid && T.calibrated && mode !== 'calibrate') {
      const W = L.show.stage.width, D = L.show.stage.depth;
      g.strokeStyle = '#22d3ee44'; g.lineWidth = 1; g.beginPath();
      const line = (a: [number, number], b: [number, number]) => { for (let i = 0; i <= 20; i++) { const t = i / 20, p2 = T.toImage(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); if (!p2) return; if (i) g.lineTo(X(p2[0]), Y(p2[1])); else g.moveTo(X(p2[0]), Y(p2[1])); } };
      for (let x = Math.ceil(-W / 2); x <= W / 2; x++) line([x, 0], [x, -D]);
      for (let z = 0; z >= -D; z--) line([-W / 2, z], [W / 2, z]);
      g.stroke();
    }
    const allPts = mode === 'calibrate' ? calPts : setup.img || [];
    const quad = allPts.slice(0, 4);
    if (allPts.length) {
      g.strokeStyle = '#22d3ee'; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath();
      quad.forEach(([u, q], i) => (i ? g.lineTo(X(u), Y(q)) : g.moveTo(X(u), Y(q)))); if (quad.length === 4) g.closePath(); g.stroke(); g.setLineDash([]);
      allPts.forEach(([u, q], i) => { g.fillStyle = '#22d3ee'; g.beginPath(); g.arc(X(u), Y(q), 6, 0, Math.PI * 2); g.fill(); g.fillStyle = '#0b0d0c'; g.font = 'bold 9px sans-serif'; g.textAlign = 'center'; g.fillText(String(i + 1), X(u), Y(q) + 3); });
    }
    const small = T.people.length > 14;
    for (const p of T.people) {
      const col = p.color, on = followed.has(p.id) || sel === p.id;
      const bx = X(p.box.x), by = Y(p.box.y), bw = p.box.w * vw * k, bh = p.box.h * vh * k;
      // Box round each person in their own colour (dashed while hidden behind someone).
      if (p.fade < 0.03) continue; // left the stage: faded out
      // Their skeleton (arms, legs, body) in their colour, and a spot on the floor where their feet are — the feet
      // are the point that's tracked and where the lights go. Hidden behind someone: a dashed outline where they
      // are being held, until they step out again.
      const a0 = (p.held ? 0.55 : on ? 1 : 0.85) * p.fade;
      g.strokeStyle = col; g.lineWidth = 1; g.globalAlpha = a0 * (p.held ? 0.6 : 0.22);
      g.setLineDash(p.held ? [4, 3] : []); g.strokeRect(bx, by, bw, bh); g.setLineDash([]);
      if (!p.held && p.pose.length) {
        const lw = Math.max(1.5, Math.min(4, bh / 45)) * (on ? 1.4 : 1);
        g.lineCap = 'round'; g.lineJoin = 'round';
        // A dark edge under each bone so it reads on any background.
        for (const [pass, w, colr] of [[0, lw + 2, '#000000aa'], [1, lw, col]] as const) {
          g.globalAlpha = a0 * (pass ? 0.95 : 0.6); g.strokeStyle = colr; g.lineWidth = w; g.beginPath();
          for (const [a, b] of skeleton) { const A = p.pose[a], B = p.pose[b]; if (!A || !B || A.vis < 0.3 || B.vis < 0.3) continue; g.moveTo(X(A.u), Y(A.v)); g.lineTo(X(B.u), Y(B.v)); }
          g.stroke();
        }
        // Joints: head, hands, knees, feet.
        g.fillStyle = '#fff'; g.globalAlpha = a0 * 0.9;
        for (const j of [0, 15, 16, 25, 26, 27, 28]) { const q = p.pose[j]; if (!q || q.vis < 0.35) continue; g.beginPath(); g.arc(X(q.u), Y(q.v), j === 0 ? lw * 1.6 : lw * 0.9, 0, Math.PI * 2); g.fill(); }
      }
      const fx = X(p.u), fy = Y(p.v), rx = Math.max(7, Math.min(22, bw * 0.38)), ry = Math.max(3, rx * 0.35);
      // Feet hidden behind someone in front: a dashed spot where their size says they're standing.
      g.globalAlpha = a0; g.lineWidth = on ? 2.5 : 1.75;
      if (p.feetHidden) { g.setLineDash([2, 3]); g.beginPath(); g.moveTo(fx, by + bh); g.lineTo(fx, fy); g.stroke(); }
      g.beginPath(); g.ellipse(fx, fy, rx, ry, 0, 0, Math.PI * 2);
      g.fillStyle = followed.get(p.id) || col; g.globalAlpha = a0 * (p.feetHidden ? 0.2 : 0.45); g.fill();
      g.globalAlpha = a0; g.stroke(); g.setLineDash([]);
      const label = `${p.id}${p.name ? ' ' + p.name : ''}`;
      g.font = `bold ${small ? 10 : 12}px sans-serif`; g.textAlign = 'center';
      const tw = g.measureText(label).width + 8, th = small ? 14 : 17;
      g.fillStyle = col; g.fillRect(fx - tw / 2, fy + ry + 2, tw, th);
      g.fillStyle = '#0b0d0c'; g.fillText(label, fx, fy + ry + 2 + th - (small ? 3.5 : 4.5));
      g.globalAlpha = 1;
    }
    for (const gr of T.groups) {
      g.strokeStyle = gr.color; g.lineWidth = 2.5; g.setLineDash([10, 5]);
      g.strokeRect(X(gr.box.x), Y(gr.box.y), gr.box.w * vw * k, gr.box.h * vh * k); g.setLineDash([]);
      const label = `${gr.name} · ${gr.members.length}`;
      g.font = 'bold 12px sans-serif'; const tw = g.measureText(label).width + 10;
      g.fillStyle = gr.color; g.fillRect(X(gr.box.x), Y(gr.box.y + gr.box.h), tw, 18);
      g.fillStyle = '#0b0d0c'; g.fillText(label, X(gr.box.x) + 5, Y(gr.box.y + gr.box.h) + 13);
    }
    if (drag) {
      g.strokeStyle = '#f472b6'; g.fillStyle = '#f472b622'; g.lineWidth = 2; g.setLineDash([8, 4]);
      const x = X(Math.min(drag.u0, drag.u1)), y = Y(Math.min(drag.v0, drag.v1)), w = Math.abs(drag.u1 - drag.u0) * vw * k, h = Math.abs(drag.v1 - drag.v0) * vh * k;
      g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); g.setLineDash([]);
    }
  });

  const toPic = (e: { clientX: number; clientY: number }) => {
    const c = overlay.current, v = T.video; if (!c || !v) return null;
    const r = c.getBoundingClientRect(), vw = v.videoWidth || 16, vh = v.videoHeight || 9, k = Math.min(r.width / vw, r.height / vh);
    return { u: (e.clientX - r.left - (r.width - vw * k) / 2) / (vw * k), q: (e.clientY - r.top - (r.height - vh * k) / 2) / (vh * k) };
  };
  /** The person under the pointer (the smallest box that contains it — the one in front). */
  const personAt = (u: number, q: number) => T.people.filter((x) => u >= x.box.x - 0.005 && u <= x.box.x + x.box.w + 0.005 && q >= x.box.y - 0.01 && q <= x.box.y + x.box.h + 0.005).sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0];

  const down = (e: React.PointerEvent) => {
    const p = toPic(e); if (!p || p.u < 0 || p.u > 1 || p.q < 0 || p.q > 1) return;
    if (mode === 'group') { (e.target as Element).setPointerCapture(e.pointerId); setDrag({ u0: p.u, v0: p.q, u1: p.u, v1: p.q }); return; }
    if (mode === 'mask') {
      // Click the first point again (or press Enter) to close the shape.
      const c = overlay.current!.getBoundingClientRect(), vw = T.video!.videoWidth || 16, vh = T.video!.videoHeight || 9, kk = Math.min(c.width / vw, c.height / vh);
      if (maskPts.length >= 3 && Math.hypot((maskPts[0][0] - p.u) * vw * kk, (maskPts[0][1] - p.q) * vh * kk) < 10) { finishMask(); return; }
      setMaskPts([...maskPts, [p.u, p.q]]);
      return;
    }
    if (mode === 'calibrate') {
      const pts = [...calPts, [p.u, p.q] as [number, number]];
      // Four corners are enough; up to five more (edge middles, centre) make it more accurate. Enter finishes.
      if (pts.length >= 9) finishCalibration(pts);
      else { setCalPts(pts); if (pts.length === 4) setSetup((t) => ({ ...t, img: pts })); }
      return;
    }
    const who = personAt(p.u, p.q);
    if (mode === 'pick' && picking != null) {
      if (!who) { L.notify('Click on someone'); return; }
      setSetup((t) => ({ ...t, spots: t.spots.map((s) => (s.id === picking ? { ...s, mode: 'person', personId: who.id } : s)) }));
      setPicking(null); setMode(null); L.notify(`Following #${who.id}`);
      return;
    }
    setSel(who ? who.id : null); setNumberTo(null);
  };
  const move = (e: React.PointerEvent) => { if (!drag) return; const p = toPic(e); if (p) setDrag({ ...drag, u1: Math.max(0, Math.min(1, p.u)), v1: Math.max(0, Math.min(1, p.q)) }); };
  const up = () => {
    if (!drag) return;
    const box: Box = { x: Math.min(drag.u0, drag.u1), y: Math.min(drag.v0, drag.v1), w: Math.abs(drag.u1 - drag.u0), h: Math.abs(drag.v1 - drag.v0) };
    setDrag(null);
    if (box.w < 0.02 || box.h < 0.02) return;
    const g = T.addGroup(box);
    setMode(null);
    L.notify(g.members.length ? `${g.name}: ${g.members.length} ${g.members.length === 1 ? 'person' : 'people'} — the box now follows them` : `${g.name} drawn — nobody's feet are inside it yet`);
  };

  const followPerson = (id: number) => {
    if (!movers.length) { L.notify('Select the moving lights first (Control or Stage)'); return; }
    setSetup((t) => followWith(t, movers.map((m) => m.id), { mode: 'person', personId: id }));
    const dark = movers.filter((m) => getIntensity(m, L.prog) < 0.05);
    if (dark.length) L.setProg((p) => setIntensity(p, dark, 1));
    L.notify(`${movers.length} light${movers.length > 1 ? 's' : ''} following #${id}`);
  };
  const followGroup = (id: number, name: string) => {
    if (!movers.length) { L.notify('Select the moving lights first (Control or Stage)'); return; }
    setSetup((t) => followWith(t, movers.map((m) => m.id), { mode: 'group', groupId: id }, name));
    const dark = movers.filter((m) => getIntensity(m, L.prog) < 0.05);
    if (dark.length) L.setProg((p) => setIntensity(p, dark, 1));
    L.notify(`${movers.length} light${movers.length > 1 ? 's' : ''} following ${name}`);
  };

  const addSpot = () => {
    if (!movers.length) { L.notify('Select the moving lights to use as follow spots first (Control or Stage)'); return; }
    setSetup((t) => ({ ...t, spots: [...t.spots.map((s) => ({ ...s, fixtureIds: s.fixtureIds.filter((id) => !movers.some((m) => m.id === id)) })).filter((s) => s.fixtureIds.length), { id: Date.now(), name: `Follow spot ${t.spots.length + 1}`, fixtureIds: movers.map((f) => f.id), mode: T.people.length > 1 ? 'auto' : 'person', personId: T.people[0]?.id ?? null, enabled: true, part: 'feet' }] }));
  };
  const editSpot = (id: number, patch: Partial<FollowSpot>) => setSetup((t) => ({ ...t, spots: t.spots.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));

  const person = sel != null ? T.people.find((p) => p.id === sel) : undefined;
  const W = L.show.stage.width, D = L.show.stage.depth;
  return (
    <div className="page tracking-page">
      <PageHead eyebrow="CAMERA" title="Tracking" text="A camera high at the front of house (or a piece's rehearsal video) shows the stage. Kinelight finds every person separately, gives each their own number and colour, follows each body (arms, legs, feet) and where their feet are on the stage, holds anyone hidden behind someone until they step out, and keeps moving lights on them or on groups — about 20 times a second.">
        {T.running ? <Button variant="outline" onClick={() => T.stop()}><CameraOff size={15} />Stop</Button> : <>
          <select className="cam-select" value={deviceId} onChange={(e) => setDeviceId(e.target.value)} aria-label="Camera">
            <option value="">Default camera</option>
            {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}
          </select>
          <Button onClick={start} disabled={T.loading}><Camera size={15} />{T.loading ? 'Loading…' : 'Live camera'}</Button>
          <Button variant="outline" onClick={startRehearsal} disabled={T.loading} title={loaded?.rehearsal ? `Track ${loaded.name}'s rehearsal video in time with the piece` : 'Load a piece with a rehearsal video first'}><Clapperboard size={15} />Rehearsal video{loaded?.rehearsal ? ` · ${loaded.name}` : ''}</Button>
          <Button variant="ghost" onClick={() => fileIn.current?.click()} title="Any video file, looping"><Film size={15} />Other video</Button>
        </>}
        <input ref={fileIn} hidden type="file" accept="video/*" onChange={(e) => { startFile(e.target.files?.[0]); e.target.value = ''; }} />
      </PageHead>

      <div className="tracking-layout">
        <section className="panel cam-panel">
          <div className="cam-head">
            <strong className={'cam-live' + (T.running && !T.frozen ? ' on' : '') + (T.loading ? ' loading' : '')}><i />{T.running ? (T.frozen ? 'Paused — holding still' : <>Tracking <b>{T.fps}</b> fps</>) : T.loading ? 'Loading the tracker…' : 'Not tracking'}</strong>
            {T.running && T.stats.tiles > 0 && <span className="cam-stat" title={T.stats.sweep <= 1 ? 'The whole stage is looked at in one go, every frame' : `Each frame searches ${T.stats.tiles} areas of the picture; the whole stage is covered every ${T.stats.sweep} frames`}>{T.stats.detectMs + T.stats.poseMs} ms · {T.stats.sweep <= 1 ? 'whole stage every frame' : `whole stage every ${T.stats.sweep} frames`} · {T.people.filter((p) => p.fade > 0.5 && !p.held).length} on stage</span>}
            {T.source === 'rehearsal' && <span className="tag next">Rehearsal · follows the piece</span>}
            <span className={'tag ' + (T.calibrated ? 'live' : 'next')} title={T.calibrated ? `${T.calErrors.length} points · each lands within ${Math.round(Math.max(...T.calErrors) * 100)} cm of where it should` : ''}>{T.calibrated ? (T.calErrors.length > 4 ? `Calibrated ±${Math.max(1, Math.round((T.calErrors.reduce((a, b) => a + b, 0) / T.calErrors.length) * 100))} cm` : 'Calibrated') : 'Not calibrated'}</span>
            {T.guided && <span className="tag live" title="The piece's analysed rehearsal is checking numbers and placing anyone hidden">Rehearsal guide on{T.ghosts.length ? ` · ${T.ghosts.length} placed` : ''}</span>}
            <div className="cam-actions">
              <Button size="sm" variant={mode === 'calibrate' ? 'accent' : 'outline'} disabled={!T.running} onClick={() => { setMode(mode === 'calibrate' ? null : 'calibrate'); setCalPts([]); }}><ScanLine size={13} />{mode === 'calibrate' ? 'Cancel' : 'Calibrate'}</Button>
              {T.calibrated && <Button size="sm" variant={showGrid ? 'accent' : 'ghost'} onClick={() => setShowGrid(!showGrid)} title="A 1 m grid on the floor — if it lines up with the real floor, the calibration is good">Grid</Button>}
              <Button size="sm" variant={mode === 'group' ? 'accent' : 'outline'} disabled={!T.running} onClick={() => setMode(mode === 'group' ? null : 'group')} title="Drag a box round some people; it follows them across the stage"><BoxSelect size={13} />{mode === 'group' ? 'Cancel' : 'Draw group'}</Button>
              <Button size="sm" variant={mode === 'mask' ? 'accent' : 'outline'} disabled={!T.running} onClick={(e) => { (e.currentTarget as HTMLButtonElement).blur(); setMode(mode === 'mask' ? null : 'mask'); setMaskPts([]); }} title="Draw round an area to ignore — the video wall, the audience, a mirror, the wings"><EyeOff size={13} />{mode === 'mask' ? 'Cancel' : 'Mask'}</Button>
              {(setup.masks || []).length > 0 && <Button size="sm" variant={setup.maskInvert ? 'accent' : 'outline'} onClick={() => setSetup((t) => ({ ...t, maskInvert: !t.maskInvert }))} title="Inverted: only the areas you drew are tracked (draw round the stage floor) — everything else is ignored">Invert</Button>}
              <Button size="sm" variant="ghost" disabled={!T.running} onClick={() => { T.resetIds(); setSel(null); }} title="Number everyone again from 1, left to right"><RotateCcw size={13} />Renumber</Button>
            </div>
          </div>
          <div className={'cam-view' + (mode ? ' picking' : '') + (mode === 'group' ? ' drawing' : '')} ref={holder}>
            <canvas ref={overlay} onPointerDown={down} onPointerMove={move} onPointerUp={up} />
            {mode === 'calibrate' && <div className="cal-prompt">{calPts.length < 4 ? <>Click point {calPts.length + 1} of 4: <b>{calibrationNames[calPts.length]}</b>. Esc cancels.</> : <>For a finer fit, click point {calPts.length + 1}: <b>{calibrationNames[calPts.length]}</b> — or press <b>Enter</b> to finish with {calPts.length} points.</>}</div>}
            {mode === 'group' && <div className="cal-prompt group">Drag a box round the people in the group. The box then moves with them across the stage. Esc cancels.</div>}
            {mode === 'mask' && <div className="cal-prompt group">{setup.maskInvert ? 'Click round an area to track (e.g. the stage floor).' : 'Click round the area to ignore (the video wall, the audience…).'} Click the first point — or press Enter — to finish. Backspace undoes a point, Esc cancels.</div>}
            {mode === 'pick' && <div className="cal-prompt">Click the person this spot should follow.</div>}

            {!T.running && <Empty icon={<Camera size={20} />} title="Not tracking" text="Use a live camera (USB, or HDMI through a capture card) mounted high at the front of house — or the rehearsal video of the loaded piece, which plays in time with the track." />}
            {T.error && <p className="cam-error">{T.error}</p>}
          </div>
          <div className="cam-settings">
            <Slider label="Smooth" value={T.glide} min={0} max={1} step={0.01} onChange={(v) => T.set({ glide: v })} display={T.glide < 0.02 ? 'off' : `${Math.round(T.glide * 100)}`} />
            <Slider label="Tracking amount" value={setup.lightAmount ?? 1} min={0} max={1} step={0.01} onChange={(v) => setSetup((t) => ({ ...t, lightAmount: v }))} display={`${Math.round((setup.lightAmount ?? 1) * 100)}%`} />
            <Slider label="Light glide" value={setup.lightSmooth ?? 0.3} min={0} max={1} step={0.01} onChange={(v) => setSetup((t) => ({ ...t, lightSmooth: v }))} display={(setup.lightSmooth ?? 0.3) < 0.02 ? 'off' : `${Math.round((setup.lightSmooth ?? 0.3) * 100)}`} />
            <Slider label="Light lead" value={setup.lightLead ?? 0.15} min={0} max={0.6} step={0.01} onChange={(v) => setSetup((t) => ({ ...t, lightLead: v }))} display={(setup.lightLead ?? 0.15) < 0.01 ? 'off' : `${((setup.lightLead ?? 0.15)).toFixed(2)} s`} />
            <Slider label="Steadiness" value={T.smoothing} min={0} max={0.9} step={0.01} onChange={(v) => T.set({ smoothing: v })} display={T.smoothing < 0.2 ? 'raw' : `${Math.round(T.smoothing * 100)}`} />
            <Slider label="Confidence" value={T.minScore} min={0.2} max={0.9} step={0.01} onChange={(v) => T.set({ minScore: v })} display={`${Math.round(T.minScore * 100)}`} />
            <Slider label="Formation" value={T.formationSnap} min={0} max={1} step={0.05} onChange={(v) => T.set({ formationSnap: v })} display={T.formationSnap < 0.03 ? 'off' : `${Math.round(T.formationSnap * 100)}`} />
            <NumberField label={loaded ? `Dancers in ${loaded.name}` : 'Dancers'} min={0} max={60} step={1} value={loaded ? loaded.cast ?? setup.cast ?? 0 : setup.cast ?? 0} onChange={(v) => { const n = Math.max(0, Math.round(v)); if (loaded) L.setShow((s) => mapTracks(s, (t) => (t.id === loaded.id ? { ...t, cast: n } : t))); else setSetup((t) => ({ ...t, cast: n })); }} />
            <NumberField label="Performer height" suffix="m" step={0.05} min={1} max={2.3} value={T.personHeight} onChange={(v) => T.set({ personHeight: Math.max(1, v) })} />
            <label className="field-inline" title="RTMO finds everyone and their whole body in one go and was made for crowds (OpenMMLab, via Hugging Face). Classic is the older MediaPipe tracker.">Tracker<Segmented value={T.engine} onChange={(m) => T.configure({ engine: m })} options={[['rtmo', 'RTMO'], ['classic', 'Classic (slow)']]} /></label>
            <label className="field-inline" title={T.engine === 'rtmo' ? 'Best: RTMO-m (most accurate — needs a good graphics card; great for analysing a rehearsal). Fine: RTMO-s (more people, steadier bodies). Fast: RTMO-t (quicker on older Macs).' : 'Fine finds smaller, further-away people and reads bodies more accurately; Fast suits older Macs'}>Accuracy<Segmented value={T.model} onChange={(m) => T.configure({ model: m })} options={T.engine === 'rtmo' ? [['best', 'Best'], ['full', 'Fine'], ['lite', 'Fast']] : [['full', 'Fine'], ['lite', 'Fast']]} /></label>
            <label className="check" title="Much faster on Macs. If it ever finds nobody with this on, turn it off (Kinelight also falls back to the processor by itself if the graphics card can't run it)."><input type="checkbox" checked={T.useGpu} onChange={(e) => T.configure({ useGpu: e.target.checked })} />Graphics card{T.backend ? <small className="muted"> · running on {T.backend.toLowerCase()}</small> : null}</label>
            {T.running && T.engine === 'classic' && <p className="muted-note cam-tip warn">Classic is the old tracker and several times slower — <b>RTMO</b> looks at the whole stage in one go, about 20 times a second.</p>}
            {T.running && T.engine === 'rtmo' && T.backend === 'Processor' && T.stats.detectMs > 1500 && <p className="muted-note cam-tip warn">RTMO is running on the processor, which is slow. Tick <b>Graphics card</b>, or try <b>Fast</b> or the <b>Classic</b> tracker.</p>}
          </div>
          <details className="cal-corners">
            <summary>Calibration points and camera{T.camera ? ` · camera about ${T.camera.pos.y.toFixed(1)} m up, ${Math.max(0, T.camera.pos.z).toFixed(1)} m in front of the stage` : ''}</summary>
            <p className="muted-note">By default the corners of the stage deck. If you calibrate with tape marks instead, put their positions here (across, depth in metres).</p>
            {setup.stage.map(([x, z], i) => <div className="dims two" key={i}><NumberField label={`${i + 1} across`} suffix="m" step={0.25} value={x} onChange={(v) => setSetup((t) => ({ ...t, stageCustom: true, stage: t.stage.map((p, j) => (j === i ? [v, p[1]] : p)) as [number, number][] }))} /><NumberField label={`${i + 1} depth`} suffix="m" step={0.25} value={-z} onChange={(v) => setSetup((t) => ({ ...t, stageCustom: true, stage: t.stage.map((p, j) => (j === i ? [p[0], -v] : p)) as [number, number][] }))} /></div>)}
            <Button size="sm" variant="ghost" onClick={() => setSetup((t) => ({ ...t, stageCustom: false, stage: defaultTracking(L.show).stage }))}>Reset to the stage corners</Button>
          </details>
        </section>

        <aside className="tracking-side">
          <section className="panel track-map">
            <h3><Users size={14} />On stage{T.formationLabel && <small className="form-label" title="Dancers are pulled onto this shape by the Formation slider (moving dancers are left alone)">{T.formationLabel}</small>}</h3>
            <svg viewBox={`${-W / 2 - 1} ${-D - 1} ${W + 2} ${D + 3}`} className="track-plan">
              <rect x={-W / 2} y={-D} width={W} height={D} className="tp-deck" />
              {(() => {
                const f = T.formation; if (!f) return null;
                if (f.kind === 'rows') return <g className="tp-form">{f.rows.map((r, i) => <line key={'r' + i} x1={-W / 2} x2={W / 2} y1={r.z} y2={r.z} />)}{f.cols.map((c, i) => <line key={'c' + i} x1={c.x} x2={c.x} y1={-D} y2={0} />)}</g>;
                if (f.kind === 'line') return <g className="tp-form"><line x1={f.cx - f.dx * (f.length / 2 + 0.6)} y1={f.cz - f.dz * (f.length / 2 + 0.6)} x2={f.cx + f.dx * (f.length / 2 + 0.6)} y2={f.cz + f.dz * (f.length / 2 + 0.6)} /></g>;
                if (f.kind === 'circle') return <g className="tp-form"><circle cx={f.cx} cy={f.cz} r={f.r} /></g>;
                if (f.kind === 'shape') return <g className="tp-form"><polyline points={f.corners.map((c) => `${c.x},${c.z}`).join(' ')} /></g>;
                return null;
              })()}
              {T.groups.filter((g) => g.x != null).map((g) => { const ms = T.people.filter((p) => g.members.includes(p.id) && p.x != null); if (!ms.length) return null; const x0 = Math.min(...ms.map((p) => p.x!)) - 0.5, x1 = Math.max(...ms.map((p) => p.x!)) + 0.5, z0 = Math.min(...ms.map((p) => p.z!)) - 0.5, z1 = Math.max(...ms.map((p) => p.z!)) + 0.5; return <g key={'g' + g.id}><rect x={x0} y={z0} width={x1 - x0} height={z1 - z0} rx={0.3} className="tp-group" style={{ stroke: g.color }} /><text x={x0 + 0.1} y={z1 + 0.45} className="tp-gname" style={{ fill: g.color }}>{g.name}</text></g>; })}
              {[...L.engine.follow.entries()].map(([fid, t]) => { const f = L.show.fixtures.find((x) => x.id === fid); return f?.position ? <line key={fid} x1={f.position.x} y1={f.position.z} x2={t.x} y2={t.z} className="tp-beam" /> : null; })}
              {T.people.filter((p) => p.x != null && p.fade > 0.3).map((p) => <g key={p.id} transform={`translate(${p.x} ${p.z})`} onClick={() => setSel(p.id)} style={{ cursor: 'pointer', opacity: p.held ? 0.5 : 1 }}><circle r={T.people.length > 14 ? 0.26 : 0.35} style={{ fill: p.feetHidden ? 'none' : p.color, stroke: sel === p.id ? '#fff' : p.color, strokeWidth: 0.08 }} /><text y={0.13} className="tp-id" style={{ fontSize: T.people.length > 14 ? 0.3 : 0.42 }}>{p.id}</text></g>)}
            </svg>
            {!T.calibrated && <p className="muted-note">Calibrate to see where people are standing.</p>}
            {T.formation && <Button size="sm" variant="outline" onClick={() => { const g = T.groupsFromFormation(); L.notify(g.length ? `Made ${g.length} groups: ${g.map((x) => x.name).join(', ')} — lights can follow each one` : 'Nobody to group yet'); }} title="One group per row, or per arm of a V / M / W — then put lights on each"><BoxSelect size={13} />Groups from {T.formationLabel.split(' ·')[0]}</Button>}
          </section>

          {loaded?.rehearsal && <section className="panel spots-panel analysis-card">
            <div className="spots-head"><h3><Clapperboard size={14} />Rehearsal · {loaded.name}</h3>
              {!analysing && <Button size="sm" variant={loaded.analysis ? 'ghost' : 'accent'} onClick={() => analyse()} title={loaded.analysis ? 'Another pass, looking at the moments in between the last one — merged with what was there, so the tracking gets finer and more exact each time' : 'Go through the whole rehearsal video at full quality and save where everyone is — playing or scrubbing the piece then shows it exactly'}>{loaded.analysis ? 'Improve' : 'Analyse video'}</Button>}
              {!analysing && loaded.analysis && <Button size="sm" variant="ghost" onClick={() => analyse(true)} title="Throw the analysis away and analyse from scratch (e.g. after re-calibrating)">Start over</Button>}
            </div>
            {analysing ? <div className="an-progress">
              <div className="an-bar"><i style={{ width: `${Math.round(analysing.done * 100)}%` }} /></div>
              <span>{Math.round(analysing.done * 100)}%{analysing.left > 2 ? ` · about ${analysing.left > 90 ? `${Math.round(analysing.left / 60)} min` : `${Math.round(analysing.left)} s`} left` : ''}</span>
              <Button size="sm" variant="ghost" onClick={() => analysing.stop.abort()}>Stop</Button>
            </div> : loaded.analysis ? <>
              <p className="an-status">{T.replay ? 'Replaying the analysis' : 'Analysed'} · {loaded.analysis.dancers} dancers · pass {loaded.analysis.passes || 1} · {new Date(loaded.analysis.madeAt).toLocaleDateString()}</p>
              <label className="check-inline" title="Each time the piece's tracking is shown, Kinelight makes another pass in the background (up to 6) and merges it in — so it gets more exact every time you view it">
                <input type="checkbox" defaultChecked={keepImproving.on} onChange={(e) => { keepImproving.on = e.target.checked; if (!e.target.checked) keepImproving.busy?.stop.abort(); }} />Keep improving
                {ki && <span className="an-ki">pass {ki.pass} · {Math.round(ki.done * 100)}%</span>}
              </label>
              <SteadyCheck pieceId={loaded.id} fps={loaded.fps} />
              {loaded.analysis.formations.length > 0 && <div className="an-forms">{loaded.analysis.formations.map((f, i) => <button key={i} onClick={() => player.seek(f.from)} title="Jump there">{smpte(f.from, loaded.fps).slice(3, 8)} <b>{f.label}</b></button>)}</div>}
            </> : null}
          </section>}

          {person && <section className="panel person-card" style={{ '--pc': person.color } as React.CSSProperties}>
            <div className="spots-head"><h3><User size={14} /><i className="pc-dot" />Person #{person.id}{person.held ? ' · hidden' : ''}</h3><button className="mini-btn" onClick={() => setSel(null)} aria-label="Close"><X size={12} /></button></div>
            <input className="spot-name" placeholder="Name (e.g. Amy, Lead)" value={T.names.get(person.id) || ''} onChange={(e) => T.setName(person.id, e.target.value)} aria-label="Person's name" />
            <div className="spot-person">
              <NumberField label="Number" min={1} step={1} value={numberTo ?? person.id} onChange={(v) => setNumberTo(Math.max(1, Math.round(v)))} />
              <Button size="sm" variant="outline" disabled={numberTo == null || numberTo === person.id} onClick={() => { const to = numberTo!; const swap = T.people.some((p) => p.id === to); T.setNumber(person.id, to); setSel(to); setNumberTo(null); L.notify(swap ? `Swapped #${person.id} and #${to}` : `Now #${to}`); }} title="If two people got mixed up, give this one the other's number — they swap">Set</Button>
            </div>
            <Button size="sm" onClick={() => followPerson(person.id)} disabled={!movers.length} title={movers.length ? '' : 'Select moving lights first'}><Crosshair size={13} />Follow with selected lights{movers.length ? ` (${movers.length})` : ''}</Button>
            {T.replay && replaying.a && <Button size="sm" variant="ghost" onClick={() => {
              // From now until they next leave: that wasn't a dancer (a shadow, a reflection, someone in the wings).
              const t = player.time, F = replaying.a!.frames; let end = t;
              for (const f of F) { if (f.t < t) continue; if (f.p.some((r) => r[0] === person.id)) end = f.t; else if (f.t - end > 0.35) break; }
              fixAnalysis({ remove: { id: person.id, from: t - 0.1, to: end + 0.1 } }); setSel(null); L.notify(`Took #${person.id} out until ${smpte(end, loaded?.fps || 25).slice(3, 8)}`);
            }} title="This isn't a dancer (a shadow, a reflection, someone in the wings) — take them out of the analysis until they next leave">Not a person</Button>}
          </section>}

          <section className="panel spots-panel">
            <div className="spots-head"><h3><BoxSelect size={14} />Groups</h3><Button size="sm" variant={mode === 'group' ? 'accent' : 'outline'} disabled={!T.running} onClick={() => setMode(mode === 'group' ? null : 'group')}><Plus size={13} />Draw</Button></div>
            {T.groups.map((g) => (
              <div className="tgroup" key={g.id} style={{ '--g': g.color } as React.CSSProperties} onContextMenu={(e) => L.openMenu(e, g.name, [
                { label: movers.length ? `Follow with the ${movers.length} selected lights` : 'Follow (select moving lights first)', disabled: !movers.length, run: () => followGroup(g.id, g.name) },
                'sep',
                { label: `Delete ${g.name}`, danger: true, run: () => T.removeGroup(g.id) },
              ])}>
                <i className="pc-dot sq" style={{ '--pc': g.color } as React.CSSProperties} />
                <input className="spot-name" value={g.name} onChange={(e) => T.renameGroup(g.id, e.target.value)} aria-label="Group name" />
                <span className="tg-count" title={g.members.map((m) => `#${m}`).join(' ')}>{g.members.length}</span>
                <button className="mini-btn" disabled={!movers.length} onClick={() => followGroup(g.id, g.name)} title={movers.length ? `Follow ${g.name} with the ${movers.length} selected lights` : 'Select moving lights first'}><Crosshair size={12} /></button>
                <button className="mini-btn danger" onClick={() => T.removeGroup(g.id)} aria-label="Delete group"><Trash2 size={12} /></button>
              </div>
            ))}
          </section>

          {(setup.masks || []).length > 0 && <section className="panel spots-panel">
            <div className="spots-head"><h3><EyeOff size={14} />{setup.maskInvert ? 'Only tracking inside' : 'Masked out'}</h3><Button size="sm" variant="ghost" onClick={() => setSetup((t) => ({ ...t, masks: [] }))}>Clear all</Button></div>
            {(setup.masks || []).map((m, i) => <div className="tgroup" key={i} style={{ '--g': '#f87171' } as React.CSSProperties}><span className="spot-name mask-name">Area {i + 1} · {m.length} points</span><button className="mini-btn danger" onClick={() => setSetup((t) => ({ ...t, masks: (t.masks || []).filter((_, j) => j !== i) }))} aria-label="Remove this mask"><Trash2 size={12} /></button></div>)}
          </section>}

          <section className="panel spots-panel">
            <div className="spots-head"><h3><Crosshair size={14} />Follow spots</h3><Button size="sm" onClick={addSpot} title="Uses the moving lights selected now"><Plus size={13} />From selection{movers.length ? ` (${movers.length})` : ''}</Button></div>
            {setup.spots.map((s, i) => (
              <div className={'spot' + (s.enabled ? ' on' : '')} key={s.id} style={{ '--g': spotColors[i % spotColors.length] } as React.CSSProperties} onContextMenu={(e) => L.openMenu(e, s.name, [
                { label: s.enabled ? 'Turn off' : 'Turn on', run: () => editSpot(s.id, { enabled: !s.enabled }) },
                { label: `Select its ${s.fixtureIds.length} lights`, run: () => L.select(s.fixtureIds) },
                'sep',
                { label: `${s.mode === 'auto' ? '✓ ' : ''}Follow everyone`, run: () => editSpot(s.id, { mode: 'auto' }) },
                { label: `${s.mode === 'centre' ? '✓ ' : ''}Centre of everyone`, run: () => editSpot(s.id, { mode: 'centre' }) },
                ...T.people.slice(0, 8).map((p) => ({ label: `${s.mode === 'person' && s.personId === p.id ? '✓ ' : ''}Follow #${p.id}${p.name ? ' ' + p.name : ''}`, run: () => editSpot(s.id, { mode: 'person', personId: p.id }) })),
                ...T.groups.slice(0, 6).map((g) => ({ label: `${s.mode === 'group' && s.groupId === g.id ? '✓ ' : ''}Follow group ${g.name}`, run: () => editSpot(s.id, { mode: 'group', groupId: g.id }) })),
                'sep',
                { label: 'Rename…', run: () => { const n = window.prompt('Follow spot name', s.name); if (n?.trim()) editSpot(s.id, { name: n.trim() }); } },
                { label: `Delete ${s.name}`, danger: true, run: () => setSetup((t) => ({ ...t, spots: t.spots.filter((x) => x.id !== s.id) })) },
              ])}>
                <div className="spot-top">
                  <label className="switch"><input type="checkbox" checked={s.enabled} onChange={(e) => editSpot(s.id, { enabled: e.target.checked })} /><span /></label>
                  <input className="spot-name" value={s.name} onChange={(e) => editSpot(s.id, { name: e.target.value })} aria-label="Follow spot name" />
                  <button className="mini-btn" onClick={() => L.select(s.fixtureIds)} title="Select its lights">{s.fixtureIds.length}</button>
                  <button className="mini-btn danger" onClick={() => setSetup((t) => ({ ...t, spots: t.spots.filter((x) => x.id !== s.id) }))} aria-label="Delete follow spot"><Trash2 size={12} /></button>
                </div>
                <Segmented value={s.mode} onChange={(m) => editSpot(s.id, { mode: m, groupId: m === 'group' ? s.groupId ?? T.groups[0]?.id ?? null : s.groupId })} options={[['auto', 'Everyone'], ['person', 'Person'], ['group', 'Group'], ['centre', 'Middle']]} />
                {s.mode === 'person' && <div className="spot-person">
                  <select value={s.personId ?? ''} onChange={(e) => editSpot(s.id, { personId: e.target.value ? Number(e.target.value) : null })} aria-label="Person to follow">
                    <option value="">Choose…</option>
                    {T.people.map((p) => <option key={p.id} value={p.id}>#{p.id}{p.name ? ` ${p.name}` : ''}</option>)}
                    {s.personId != null && !T.people.some((p) => p.id === s.personId) && <option value={s.personId}>#{s.personId} (not in view)</option>}
                  </select>
                  <Button size="sm" variant={picking === s.id ? 'accent' : 'outline'} disabled={!T.running} onClick={() => { const on = picking !== s.id; setPicking(on ? s.id : null); setMode(on ? 'pick' : null); }}>{picking === s.id ? 'Click a person…' : 'Pick in picture'}</Button>
                </div>}
                {s.mode === 'group' && <div className="spot-person">
                  <select value={s.groupId ?? ''} onChange={(e) => editSpot(s.id, { groupId: e.target.value ? Number(e.target.value) : null })} aria-label="Group to follow">
                    <option value="">{T.groups.length ? 'Choose…' : 'Draw a group first'}</option>
                    {T.groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.members.length})</option>)}
                  </select>
                  {s.fixtureIds.length > 1 && <label className="check" title="Share the lights across the group's people (off: all on its middle)"><input type="checkbox" checked={s.spread !== false} onChange={(e) => editSpot(s.id, { spread: e.target.checked })} />Share out</label>}
                </div>}
                <p className="muted-note">Aims at their feet.</p>
              </div>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}

