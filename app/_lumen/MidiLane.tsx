'use client';
/** The MIDI lane on a piece's timeline: recorded controller moves, drawn as their curve, and the editor for one. */
import { useRef, useState } from 'react';
import { useLumen } from './context';
import { targetLabel, type MidiTarget } from './midi';
import type { TimelineEvent } from './types';
import { simplify } from './midiCurve';

type Pts = [number, number][];
const r2 = (n: number) => Math.round(n * 100) / 100, r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Inside the event's pill: the fader's curve, or a filled bar for a held button. */
export function MidiCurve({ ev }: { ev: TimelineEvent }) {
  const pts = ev.midi?.pts;
  if (!pts?.length) return <svg className="tl-midi-curve press" viewBox="0 0 100 10" preserveAspectRatio="none"><rect x="0" y="1" width="100" height="9" /></svg>;
  const len = Math.max(0.05, pts.at(-1)![0]);
  const d = pts.map(([t, v], i) => `${i ? 'L' : 'M'}${(t / len) * 100} ${10 - v * 9}`).join(' ');
  return <svg className="tl-midi-curve" viewBox="0 0 100 10" preserveAspectRatio="none"><path d={`${d} L100 10 L0 10 Z`} className="fill" /><path d={d} className="line" /></svg>;
}

/**
 * Editing a recorded control (the event inspector): its name, what it does, and for a fader its curve — drag a point
 * up or down, double-click a point to take it out, double-click the line to add one — with scale, set-all, smooth and
 * length. For a button: how long it's held.
 */
export function MidiEventEdit({ ev, update }: { ev: TimelineEvent; update: (p: Partial<TimelineEvent>) => void }) {
  const L = useLumen();
  const m = ev.midi!;
  const pts = m.pts || [];
  const len = pts.length ? Math.max(0.05, pts.at(-1)![0]) : ev.duration || 0.1;
  const setPts = (p: Pts) => { const s = [...p].sort((a, b) => a[0] - b[0]).map(([t, v]) => [r2(Math.max(0, t)), r3(Math.max(0, Math.min(1, v)))] as [number, number]); update({ midi: { ...m, pts: s }, duration: Math.max(0.05, s.at(-1)?.[0] ?? 0.05) }); };
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const W = 300, H = 90, X = (t: number) => (t / len) * W, Y = (v: number) => H - v * H;
  const at = (e: { clientX: number; clientY: number }) => { const r = svg.current!.getBoundingClientRect(); return { t: ((e.clientX - r.left) / r.width) * len, v: 1 - (e.clientY - r.top) / r.height }; };
  const down = (i: number) => (e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault(); setDrag(i);
    const first = i === 0, last = i === pts.length - 1;
    const move = (ev2: PointerEvent) => { const p = at(ev2); const next = pts.map((q) => [...q] as [number, number]); next[i][1] = p.v;
      // Inner points slide in time too (between their neighbours); the first and last stay at the ends.
      if (!first && !last) next[i][0] = Math.max(pts[i - 1][0] + 0.01, Math.min(pts[i + 1][0] - 0.01, p.t));
      setPts(next); };
    const up = () => { setDrag(null); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const what = (() => { try { return targetLabel(L, m.target as MidiTarget); } catch { return 'a control'; } })();
  return <div className="midi-ev-edit">
    <label>Name<input value={m.name} onChange={(e) => update({ midi: { ...m, name: e.target.value } })} /></label>
    <span className="muted-note" title="What it does when it plays back">Does: {what}</span>
    {m.press ? <label title="How long the button is held (a flash lasts this long)">Held (s)<input type="number" min={0.05} step={0.05} value={ev.duration ?? 0.1} onChange={(e) => update({ duration: Math.max(0.05, Number(e.target.value) || 0.05) })} /></label> : <>
      <svg ref={svg} className="midi-ev-graph" viewBox={`0 0 ${W} ${H}`} width={W} height={H}
        onDoubleClick={(e) => { const p = at(e); if (p.t <= 0 || p.t >= len) return; setPts([...pts, [p.t, p.v]]); }}>
        {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={0} x2={W} y1={Y(g)} y2={Y(g)} className="grid" />)}
        <polyline points={pts.map(([t, v]) => `${X(t)},${Y(v)}`).join(' ')} className="line" />
        {pts.map(([t, v], i) => <circle key={i} cx={X(t)} cy={Y(v)} r={drag === i ? 6 : 4.5} className={drag === i ? 'on' : ''} onPointerDown={down(i)}
          onDoubleClick={(e) => { e.stopPropagation(); if (pts.length > 2 && i > 0 && i < pts.length - 1) setPts(pts.filter((_, j) => j !== i)); }}>
          <title>{`${r2(t)} s · ${Math.round(v * 100)}%`}</title></circle>)}
      </svg>
      <small className="muted-note">{pts.length} points · drag one up or down · double-click the line to add one, a point to take it out</small>
      <div className="midi-ev-tools">
        <button className="mini-btn" onClick={() => setPts(pts.map(([t, v]) => [t, v * 0.9]))} title="Everything 10% lower">−10%</button>
        <button className="mini-btn" onClick={() => setPts(pts.map(([t, v]) => [t, v * 1.1]))} title="Everything 10% higher">+10%</button>
        <button className="mini-btn" onClick={() => { const s = window.prompt('Set the whole move to this level (0–100 %)', String(Math.round((pts.at(-1)?.[1] ?? 0) * 100))); if (s == null) return; const v = Math.max(0, Math.min(100, Number(s) || 0)) / 100; setPts([[0, v], [len, v]]); }} title="One flat level for the whole length">Set all…</button>
        <button className="mini-btn" onClick={() => setPts(simplify(pts))} title="Fewer points, same shape — easier to edit">Smooth</button>
        <label title="Make the move faster or slower: its length in seconds">Length (s)<input type="number" min={0.05} step={0.1} value={r2(len)} onChange={(e) => { const n = Math.max(0.05, Number(e.target.value) || 0.05); setPts(pts.map(([t, v]) => [(t / len) * n, v])); }} /></label>
      </div>
    </>}
  </div>;
}
