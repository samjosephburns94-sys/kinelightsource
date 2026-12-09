'use client';
import { FxHost } from './VideoFxPanel';
import { MidiCurve, MidiEventEdit } from './MidiLane';
import { BoxSelect, Hand, MousePointer2, Rows3, Copy, Search, Circle, ExternalLink, MonitorPlay, Music, Pause, Play, Plus, Power, SkipBack, Square, Trash2, Upload, Video, Wand2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLumen } from './context';
import { LevelCtl } from './LevelCtl';
import { LOCKED_TIP, useShowLock } from './showLock';
import { followSummary } from './followspots';
import { mediaUrl } from './media';
import { outputs, wallLevel } from './outputs';
import { player } from './player';
import { followClock } from './videoSync';
import { tracker } from './tracking';
import { detectTempo, laneInfo, peaksOf, rowsOf, smpte, snapTime } from './timeline';
import { beatAt, beatMapOf, blankBeats, isBarStart, sectionAt } from './beats';
import { makeWaveform, useWave, useWaveStatus } from './waveform';
import RenameCuePop from './RenameCuePop';
import { isSfx, chanAddress, channelSummary, channelUse, chanUseLabels, eventChannels, isFiring, outputChannels, sfxConfig } from './sfx';
import type { LxChange, SpotifyAction, TimelineEvent, Track } from './types';
import { SPOTIFY_ACTIONS, stepLabel } from './runningOrder';
import { SpotifyEdit } from './SpotifyEdit';

/** Lanes whose events take something to a level (and back after a length): video map, video wall, the piece's sound. */
const isLevel = (k: string) => k === 'videoMap' || k === 'videoWall' || k === 'sound';
import { Button, Segmented } from './ui';

type Snap = 'off' | 'beat' | 'bar' | 'frame';

export function usePlayerTime() {
  return useSyncExternalStore((fn) => player.subscribe(fn), () => `${player.time.toFixed(2)}|${player.playing}|${player.recording}|${player.media ? 1 : 0}`, () => '0|false|false|0');
}

export type MediaSlot = 'audio' | 'video' | 'rehearsal';
export function TrackHeader({ track, edit, onAdd, onChoose, onRemove, onTrack, onDelete }: { track: Track; edit: (p: Partial<Track>) => void; onAdd: (slot: MediaSlot) => void; /** Pick a file already in Media (the Media panel, searchable). */ onChoose?: (slot: MediaSlot) => void; onRemove: (slot: MediaSlot) => void; onTrack: () => void; onDelete: () => void }) {
  const L = useLumen();
  const [detecting, setDetecting] = useState(false);
  async function redetect() {
    const id = track.audio?.mediaId || track.video?.mediaId; if (!id) return;
    setDetecting(true);
    try {
      const url = await mediaUrl(id); if (!url) return;
      const ctx = new AudioContext();
      const buf = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
      ctx.close();
      const t = await detectTempo(buf);
      if (t) { edit({ bpm: Math.round(t.bpm * 10) / 10, beatOffset: Math.round(t.offset * 1000) / 1000, peaks: track.peaks || peaksOf(buf) }); L.notify(`About ${Math.round(t.bpm)} BPM`); }
    } catch { L.notify('Could not analyse this track'); } finally { setDetecting(false); }
  }
  return (
    <div className="track-head">
      <input className="track-name" value={track.name} onChange={(e) => edit({ name: e.target.value })} aria-label="Track name" />
      <div className="media-slots">
        {([
          ['audio', Music, 'Song', 'The music — the clock for the timeline', track.audio],
          ['video', MonitorPlay, 'Back-wall video', 'Plays on the video wall, in time with the song', track.video],
          ['rehearsal', Video, 'Rehearsal video', 'A recording of the piece, for setting up tracking', track.rehearsal],
        ] as [MediaSlot, typeof Music, string, string, Track['audio']][]).map(([slot, Icon, title, hint, ref]) => (
          <div className={'media-slot' + (ref ? ' filled' : '')} key={slot}>
            <Icon size={16} />
            <div><strong>{title}</strong><small title={ref?.name}>{ref ? `${ref.name} · ${smpte(ref.duration, track.fps).slice(3, 8)}` : hint}</small></div>
            {ref && (slot === 'audio' || (slot === 'video' && !track.audio)) && <LevelCtl compact mediaId={ref.mediaId} />}
            {ref ? <div className="slot-actions">
              {slot === 'rehearsal' && <button className="link-btn" onClick={onTrack} title="Track the people in this video, in time with the song">Track it</button>}
              {onChoose && <button className="link-btn" onClick={() => onChoose(slot)} title="Pick another file from Media">Choose</button>}
              <button className="link-btn" onClick={() => onAdd(slot)} title="Upload a different file">Upload</button>
              <button className="link-btn danger" onClick={() => onRemove(slot)} aria-label={`Remove ${title}`}>Remove</button>
            </div> : <div className="slot-actions">
              {onChoose && <Button size="sm" variant="outline" onClick={() => onChoose(slot)} title="Pick a file already in Media — search by name"><Search size={13} />Choose</Button>}
              <Button size="sm" variant="outline" onClick={() => onAdd(slot)} title="Upload a file from this Mac"><Upload size={13} />Upload</Button>
            </div>}
          </div>
        ))}
      </div>
      <div className="track-fields">
        {!track.audio && track.video && <span className="muted-note">No song — the back-wall video’s sound is used.</span>}
        {track.video && track.audio && <label>Video offset<input type="number" step={0.04} value={track.videoOffset || 0} onChange={(e) => edit({ videoOffset: Number(e.target.value) })} />s</label>}
        <label>BPM<input type="number" step={0.1} min={30} max={300} value={track.bpm ?? ''} placeholder="—" onChange={(e) => edit({ bpm: e.target.value ? Number(e.target.value) : null })} /></label>
        <label>First beat<input type="number" step={0.01} value={track.beatOffset || 0} onChange={(e) => edit({ beatOffset: Number(e.target.value) })} />s</label>
        {(track.audio || track.video) && <Button size="sm" variant="ghost" onClick={redetect} disabled={detecting}><Wand2 size={13} />{detecting ? 'Listening…' : 'Detect'}</Button>}
        {(() => { const map = beatMapOf(track); return map ? <span className="muted-note" title="From Media › Analyse track. The beat grid, snapping and the show tempo follow the track's real beats; BPM and First beat above are only used if the analysis is removed.">Analysed: {map.sections.length} tempo section{map.sections.length === 1 ? '' : 's'} — the grid follows the real beats</span> : null; })()}
        <label className="check" title="When this piece's first cue runs with GO, the track starts playing"><input type="checkbox" checked={track.autoplay !== false} onChange={(e) => edit({ autoplay: e.target.checked })} />Play with first cue</label>
        <label className="check"><input type="checkbox" checked={!!track.useTempo} onChange={(e) => edit({ useTempo: e.target.checked })} />Drive the show tempo</label>
        <label>Frames<select value={track.fps} onChange={(e) => edit({ fps: Number(e.target.value) as Track['fps'] })}><option value={24}>24</option><option value={25}>25</option><option value={30}>30</option></select></label>
        <Button size="sm" variant="ghost" onClick={onDelete}><Trash2 size={13} />Delete piece</Button>
      </div>
    </div>
  );
}

const LANE_H = 44;
/** The copied timeline event (shared by every timeline, so you can copy in one piece and paste in another). */
let timelineClip: TimelineEvent | null = null;
const fxActions: [NonNullable<TimelineEvent['fxAction']>, string][] = [['stop', 'Stop effects'], ['pause', 'Pause effects'], ['slow', 'Slow down ×2'], ['fast', 'Speed up ×2']];

export function Timeline({ track, editTrack, compact, initialSel = null }: { track: Track; editTrack: (fn: (t: Track) => Track) => void; compact?: boolean; initialSel?: number | null }) {
  const L = useLumen();
  // Show mode: nothing on the timeline can be clicked or dragged, so the show can't be moved by a slip of the mouse (showLock.ts).
  const locked = useShowLock();
  usePlayerTime();
  const [zoom, setZoom] = useState(compact ? 60 : 40);
  // Control (compact): the playhead stays in the middle — half a window of room before the start and after the end,
  // and the timeline follows the playhead until you move it yourself (then "Back to the playhead" brings it back).
  const [viewW, setViewW] = useState(0);
  const pad = compact ? Math.round(viewW / 2) : 0;
  const padRef = useRef(0); padRef.current = pad;
  const [follow, setFollow] = useState(true);
  // A "show this many seconds" button: sets the zoom so the window holds that long, and keeps the playhead in the middle.
  const [span, setSpan] = useState<number | null>(null);
  const showSpan = (secs: number) => {
    if (span === secs) { setSpan(null); return; }
    const w = scroller.current?.clientWidth || 1000;
    setZoom(Math.max(8, Math.min(800, w / secs))); setSpan(secs); setFollow(true);
  };
  const followRef = useRef(true); followRef.current = follow;
  const ourScroll = useRef<number | null>(null);
  const off = new Set(track.lanesOff || []);
  const toggleLane = (k: TimelineEvent['kind']) => editTrack((tr) => { const o = new Set(tr.lanesOff || []); if (o.has(k)) o.delete(k); else o.add(k); return { ...tr, lanesOff: [...o] }; });
  // Scroll (or a trackpad pinch) zooms in and out round the pointer, for placing events to the frame.
  // Shift + scroll, or a sideways swipe, moves along the track.
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) return;
      e.preventDefault(); setSpan(null);
      const r = el.getBoundingClientRect(), x = e.clientX - r.left;
      setZoom((z) => { const nz = Math.max(8, Math.min(800, z * Math.exp(-e.deltaY * 0.004))); const pd = padRef.current, at = (x + el.scrollLeft - pd) / z; requestAnimationFrame(() => { if (!(compact && followRef.current)) el.scrollLeft = Math.max(0, at * nz + pd - x); }); return nz; });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  const [snap, setSnap] = useState<Snap>('off');
  const [sel, setSelOne] = useState<number | null>(initialSel);
  // Selection tools: the arrow picks one event (shift-click adds more); the box draws over several to pick them all.
  const [tool, setTool] = useState<'arrow' | 'box' | 'hand'>('arrow');
  const [panning, setPanning] = useState(false);
  /** Drag the timeline left and right: with the Hand tool, or with the middle mouse button whatever tool is on. */
  const pan = (e: React.PointerEvent) => {
    if (!(e.button === 1 || (tool === 'hand' && e.button === 0))) return;
    const sc = scroller.current; if (!sc) return;
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX, y0 = e.clientY, left0 = sc.scrollLeft, top0 = sc.scrollTop;
    setPanning(true);
    const move = (m: PointerEvent) => { sc.scrollLeft = left0 - (m.clientX - x0); sc.scrollTop = top0 - (m.clientY - y0); };
    const up = () => { setPanning(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const [multi, setMulti] = useState<number[]>([]);
  const [marq, setMarq] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const setSel = (id: number | null) => { setSelOne(id); setMulti([]); };
  const picked = multi.length ? multi : sel != null ? [sel] : [];
  useEffect(() => { const f = () => { setSelOne(null); setMulti([]); setMarq(null); }; window.addEventListener('kinelight-clear', f); return () => window.removeEventListener('kinelight-clear', f); }, []);
  const isPicked = (id: number) => (multi.length ? multi.includes(id) : sel === id);
  const togglePick = (id: number) => { const cur = multi.length ? multi : sel != null ? [sel] : []; const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]; setMulti(next.length > 1 ? next : []); setSelOne(next.length === 1 ? next[0] : next.length ? id : null); };
  const [pick, setPick] = useState<Record<string, number | ''>>({});
  const [fxPick, setFxPick] = useState<NonNullable<TimelineEvent['fxAction']>>('stop');
  const [spPick, setSpPick] = useState<SpotifyAction>('fadeIn');
  const scroller = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLCanvasElement>(null);
  const t = player.time, dur = Math.max(track.duration, player.duration, 1);
  const width = Math.max(600, dur * zoom);
  const cues = L.cues.list.filter((c) => c.trackId === track.id), looks = L.show.looks.filter((l) => l.showId === L.show.activeShow);
  const pyros = L.show.fixtures.filter(isSfx);
  const selected = track.events.find((e) => e.id === sel) || null;
  const setEvents = (fn: (ev: TimelineEvent[]) => TimelineEvent[]) => editTrack((tr) => ({ ...tr, events: fn(tr.events) }));

  // Waveform: drawn for the part that's in view, pixel by pixel, from the detailed waveform of the file (the lowest and
  // highest sample in each pixel, with the loudness inside) — the saved overview stands in until that's ready.
  const waveId = (track.audio || track.video)?.mediaId;
  const hiWave = useWave(waveId), waveSt = useWaveStatus(waveId);
  const drawWave = useRef<() => void>(() => {});
  drawWave.current = () => {
    const c = wave.current, sc = scroller.current; if (!c || !sc) return;
    const h = c.parentElement?.clientHeight || 80, dpr = window.devicePixelRatio || 1;
    const vw = Math.max(1, Math.min(sc.clientWidth, width)), left = Math.max(0, Math.min(sc.scrollLeft - padRef.current, Math.max(0, width - vw)));
    const W = Math.round(vw * dpr), H = Math.round(h * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    c.style.width = `${vw}px`; c.style.height = `${h}px`; c.style.left = `${left}px`;
    const g = c.getContext('2d')!; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    // The song's waveform is always green (as in the running order).
    const light = document.documentElement.dataset.theme === 'light';
    const acc = light ? '#3f8a12' : '#8fd14f';
    const mid = H / 2, amp = mid - 2 * dpr;
    g.fillStyle = acc + '33'; g.fillRect(0, Math.round(mid), W, Math.max(1, Math.round(dpr / 2)));
    const secPerPx = 1 / (zoom * dpr), t0 = left / zoom, end = track.duration || dur;
    if (hiWave) {
      const k = 0.96 / hiWave.peak, n = hiWave.min.length;
      const outer = new Path2D(), inner = new Path2D();
      for (let x = 0; x < W; x++) {
        const ta = t0 + x * secPerPx; if (ta > end) break;
        const a = Math.floor(ta * hiWave.rate); if (a >= n) break;
        const b = Math.max(a + 1, Math.min(n, Math.floor((ta + secPerPx) * hiWave.rate)));
        let lo = 0, hi = 0, r = 0;
        for (let i = a; i < b; i++) { if (hiWave.min[i] < lo) lo = hiWave.min[i]; if (hiWave.max[i] > hi) hi = hiWave.max[i]; if (hiWave.rms[i] > r) r = hiWave.rms[i]; }
        const y1 = mid - hi * k * amp, y2 = mid - lo * k * amp;
        outer.rect(x, y1, 1, Math.max(1, y2 - y1));
        const rr = Math.min(r * k, hi * k, -lo * k) * amp;
        if (rr > 0.5) inner.rect(x, mid - rr, 1, rr * 2);
      }
      g.fillStyle = acc + (light ? '88' : '77'); g.fill(outer);
      g.fillStyle = acc; g.fill(inner);
    } else {
      // The saved overview (peaks only), smoothed between points.
      const peaks = track.peaks || [];
      if (peaks.length && end > 0) {
        const top = Math.max(...peaks) || 1, k = 0.96 / top;
        g.fillStyle = acc + 'aa';
        for (let x = 0; x < W; x++) {
          const ta = t0 + x * secPerPx; if (ta > end) break;
          const f = (ta / end) * peaks.length, i = Math.floor(f), p = (peaks[i] ?? 0) + ((peaks[i + 1] ?? peaks[i] ?? 0) - (peaks[i] ?? 0)) * (f - i);
          const y = p * k * amp; g.fillRect(x, mid - y, 1, Math.max(1, y * 2));
        }
      }
    }
    const map = beatMapOf(track);
    if (map) {
      // Analysed: a line on every real beat (every fourth from the first beat stronger), wherever the tempo goes.
      const b = map.beats, tEnd = t0 + vw / zoom, blank = blankBeats(map);
      let i = 0, hi = b.length; while (i < hi) { const m = (i + hi) >> 1; if (b[m] < t0) i = m + 1; else hi = m; }
      const dense = i + 1 < b.length && (b[i + 1] - b[i]) * zoom < 4;
      for (; i < b.length && b[i] <= tEnd; i++) {
        if ((dense && !isBarStart(map, i)) || blank[i]) continue; // no lines where there's no BPM (no music, or no steady beat)
        g.fillStyle = isBarStart(map, i) ? acc + '66' : light ? '#00000014' : '#ffffff14';
        g.fillRect(Math.round((b[i] - t0) * zoom * dpr), 0, Math.max(1, Math.round(dpr / 2)), H);
      }
    } else if (track.bpm) {
      const step = 60 / track.bpm, off = track.beatOffset || 0;
      let kb = Math.max(0, Math.floor((t0 - off) / step));
      for (let b = off + kb * step; b <= t0 + vw / zoom && b < dur; kb++, b += step) {
        g.fillStyle = kb % 4 === 0 ? acc + '66' : light ? '#00000014' : '#ffffff14';
        g.fillRect(Math.round((b - t0) * zoom * dpr), 0, Math.max(1, Math.round(dpr / 2)), H);
      }
    }
  };
  useEffect(() => { drawWave.current(); }, [hiWave, track.peaks, track.duration, track.bpm, track.beatOffset, zoom, width, dur, L.show.beatMaps]);
  useEffect(() => {
    const sc = scroller.current; if (!sc) return;
    let raf = 0;
    const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => drawWave.current()); };
    sc.addEventListener('scroll', redraw); window.addEventListener('resize', redraw);
    const ro = new ResizeObserver(redraw); ro.observe(sc);
    return () => { cancelAnimationFrame(raf); sc.removeEventListener('scroll', redraw); window.removeEventListener('resize', redraw); ro.disconnect(); };
  }, []);

  // Keep the playhead in view while playing — on Control, right in the middle, all the time (unless you've moved away).
  useEffect(() => {
    const s = scroller.current; if (!s) return;
    const x = t * zoom;
    if (compact) {
      if (!follow) return;
      const want = Math.max(0, Math.round(x + pad - s.clientWidth / 2));
      if (Math.abs(s.scrollLeft - want) >= 1) { s.scrollLeft = want; ourScroll.current = s.scrollLeft; }
      return;
    }
    if (span != null) { const want = Math.max(0, Math.round(x + pad - s.clientWidth / 2)); if (Math.abs(s.scrollLeft - want) >= 1) s.scrollLeft = want; return; }
    if (!player.playing) return;
    if (x < s.scrollLeft + 40 || x > s.scrollLeft + s.clientWidth - 80) s.scrollLeft = Math.max(0, x - 120);
  }, [t, zoom, follow, pad, compact, span]);
  // Control: the timeline's width (for the room either side), and moving it yourself stops it following.
  useEffect(() => {
    const s = scroller.current; if (!s || !compact) return;
    const ro = new ResizeObserver(() => setViewW(s.clientWidth)); ro.observe(s); setViewW(s.clientWidth);
    const onScroll = () => {
      const ours = ourScroll.current;
      if (ours != null && Math.abs(s.scrollLeft - ours) <= 2) return;
      ourScroll.current = null;
      if (followRef.current) setFollow(false);
    };
    s.addEventListener('scroll', onScroll);
    return () => { ro.disconnect(); s.removeEventListener('scroll', onScroll); };
  }, [compact]);

  // Delete removes the selected event (P, Home, , and . are global — see page.tsx). Space stays GO.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' && !['checkbox', 'range'].includes((el as HTMLInputElement).type) || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')) return;
      if (document.querySelector('.dialog-backdrop')) return;
      // Copy and paste events: ⌘C copies the selected one, ⌘V pastes it at the playhead (then drag it where you like).
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 'c' || e.key === 'C') && sel != null) { e.preventDefault(); e.stopImmediatePropagation(); copySel(); return; }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 'v' || e.key === 'V') && timelineClip && (sel != null || hovered.current)) { e.preventDefault(); e.stopImmediatePropagation(); pasteAt(player.time); return; }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'd' || e.key === 'D') && sel != null) { e.preventDefault(); e.stopImmediatePropagation(); const ev = track.events.find((x) => x.id === sel); if (ev) { timelineClip = ev; pasteAt(ev.time + Math.max(0.5, ev.duration || 1)); } return; }
      if (e.metaKey || e.ctrlKey) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && picked.length) { e.preventDefault(); e.stopImmediatePropagation(); const gone = new Set(picked); setEvents((ev) => ev.filter((x) => !gone.has(x.id))); setSel(null); }
      if (e.key === 'Escape' && multi.length) { setSel(null); }
      if ((e.key === 'v' || e.key === 'V') && !e.altKey) setTool('arrow');
      if (e.key === 'x' || e.key === 'X') setTool('box');
      // M: drop a mark where the track is right now and type a note for it (the track carries on playing).
      if ((e.key === 'm' || e.key === 'M') && !e.altKey && !e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); addMark(player.time); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });

  const hovered = useRef(false);
  // Marks: M drops one at the playhead and opens a box to type its note; Enter keeps it. Drag a mark to move it,
  // double-click to change its note, right-click to delete. Events being dragged snap to a mark when they get close.
  const marks = track.marks || [];
  const [noting, setNoting] = useState<{ id: number; text: string } | null>(null);
  const setMarks = (fn: (m: NonNullable<Track['marks']>) => NonNullable<Track['marks']>) => editTrack((tr) => ({ ...tr, marks: fn(tr.marks || []).sort((a, b) => a.time - b.time) }));
  const addMark = (time: number) => { const id = Date.now() + Math.floor(Math.random() * 1000); setMarks((m) => [...m, { id, time: Math.round(Math.max(0, time) * 100) / 100, text: '' }]); setNoting({ id, text: '' }); };
  const keepNote = () => { if (!noting) return; const { id, text } = noting; setMarks((m) => m.map((x) => (x.id === id ? { ...x, text: text.trim() } : x))); setNoting(null); };
  const dragMark = (e: React.PointerEvent, id: number) => {
    if (e.button !== 0) return; e.preventDefault(); e.stopPropagation();
    const mk = marks.find((x) => x.id === id); if (!mk) return;
    const x0 = e.clientX, t0 = mk.time;
    const move = (m: PointerEvent) => { const nt = Math.max(0, Math.min(dur, snapTime(t0 + (m.clientX - x0) / zoom, track, m.altKey ? 'off' : snap))); setMarks((list) => list.map((x) => (x.id === id ? { ...x, time: Math.round(nt * 100) / 100 } : x))); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  /** A time pulled onto a mark when it is within a few pixels of one. */
  const toMark = (time: number) => { let best = time, d = 8 / zoom; for (const m of track.marks || []) { const dd = Math.abs(m.time - time); if (dd < d) { d = dd; best = m.time; } } return best; };
  const copySel = () => { const ev = track.events.find((x) => x.id === sel); if (!ev) return; timelineClip = JSON.parse(JSON.stringify(ev)); L.notify(`Copied ${label(ev)} — ⌘V pastes it at the playhead`); };
  const pasteAt = (time: number) => {
    if (!timelineClip) return;
    const ev: TimelineEvent = { ...JSON.parse(JSON.stringify(timelineClip)), id: Date.now() + Math.floor(Math.random() * 1000), time: Math.max(0, Math.round(snapTime(time, track, snap) * 100) / 100) };
    setEvents((list) => [...list, ev]); setSel(ev.id);
    L.notify(`Pasted ${label(ev)} at ${smpte(ev.time, track.fps).slice(3)}`);
  };
  const timeAt = (clientX: number) => { const r = scroller.current!.getBoundingClientRect(); return Math.max(0, (clientX - r.left + scroller.current!.scrollLeft - pad) / zoom); };
  const addAt = (kind: TimelineEvent['kind'], time = t) => {
    if (kind === 'midi') { L.notify('MIDI moves are recorded: turn on REC, play the track and use your controller'); return; }
    const ref = pick[kind];
    if (kind === 'house' && !(L.show.house?.presets || []).length) { L.notify('Make a house-lights preset first (House page), then add it here'); return; }
    if ((kind === 'cue' || kind === 'look' || kind === 'pyro' || kind === 'house') && (ref === '' || ref == null)) { L.notify(`Choose which ${kind === 'pyro' ? 'unit or group' : kind === 'house' ? 'house preset' : kind} to add first`); return; }
    // Pyro lane: a negative pick is a group of devices.
    const grp = kind === 'pyro' && typeof ref === 'number' && ref < 0 ? -ref : undefined;
    const ev: TimelineEvent = { id: Date.now(), time: Math.round(snapTime(time, track, snap) * 100) / 100, kind, ref: ref === '' || grp != null || kind === 'house' ? undefined : ref, ...(kind === 'house' && typeof ref === 'number' ? { preset: ref } : {}), ...(grp != null ? { group: grp } : {}), ...(kind === 'blackout' ? { on: !track.events.filter((e) => e.kind === 'blackout' && e.time <= time).sort((a, b) => a.time - b.time).at(-1)?.on } : {}), ...(kind === 'pyro' ? { duration: 0.5 } : {}), ...(kind === 'fxStop' ? { fxAction: fxPick, duration: 4 } : {}), ...(kind === 'follow' ? { spots: L.show.tracking?.spots || [] } : {}) };
    if (isLevel(kind)) Object.assign(ev, { level: kind === 'sound' ? 0.3 : 1, fadeIn: 2, fadeOut: 2 });
    if (kind === 'spotify') { const a = SPOTIFY_ACTIONS.find((x) => x.id === spPick); Object.assign(ev, { spotify: { action: spPick, ...(a?.uri && L.show.spotifyPlaylists?.[0] ? { uri: L.show.spotifyPlaylists[0].uri } : {}), ...(a?.volume ? { volume: spPick === 'fade' ? 30 : 80 } : {}), ...(a?.seconds ? { seconds: 5 } : {}) } }); }
    setEvents((list) => [...list, ev]);
    setSel(ev.id);
  };
  const label = (e: TimelineEvent) => {
    if (e.kind === 'cue') { const c = cues.find((x) => x.id === e.ref); return c ? `Q${c.number}${c.name ? ' ' + c.name : ''}` : 'Missing cue'; }
    if (e.kind === 'look') return looks.find((x) => x.id === e.ref)?.name || 'Missing look';
    if (e.kind === 'pyro') { const nm = e.group != null ? (L.show.groups.find((g) => g.id === e.group)?.name || 'Missing group') + ' (group)' : L.show.fixtures.find((f) => f.id === e.ref)?.name || 'Missing device'; return `${nm} · ${channelSummary(eventChannels(e, L.show))}`; }
    if (e.kind === 'midi') return e.midi?.name || 'MIDI';
    if (e.kind === 'blackout') return e.on ? 'Blackout' : 'Lights up';
    if (isLevel(e.kind)) return `${e.kind === 'videoMap' ? 'Video map' : e.kind === 'sound' ? 'Sound' : 'Wall'} → ${Math.round((e.level ?? 1) * 100)}%`;
    if (e.kind === 'spotify') return e.spotify ? `Spotify · ${stepLabel(L.show, { kind: 'spotify', spotify: e.spotify } as LxChange).replace(/^Spotify · /, '')}` : 'Spotify';
    if (e.kind === 'house') { const p = L.show.house?.presets.find((x) => x.id === e.preset); return p ? `House · ${p.name} · ${e.fade ?? p.fade}s` : 'Missing house preset'; }
    if (e.kind === 'follow') return followSummary(e.spots, (id) => tracker.groups.find((g) => g.id === id)?.name || 'a group');
    return e.fxAction === 'pause' ? 'Pause effects' : e.fxAction === 'slow' ? 'Effects ×½ speed' : e.fxAction === 'fast' ? 'Effects ×2 speed' : `Stop effects${e.amount != null && e.amount < 1 ? ` ${Math.round(e.amount * 100)}%` : ''}`;
  };
  /** While an event is dragged: where it starts, as a line down the whole timeline to line it up against. */
  const [guide, setGuide] = useState<number | null>(null);
  /** The cue being renamed (right-click › Rename…). */
  const [renaming, setRenaming] = useState<number | null>(null);
  const dragEvent = (e: React.PointerEvent, ev: TimelineEvent) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    // Shift (or ⌘) click, or any click with the box tool, adds it to the selection or takes it out.
    if (e.shiftKey || e.metaKey || e.ctrlKey || tool === 'box') { togglePick(ev.id); return; }
    // Dragging one of several picked events moves them all together.
    const group = multi.includes(ev.id) ? multi : [ev.id];
    if (!multi.includes(ev.id)) setSel(ev.id);
    const starts = new Map(track.events.filter((x) => group.includes(x.id)).map((x) => [x.id, x.time]));
    const startX = e.clientX, startT = ev.time;
    let moved = false;
    const move = (m: PointerEvent) => {
      if (!moved && Math.abs(m.clientX - startX) < 3) return;
      moved = true;
      const nt = Math.max(0, m.altKey ? startT + (m.clientX - startX) / zoom : toMark(snapTime(startT + (m.clientX - startX) / zoom, track, snap)));
      const d = Math.max(nt - startT, -Math.min(...starts.values()));
      setEvents((list) => list.map((x) => (starts.has(x.id) ? { ...x, time: Math.round((starts.get(x.id)! + d) * 100) / 100 } : x)));
      setGuide(Math.round((startT + d) * 100) / 100);
    };
    const up = () => { setGuide(null); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  // Pyro, effects stops, blackouts and tracking can have a length: drag their right-hand end.
  /** How long a cue on the timeline takes: its delays and fades. Its pill on the lane is that long. */
  const cueOf = (ev: TimelineEvent) => (ev.kind === 'cue' ? cues.find((c) => c.id === ev.ref) : undefined);
  // Cue rows: with "Rows" on, cues that would sit on top of each other go on the next row down (moving one re-sorts them).
  const CUE_ROW = 32;
  const cueRows = (() => {
    if (!track.cueStack) return null;
    const row = new Map<number, number>(), ends: number[] = [];
    for (const ev of track.events.filter((e) => e.kind === 'cue').sort((a, b) => a.time - b.time)) {
      const c = cues.find((x) => x.id === ev.ref), len = c ? Math.max((c.delay || 0) + c.fade, (c.delayOut ?? c.delay ?? 0) + (c.fadeDown ?? c.fade)) : 0;
      const name = c ? `Q${c.number}${c.name ? ' ' + c.name : ''}` : 'Missing cue';
      const w = len > 0 ? Math.max(18, len * zoom) : Math.min(220, name.length * 6.6 + 22);
      const x0 = ev.time * zoom;
      let r = ends.findIndex((e) => e <= x0);
      if (r < 0) { r = ends.length; ends.push(0); }
      ends[r] = x0 + w + 4; row.set(ev.id, r);
    }
    return { row, n: Math.max(1, ends.length) };
  })();
  const laneH = (k: TimelineEvent['kind']) => (k === 'cue' && cueRows ? 12 + cueRows.n * CUE_ROW : LANE_H);
  const cueLen = (c?: import('./types').Cue) => (c ? Math.max((c.delay || 0) + c.fade, (c.delayOut ?? c.delay ?? 0) + (c.fadeDown ?? c.fade)) : 0);
  const setCue = (id: number, p: Partial<import('./types').Cue>) => L.setShow((s) => ({ ...s, cues: (s.cues || []).map((c) => (c.id === id ? { ...c, ...p } : c)) }));
  // Hovering a cue shows Fade / Snap.
  const [hover, setHover] = useState<number | null>(null);
  const hoverTimer = useRef(0);
  const hoverOn = (id: number) => { window.clearTimeout(hoverTimer.current); setHover(id); };
  const hoverOff = () => { window.clearTimeout(hoverTimer.current); hoverTimer.current = window.setTimeout(() => setHover(null), 250); };
  /** Drag the right end of a cue's pill to set its fade. */
  const resizeCue = (e: React.PointerEvent, ev: TimelineEvent, c: import('./types').Cue) => {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault(); setSel(ev.id);
    // Listen on the window, so the drag keeps going however far it goes (no limit on the fade) even if the pill redraws.
    const move = (m: PointerEvent) => {
      const end = snapTime(timeAt(m.clientX), track, m.altKey ? 'off' : snap);
      const fade = Math.max(0, Math.round((end - ev.time - (c.delay || 0)) * 10) / 10);
      setCue(c.id, { fade, ...(c.fadeDown != null ? { fadeDown: fade } : {}) });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  /** A blackout's or effects event's pill covers its whole span: the fade in, its length and the fade out after it. */
  const evSpan = (ev: TimelineEvent) => {
    if (ev.kind === 'midi') return Math.max(0.1, ev.duration || 0.1);
    if (ev.kind !== 'blackout' && ev.kind !== 'fxStop' && !isLevel(ev.kind)) return 0;
    const fi = ev.fadeIn ?? (ev.kind === 'blackout' ? 2 : 0), fo = ev.fadeOut ?? (ev.kind === 'blackout' ? 2 : 0);
    const len = ev.duration || (ev.kind === 'fxStop' ? 4 : 0);
    return Math.max(fi, len ? len + fo : 0);
  };
  const setFades = (id: number, n: number) => setEvents((list) => list.map((x) => (x.id === id ? { ...x, fadeIn: n, fadeOut: n } : x)));
  const resizable = (ev: TimelineEvent) => ev.kind === 'pyro' || ev.kind === 'fxStop' || ev.kind === 'blackout' || ev.kind === 'follow' || isLevel(ev.kind);
  const isPyroDevice = (id: number) => { const f = L.show.fixtures.find((x) => x.id === id); return !!f && isFiring(sfxConfig(f).type); };
  const resizeEvent = (e: React.PointerEvent, ev: TimelineEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation(); e.preventDefault(); setSel(ev.id);
    const move = (m: PointerEvent) => {
      const end = snapTime(timeAt(m.clientX), track, m.altKey ? 'off' : snap);
      const fo = ev.kind === 'blackout' || ev.kind === 'fxStop' ? ev.fadeOut ?? (ev.kind === 'blackout' ? 2 : 0) : 0;
      const d = Math.max(0.1, Math.round((end - ev.time - fo) * 100) / 100);
      setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, duration: d } : x)));
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  // ---- right-click menus ----
  // The rows shown, in the show's order (Edit rows: the same for every piece).
  const rows = rowsOf(L.show).filter((r) => r.shown);
  const [rowsOpen, setRowsOpen] = useState<false | { x: number; y: number }>(false);
  const laneName = (k: TimelineEvent['kind']) => laneInfo.find((l) => l.kind === k)?.label || k;
  const eventMenu = (e: React.MouseEvent, ev: TimelineEvent) => {
    const group = isPicked(ev.id) && picked.length > 1 ? picked : [ev.id];
    if (group.length > 1) {
      const gone = new Set(group);
      const shift = (d: number) => setEvents((list) => list.map((x) => (gone.has(x.id) ? { ...x, time: Math.max(0, Math.round((x.time + d) * 100) / 100) } : x)));
      L.openMenu(e, `${group.length} picked`, [
        { label: 'Move them to the playhead', hint: 'The first one lands on the playhead; the rest keep their spacing', run: () => { const first = Math.min(...track.events.filter((x) => gone.has(x.id)).map((x) => x.time)); shift(player.time - first); } },
        { label: 'Earlier by 1 s', run: () => shift(-1) }, { label: 'Later by 1 s', run: () => shift(1) },
        'sep',
        { label: `Delete ${group.length}`, danger: true, run: () => { setEvents((list) => list.filter((x) => !gone.has(x.id))); setSel(null); } },
      ]);
      return;
    }
    setSel(ev.id);
    const c = cueOf(ev);
    const dup = () => { timelineClip = JSON.parse(JSON.stringify(ev)); pasteAt(ev.time + 1); };
    const items: import('./ContextMenu').MenuItem[] = [
      { label: 'Play from here', run: () => { player.seek(ev.time); void player.play(); } },
      ...(c ? [{ label: 'Rename…', run: () => setRenaming(c.id) }, { label: `Go to Q${c.number}`, run: () => L.cues.goTo(c.id) }, 'sep' as const,
        ...[0, 1, 2, 3, 5].map((n) => ({ label: n ? `Fade ${n} s` : 'Snap (no fade)', run: () => setCue(c.id, { fade: n, ...(c.fadeDown != null ? { fadeDown: n } : {}) }) }))] : []),
      ...(ev.kind === 'look' && ev.ref != null ? [{ label: 'Fire the look now', run: () => L.fireLook(ev.ref!) }] : []),
      ...(evSpan(ev) > 0 ? [0, 1, 2, 4].map((n) => ({ label: n ? `Fade in and out ${n} s` : 'No fade in / out', run: () => setFades(ev.id, n) })) : []),
      ...(resizable(ev) ? [{ label: 'Length…', run: () => { const n = window.prompt('Length in seconds', String(ev.duration ?? '')); if (n != null && n !== '' && Number.isFinite(Number(n))) setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, duration: Math.max(0.1, Number(n)) } : x))); } }] : []),
      'sep',
      { label: 'Move to the playhead', run: () => setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, time: Math.round(player.time * 100) / 100 } : x))) },
      { label: 'Duplicate (1 s later)', run: dup },
      { label: 'Copy', hint: '⌘C', run: () => { timelineClip = JSON.parse(JSON.stringify(ev)); L.notify(`Copied ${label(ev)} — right-click a lane to paste`); } },
      'sep',
      { label: 'Delete', danger: true, hint: c ? 'Takes the mark off the timeline; the cue stays in the list' : undefined, run: () => { setEvents((list) => list.filter((x) => x.id !== ev.id)); setSel(null); } },
    ];
    L.openMenu(e, label(ev), items);
  };
  const laneMenu = (e: React.MouseEvent, kind: TimelineEvent['kind']) => {
    const at = timeAt(e.clientX), pk = pick[kind];
    const opts = (options as Record<string, [number, string][]>)[kind] || [];
    L.openMenu(e, `${laneName(kind)} · ${smpte(at, track.fps).slice(3)}`, [
      { label: timelineClip ? `Paste ${label(timelineClip)} here` : 'Paste', disabled: !timelineClip, run: () => pasteAt(at) },
      ...(kind === 'cue' ? [{ label: 'Record a cue here', hint: 'The lights as they are now', run: () => L.cues.record(undefined, track.id, at) }] : []),
      ...(opts.length ? opts.slice(0, 10).map(([id, name]) => ({ label: `Add ${name} here`, run: () => { const ev: TimelineEvent = { id: Date.now(), time: Math.round(snapTime(at, track, snap) * 100) / 100, kind, ...(kind === 'house' ? { preset: id } : kind === 'pyro' && id < 0 ? { group: -id } : { ref: id }) } as TimelineEvent; setEvents((list) => [...list, ev]); setSel(ev.id); } }))
        : [{ label: `Add ${laneName(kind).toLowerCase()} here`, disabled: pk === '' && (kind === 'cue' || kind === 'look' || kind === 'pyro' || kind === 'house'), run: () => addAt(kind, at) }]),
      'sep',
      { label: 'Play from here', run: () => { player.seek(at); void player.play(); } },
      { label: off.has(kind) ? `Turn ${laneName(kind)} on` : `Turn ${laneName(kind)} off`, run: () => toggleLane(kind) },
    ]);
  };
  const rulerMenu = (e: React.MouseEvent) => {
    const at = timeAt(e.clientX);
    L.openMenu(e, smpte(at, track.fps).slice(3), [
      { label: 'Play from here', run: () => { player.seek(at); void player.play(); } },
      { label: 'Put the playhead here', run: () => player.seek(at) },
      { label: player.playing ? 'Pause' : 'Play', run: () => (player.playing ? player.pause() : void player.play()) },
      'sep',
      { label: 'Record a cue here', run: () => L.cues.record(undefined, track.id, at) },
      { label: timelineClip ? `Paste ${label(timelineClip)} here` : 'Paste', disabled: !timelineClip, run: () => pasteAt(at) },
    ]);
  };

  /** Box tool: draw a box over the lanes; every event it touches is picked (shift keeps what was picked already). */
  const marquee = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const inner = (e.currentTarget as HTMLElement).closest('.tl-inner') as HTMLElement | null; if (!inner) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement; try { el.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ }
    const r0 = inner.getBoundingClientRect(), x0 = e.clientX - r0.left, y0 = e.clientY - r0.top, keep = e.shiftKey ? picked : [];
    setMarq({ x0, y0, x1: x0, y1: y0 });
    const hits = (m: PointerEvent) => {
      const ax = Math.min(e.clientX, m.clientX), bx = Math.max(e.clientX, m.clientX), ay = Math.min(e.clientY, m.clientY), by = Math.max(e.clientY, m.clientY);
      return [...inner.querySelectorAll<HTMLElement>('[data-ev]')].filter((b) => { const q = b.getBoundingClientRect(); return q.right >= ax && q.left <= bx && q.bottom >= ay && q.top <= by; }).map((b) => Number(b.dataset.ev));
    };
    const move = (m: PointerEvent) => { const r = inner.getBoundingClientRect(); setMarq({ x0: x0 + (r0.left - r.left), y0, x1: m.clientX - r.left, y1: m.clientY - r.top }); };
    const up = (m: PointerEvent) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); setMarq(null);
      const ids = [...new Set([...keep, ...hits(m)])];
      if (Math.abs(m.clientX - e.clientX) < 3 && Math.abs(m.clientY - e.clientY) < 3 && !e.shiftKey) { setSel(null); player.seek(timeAt(m.clientX)); return; }
      setMulti(ids.length > 1 ? ids : []); setSelOne(ids.length ? ids[0] : null);
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    setSel(null);
    player.seek(timeAt(e.clientX));
    const move = (m: PointerEvent) => player.seek(timeAt(m.clientX));
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  const options = useMemo(() => ({
    cue: cues.map((c) => [c.id, `Cue ${c.number}${c.name ? ' · ' + c.name : ''}`] as [number, string]),
    look: looks.map((l) => [l.id, l.name] as [number, string]),
    pyro: [...pyros.map((f) => [f.id, `${f.fid} · ${f.name}`] as [number, string]),
      ...L.show.groups.filter((g) => g.fixtureIds.some((id) => pyros.some((f) => f.id === id))).map((g) => [-g.id, `Group · ${g.name}`] as [number, string])],
    house: (L.show.house?.presets || []).map((p) => [p.id, p.name] as [number, string]),
  }), [cues, looks, pyros, L.show.groups, L.show.house?.presets]);

  return (
    <div className={'timeline-wrap' + (compact ? ' compact' : '') + (locked ? ' locked' : '')} onPointerEnter={() => { hovered.current = true; }} onPointerLeave={() => { hovered.current = false; }}>
      <div className="transport">
        <button className="tp-btn" onClick={() => player.seek(player.start)} disabled={locked} title={locked ? LOCKED_TIP : 'To the start (Home)'}><SkipBack size={16} /></button>
        <button className="tp-btn play" onClick={() => (player.playing ? player.pause() : player.play())} disabled={!player.media} title="Play / pause (P)">{player.playing ? <Pause size={18} /> : <Play size={18} />}</button>
        <button className="tp-btn" onClick={() => player.stop()} disabled={locked} title={locked ? LOCKED_TIP : 'Stop and rewind'}><Square size={14} /></button>
        <button className={'tp-btn rec' + (player.recording ? ' on' : '')} onClick={() => { player.setRecording(!player.recording); L.notify(player.recording ? 'Record on — play the track and press GO (space), fire looks, B or pyro in time' : 'Record off'); }} title="Record live"><Circle size={14} fill={player.recording ? 'currentColor' : 'none'} />REC</button>
        <span className="tc">{smpte(t, track.fps)}</span>
        <span className="tc-sub">{(() => { const map = beatMapOf(track), at = map ? beatAt(map.beats, t) : null; const sc = map ? sectionAt(map, t) : null; if (sc?.free) return sc.noMusic ? 'no music · no BPM' : 'no steady beat · no BPM'; return at ? `bar ${Math.max(0, Math.floor((at.index - (map?.bar1 || 0)) / 4)) + 1} · ${Math.round(at.bpm * 10) / 10} BPM` : track.bpm ? `bar ${Math.floor(Math.max(0, t - (track.beatOffset || 0)) / (240 / track.bpm)) + 1} · ${track.bpm} BPM` : 'no BPM'; })()}</span>
        <div className="tl-tools" role="group" aria-label="Selection tool">
          <button className={'tp-btn' + (tool === 'arrow' ? ' on' : '')} aria-pressed={tool === 'arrow'} onClick={() => setTool('arrow')} title="Arrow (V): click an event to pick it, drag to move it. Shift-click adds more"><MousePointer2 size={15} /></button>
          <button className={'tp-btn' + (tool === 'box' ? ' on' : '')} aria-pressed={tool === 'box'} onClick={() => setTool('box')} title="Box (X): draw a box over several events to pick them all, or click events to add / take them out. Then change them together below"><BoxSelect size={15} /></button>
          <button className={'tp-btn' + (tool === 'hand' ? ' on' : '')} aria-pressed={tool === 'hand'} onClick={() => setTool('hand')} title="Hand: drag the timeline left and right (you can also drag with the middle mouse button with any tool)"><Hand size={15} /></button>
        </div>
        <div className="tp-right">
          <label>Snap<Segmented value={snap} onChange={setSnap} options={[['off', 'Off'], ['beat', 'Beat'], ['bar', 'Bar'], ['frame', 'Frame']]} /></label>
          <label title="How much of the track fits across the timeline. The playhead stays in the middle and the timeline moves under it. Press the lit one again to let go.">Show<span className="tl-spans">{([[5, '5 s'], [10, '10 s'], [30, '30 s'], [60, '1 min']] as [number, string][]).map(([secs, name]) => <button key={secs} className={'chip-btn' + (span === secs ? ' on' : '')} aria-pressed={span === secs} onClick={() => showSpan(secs)}>{name}</button>)}</span></label>
          <label title="Scroll over the lanes to zoom round the pointer · shift + scroll moves along">Zoom<input type="range" min={8} max={800} value={zoom} onChange={(e) => { setSpan(null); setZoom(Number(e.target.value)); }} /></label>
        </div>
      </div>

      <div className="tl-grid">
        <div className="lane-heads">
          <div className="lane-head wave-head"><button type="button" className={'edit-rows-btn' + (rowsOpen ? ' on' : '')} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setRowsOpen((o) => (o ? false : { x: r.left, y: r.bottom + 6 })); }} aria-expanded={!!rowsOpen} title="Choose which rows the timeline shows, and their order — for every piece">Edit rows</button>{rowsOpen && <RowsEditor at={rowsOpen} close={() => setRowsOpen(false)} />}</div>
          {rows.map((ln) => (
            <div className={'lane-head lane-' + ln.kind + (off.has(ln.kind) ? ' lane-off' : '')} key={ln.kind} style={{ height: laneH(ln.kind) }} title={ln.hint} onContextMenu={(e) => L.openMenu(e, ln.label, [{ label: 'Add one at the playhead', run: () => addAt(ln.kind) }, { label: off.has(ln.kind) ? 'Turn this lane on' : 'Turn this lane off', run: () => toggleLane(ln.kind) }, { label: timelineClip ? `Paste ${label(timelineClip)} at the playhead` : 'Paste', disabled: !timelineClip, run: () => pasteAt(player.time) }])}>
              <button className={'lane-power' + (off.has(ln.kind) ? '' : ' on')} onClick={() => toggleLane(ln.kind)} title={off.has(ln.kind) ? `${ln.label} is off — its events won't play. Click to turn it on` : `Turn ${ln.label} off (its events stop playing; nothing is deleted)`} aria-pressed={!off.has(ln.kind)}><Power size={11} /></button>
              <span>{ln.label}</span>
              {ln.kind === 'cue' && <button className={'lane-rows' + (track.cueStack ? ' on' : '')} aria-pressed={!!track.cueStack} onClick={() => editTrack((tr) => ({ ...tr, cueStack: !tr.cueStack }))} title={track.cueStack ? 'Rows on: cues that overlap are spread over extra rows — click to put them back on one row' : 'Spread cues that overlap over extra rows, so none sit on top of each other (you can still drag them)'}><Rows3 size={12} /></button>}
              {ln.kind === 'spotify' && <select value={spPick} onChange={(e) => setSpPick(e.target.value as SpotifyAction)} aria-label="What Spotify does">{SPOTIFY_ACTIONS.filter((x) => x.id !== 'open').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
              {ln.kind === 'fxStop' && <select value={fxPick} onChange={(e) => setFxPick(e.target.value as typeof fxPick)} aria-label="What to do to the effects">{fxActions.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}
              {(ln.kind === 'cue' || ln.kind === 'look' || ln.kind === 'pyro' || ln.kind === 'house') && <select value={pick[ln.kind] ?? ''} onChange={(e) => setPick({ ...pick, [ln.kind]: e.target.value ? Number(e.target.value) : '' })} aria-label={`${ln.label} to add`}>
                <option value="">{options[ln.kind].length ? 'Choose…' : 'None yet'}</option>
                {options[ln.kind].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>}
              <button onClick={() => addAt(ln.kind)} title="Add at the playhead"><Plus size={12} /></button>
            </div>
          ))}
        </div>
        <div className={'tl-scroll' + (tool === 'hand' ? ' hand' : '') + (panning ? ' panning' : '')} ref={scroller} onPointerDownCapture={pan} onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}>
          <div className="tl-inner" style={{ width, marginLeft: pad || undefined }}>
            {guide != null && <div className="tl-guide" style={{ left: guide * zoom }}><span>{smpte(guide, track.fps)}</span></div>}
            <div className="ruler" onPointerDown={scrub} onContextMenu={rulerMenu}>
              {Array.from({ length: Math.ceil(dur / (zoom < 20 ? 10 : zoom < 60 ? 5 : 1)) + 1 }, (_, i) => i * (zoom < 20 ? 10 : zoom < 60 ? 5 : 1)).map((s) => <span key={s} style={{ left: s * zoom }}>{smpte(s, track.fps).slice(3, 8)}</span>)}
            </div>
            <div className="wave-lane" onContextMenu={rulerMenu} onPointerDown={(e) => (tool === 'box' ? marquee(e) : scrub(e))}><canvas ref={wave} />
              {waveId && (waveSt === 'none' || waveSt === 'making') && <button className="wave-make" disabled={waveSt === 'making'} onPointerDown={(e) => e.stopPropagation()} onClick={() => { void makeWaveform(waveId).then((ok) => L.notify(ok ? 'Waveform made and saved' : "Couldn't read the sound in this track")); }} title="Work out the detailed waveform once and save it (Media › Make waveform does the same)">{waveSt === 'making' ? 'Making waveform…' : 'Make waveform'}</button>}
              {(track.trimStart || 0) > 0 && <i className="tl-trim" style={{ left: 0, width: (track.trimStart || 0) * zoom }} title="Trimmed — doesn't play (Media › Trim)" />}
              {track.trimEnd != null && track.trimEnd > 0 && <i className="tl-trim" style={{ left: track.trimEnd * zoom, width: Math.max(0, dur - track.trimEnd) * zoom }} title="Trimmed — doesn't play (Media › Trim)" />}
            </div>
            {rows.map((ln) => (
              <div className={'lane lane-' + ln.kind + (off.has(ln.kind) ? ' lane-off' : '')} key={ln.kind} style={{ height: laneH(ln.kind) }} onContextMenu={(e) => laneMenu(e, ln.kind)} onPointerDown={(e) => (tool === 'box' ? marquee(e) : scrub(e))} onDoubleClick={(e) => addAt(ln.kind, timeAt(e.clientX))}>
                {ln.kind === 'cue' && cueRows && cueRows.n > 1 && Array.from({ length: cueRows.n - 1 }, (_, r) => <i key={'rl' + r} className="cue-row-line" style={{ top: 6 + (r + 1) * CUE_ROW - 2 }} />)}
                {track.events.filter((e) => e.kind === ln.kind).map((ev) => { const c = cueOf(ev), len = cueLen(c); return (
                  <button key={ev.id} data-ev={ev.id} onPointerEnter={() => (c || evSpan(ev) > 0) && hoverOn(ev.id)} onPointerLeave={() => (c || evSpan(ev) > 0) && hoverOff()} className={'tl-event' + (isPicked(ev.id) ? ' selected' : '') + ((resizable(ev) && (ev.duration || evSpan(ev) > 0)) || (c && len > 0) ? ' sized' : '') + (c && len > 0 ? ' cue-sized' : '') + ((c && len === 0) || (ev.kind === 'blackout' && evSpan(ev) === 0 && !ev.duration) || (ev.kind === 'pyro' && !ev.duration) ? ' snap' : '') + (ev.kind === 'pyro' && ev.ref != null && isPyroDevice(ev.ref) && !(L.sfx.armed && L.sfx.armedIds.includes(ev.ref)) ? ' unarmed' : '')}
                    style={{ left: ev.time * zoom, ...(cueRows && ev.kind === 'cue' ? { top: 6 + (cueRows.row.get(ev.id) || 0) * CUE_ROW } : {}), ...(evSpan(ev) > 0 ? { width: Math.max(18, evSpan(ev) * zoom), maxWidth: 'none' } : resizable(ev) && ev.duration ? { width: Math.max(18, ev.duration * zoom), maxWidth: 'none' } : c && len > 0 ? { width: Math.max(18, len * zoom), maxWidth: 'none' } : {}) }}
                    onPointerDown={(e) => dragEvent(e, ev)} onContextMenu={(e) => { e.stopPropagation(); eventMenu(e, ev); }} onDoubleClick={(e) => e.stopPropagation()} onFocus={() => setSel(ev.id)}
                    onKeyDown={(e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation(); const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1); setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, time: Math.max(0, Math.round((x.time + d) * 100) / 100) } : x))); }} title={`${label(ev)} · ${smpte(ev.time, track.fps)}`}>
                    {c && len > 0 && <CueRamp cue={c} len={len} />}
                    {ev.kind === 'midi' ? <MidiCurve ev={ev} /> : evSpan(ev) > 0 ? <EventRamp ev={ev} span={evSpan(ev)} /> : ev.kind === 'pyro' && ev.duration ? <EventRamp ev={ev} span={ev.duration} /> : null}
                    <span className="tl-event-label">{label(ev)}{c && (c.fade > 0 || (c.fadeDown ?? 0) > 0) ? <small> {c.fade}s</small> : null}</span>
                    {resizable(ev) && <span className="tl-resize" onPointerDown={(e) => resizeEvent(e, ev)} title="Drag to make it longer or shorter" />}
                    {c && <span className="tl-resize" onPointerDown={(e) => resizeCue(e, ev, c)} title="Drag to set the fade" />}
                  </button>
                ); })}
                {ln.kind === 'cue' && hover != null && (() => { const ev = track.events.find((x) => x.id === hover); const c = ev && cueOf(ev); if (!ev || !c) return null; const fading = c.fade > 0;
                  return <PopBox key={ev.id} evId={ev.id} className="tl-cue-pop" onPointerEnter={() => hoverOn(ev.id)} onPointerLeave={hoverOff} onPointerDown={(e) => e.stopPropagation()}>
                    <b>Q{c.number}{c.name ? ` ${c.name}` : ''}</b>
                    <div className="tl-cue-pop-row">
                      <button className={fading ? 'on' : ''} onClick={() => { if (!fading) { const m = c.fadeMem; setCue(c.id, m && m.fade > 0 ? { fade: m.fade, ...(m.fadeDown != null ? { fadeDown: m.fadeDown } : c.fadeDown != null ? { fadeDown: m.fade } : {}) } : { fade: 2, ...(c.fadeDown != null ? { fadeDown: 2 } : {}) }); } }}>Fade</button>
                      <button className={!fading ? 'on' : ''} onClick={() => { if (fading) setCue(c.id, { fadeMem: { fade: c.fade, ...(c.fadeDown != null ? { fadeDown: c.fadeDown } : {}) }, fade: 0, ...(c.fadeDown != null ? { fadeDown: 0 } : {}) }); }}>Snap</button>
                    </div>
                    {fading && <div className="tl-cue-pop-row times">{[1, 2, 3, 5, 10].map((n) => <button key={n} className={c.fade === n ? 'on' : ''} onClick={() => setCue(c.id, { fade: n, ...(c.fadeDown != null ? { fadeDown: n } : {}) })}>{n} s</button>)}<input type="number" min={0} step={0.5} value={c.fade} title="Any fade time, in seconds" aria-label="Fade in seconds" onChange={(e) => { const n = Math.max(0, Number(e.target.value) || 0); setCue(c.id, { fade: n, ...(c.fadeDown != null ? { fadeDown: n } : {}) }); }} /></div>}
                  </PopBox>; })()}
                {(ln.kind === 'blackout' || ln.kind === 'fxStop' || isLevel(ln.kind)) && hover != null && (() => { const ev = track.events.find((x) => x.id === hover); if (!ev || ev.kind !== ln.kind) return null;
                  const fi = ev.fadeIn ?? (ev.kind === 'blackout' ? 2 : 0), fo = ev.fadeOut ?? (ev.kind === 'blackout' ? 2 : 0), fading = fi > 0 || fo > 0, now = Math.max(fi, fo);
                  const act = ev.fxAction || 'stop', len = ev.duration || (ev.kind === 'fxStop' ? 4 : 0);
                  const vName = ev.kind === 'videoMap' ? 'the video mapping' : ev.kind === 'sound' ? 'this piece’s sound' : 'the video wall';
                  const what = isLevel(ev.kind)
                    ? `Fades ${vName} to ${Math.round((ev.level ?? 1) * 100)}%${fi ? ` over ${fi} s` : ' at once'}. ` + (len ? `After ${len} s it goes back${fo ? `, fading over ${fo} s` : ''}.` : 'It stays there until the next one on this lane.')
                    : ev.kind === 'blackout'
                    ? (ev.on ? `Takes every light out${fi ? ` over ${fi} s` : ' at once'}. ` : `Brings the lights back up${fi ? ` over ${fi} s` : ' at once'}. `) + (len ? `After ${len} s it goes back${fo ? `, fading over ${fo} s` : ''}.` : 'It stays that way until the next cue or another blackout event.')
                    : (act === 'stop' ? `Stops ${Math.round((ev.amount ?? 1) * 100)}% of the running effects` : act === 'pause' ? 'Freezes the running effects where they are' : act === 'slow' ? 'Runs the effects at half speed' : 'Runs the effects at double speed') + ` for ${len} s, then they go back to how the cues have them${fo ? ` over ${fo} s` : ''}.`;
                  return <PopBox key={ev.id} evId={ev.id} className="tl-cue-pop tl-ev-pop" onPointerEnter={() => hoverOn(ev.id)} onPointerLeave={hoverOff} onPointerDown={(e) => e.stopPropagation()}>
                    <b>{label(ev)}</b>
                    {ev.kind === 'fxStop' && <div className="tl-cue-pop-row acts">{fxActions.map(([k, n]) => <button key={k} className={act === k ? 'on' : ''} onClick={() => setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, fxAction: k } : x)))}>{n}</button>)}</div>}
                    {isLevel(ev.kind) && <div className="tl-cue-pop-row tl-level"><input type="range" min={0} max={100} step={1} value={Math.round((ev.level ?? 1) * 100)} onChange={(e) => { const v = Number(e.target.value) / 100; setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, level: v } : x))); }} aria-label="Level" /><span className="tl-cue-pop-now">{Math.round((ev.level ?? 1) * 100)}%</span></div>}
                    {ev.kind === 'blackout' && <div className="tl-cue-pop-row"><button className={ev.on ? 'on' : ''} onClick={() => setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, on: true } : x)))}>Blackout</button><button className={!ev.on ? 'on' : ''} onClick={() => setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, on: false } : x)))}>Lights up</button></div>}
                    <div className="tl-cue-pop-row">
                      <button className={fading ? 'on' : ''} onClick={() => { if (fading) return; const m = ev.fadeMem; if (m && (m.fadeIn > 0 || m.fadeOut > 0)) setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, fadeIn: m.fadeIn, fadeOut: m.fadeOut } : x))); else setFades(ev.id, 2); }}>Fade</button>
                      <button className={!fading ? 'on' : ''} onClick={() => { if (fading) setEvents((list) => list.map((x) => (x.id === ev.id ? { ...x, fadeMem: { fadeIn: fi, fadeOut: fo }, fadeIn: 0, fadeOut: 0 } : x))); }}>Snap</button>
                    </div>
                    {fading && <div className="tl-cue-pop-row times">{[1, 2, 3].map((n) => <button key={n} className={fi === n && fo === n ? 'on' : ''} onClick={() => setFades(ev.id, n)}>{n} s</button>)}{!(fi === fo && [1, 2, 3].includes(fi)) && <span className="tl-cue-pop-now">{fi === fo ? `${now} s` : `in ${fi} s · out ${fo} s`}</span>}</div>}
                    {(ev.kind === 'blackout' || isLevel(ev.kind)) && <><p className="tl-ev-pop-what">{what}</p>
                    <p className="tl-ev-pop-tip">Drag the right end to give it a length (it comes back after). Click it to set exact fade in, fade out and length.</p></>}
                  </PopBox>; })()}
              </div>
            ))}
            {marq && <div className="tl-marquee" style={{ left: Math.min(marq.x0, marq.x1), top: Math.min(marq.y0, marq.y1), width: Math.abs(marq.x1 - marq.x0), height: Math.abs(marq.y1 - marq.y0) }} />}
            {marks.map((m) => (
              <div key={m.id} className={'tl-mark' + (noting?.id === m.id ? ' noting' : '')} style={{ left: m.time * zoom }}>
                {noting?.id === m.id
                  ? <input autoFocus className="tl-mark-in" value={noting.text} placeholder="What goes here? Enter keeps it" aria-label="Note for this mark" onChange={(e) => setNoting({ id: m.id, text: e.target.value })} onBlur={keepNote}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); keepNote(); } else if (e.key === 'Escape') { e.preventDefault(); setNoting(null); } }} />
                  : <button className="tl-mark-flag" onPointerDown={(e) => dragMark(e, m.id)} onDoubleClick={(e) => { e.stopPropagation(); setNoting({ id: m.id, text: m.text }); }}
                      onContextMenu={(e) => L.openMenu(e, m.text || 'Mark', [{ label: 'Change the note…', run: () => setNoting({ id: m.id, text: m.text }) }, { label: 'Go to this mark', run: () => player.seek(m.time) }, 'sep', { label: 'Delete this mark', danger: true, run: () => setMarks((list) => list.filter((x) => x.id !== m.id)) }])}
                      title={`${smpte(m.time, track.fps)}${m.text ? ' — ' + m.text : ''} · drag to move, double-click to change the note, right-click for more`}>{m.text || 'Mark'}</button>}
              </div>
            ))}
            <div className="playhead" style={{ left: t * zoom }} />
          </div>
          {pad > 0 && <div className="tl-endroom" style={{ width: width + pad * 2 }} aria-hidden="true" />}
        </div>
        {renaming != null && <RenameCuePop cueId={renaming} onClose={() => setRenaming(null)} />}
        {compact && !follow && <button className="tl-return" onClick={() => setFollow(true)}>◉ Back to the playhead</button>}
      </div>

      <div className="tl-bottom">
        {multi.length > 1 ? <BulkInspector ids={multi} track={track} setEvents={setEvents} clear={() => setSel(null)} />
          : selected ? <EventInspector ev={selected} track={track} options={options} update={(p) => setEvents((list) => list.map((x) => (x.id === selected.id ? { ...x, ...p } : x)))} remove={() => { setEvents((list) => list.filter((x) => x.id !== selected.id)); setSel(null); }} />
          : <p className="muted-note">Click the ruler or a lane to move the playhead · double-click a lane to add there · scroll to zoom, shift + scroll to move along · drag events to move them, drag the end of pyro, effects, blackout and tracking events to set how long they last (⌥ ignores snap) · Delete removes the selected event. Pyro & SFX: choose a unit or group in the lane, add it, then click it to pick which channels fire and for how long. Pyro only fires if that device is armed at the time — unarmed ones are shown striped.</p>}
        {track.video && !compact && <VideoPreview track={track} />}
      </div>
    </div>
  );
}

function EventInspector({ ev, track, options, update, remove }: { ev: TimelineEvent; track: Track; options: Record<'cue' | 'look' | 'pyro' | 'house', [number, string][]>; update: (p: Partial<TimelineEvent>) => void; remove: () => void }) {
  const L = useLumen();
  // What the pyro event drives: pyro (armed and fired) and / or special effects (run at a level).
  const ids = ev.group != null ? (L.show.groups.find((g) => g.id === ev.group)?.fixtureIds || []) : ev.ref != null ? [ev.ref] : [];
  const devs = L.show.fixtures.filter((f) => isSfx(f) && ids.includes(f.id));
  const hasPyro = devs.some((f) => isFiring(sfxConfig(f).type)), hasFx = devs.some((f) => !isFiring(sfxConfig(f).type));
  return (
    <div className="event-inspector">
      <strong>{laneInfo.find((l) => l.kind === ev.kind)?.label} event</strong>
      <label>Time (s)<input type="number" step={0.01} min={0} value={ev.time} onChange={(e) => update({ time: Math.max(0, Number(e.target.value)) })} /></label>
      <span className="tc-small">{smpte(ev.time, track.fps)}</span>
      {ev.kind === 'midi' && ev.midi && <MidiEventEdit ev={ev} update={update} />}
      {(ev.kind === 'cue' || ev.kind === 'look') && <label>{ev.kind === 'cue' ? 'Cue' : 'Look'}<select value={ev.ref ?? ''} onChange={(e) => update({ ref: Number(e.target.value) })}>{options[ev.kind].map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>}
      {ev.kind === 'pyro' && <label>Device or group<select value={ev.group != null ? -ev.group : ev.ref ?? ''} onChange={(e) => { const v = Number(e.target.value); update(v < 0 ? { group: -v, ref: undefined, fire: undefined } : { ref: v, group: undefined, fire: undefined }); }}>{options.pyro.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>}
      {ev.kind === 'follow' && <><p className="muted-note">{followSummary(ev.spots, (id) => tracker.groups.find((g) => g.id === id)?.name || 'a group')}</p><button className="mini-btn" onClick={() => update({ spots: L.show.tracking?.spots || [] })} title="Replace with who's being followed right now">Use current tracking</button></>}
      {ev.kind === 'spotify' && <div className="insp-spotify"><SpotifyEdit lx={{ spotify: ev.spotify } as LxChange} edit={(p) => { if (p.spotify) update({ spotify: p.spotify }); }} /></div>}
      {ev.kind === 'house' && <label>Preset<select value={ev.preset ?? ''} onChange={(e) => update({ preset: Number(e.target.value) })}>{options.house.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>}
      {ev.kind === 'house' && <label title="Empty = the preset's own fade">Fade (s)<input type="number" step={0.5} min={0} value={ev.fade ?? ''} placeholder={String(L.show.house?.presets.find((p) => p.id === ev.preset)?.fade ?? '')} onChange={(e) => update({ fade: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} /></label>}
      {isLevel(ev.kind) && <label className="insp-level" title={ev.kind === 'videoMap' ? 'How much of the video\'s colour goes on the lights' : 'The video wall\'s opacity'}>Level<input type="range" min={0} max={100} step={1} value={Math.round((ev.level ?? 1) * 100)} onChange={(e) => update({ level: Number(e.target.value) / 100 })} /><input type="number" min={0} max={100} step={1} value={Math.round((ev.level ?? 1) * 100)} onChange={(e) => update({ level: Math.max(0, Math.min(100, Number(e.target.value) || 0)) / 100 })} />%</label>}
      {ev.kind === 'blackout' && <label className="check"><input type="checkbox" checked={!!ev.on} onChange={(e) => update({ on: e.target.checked })} />Blackout on</label>}
      {ev.kind === 'pyro' && <label title="How long every channel runs, unless a channel below has its own time">{hasFx && !hasPyro ? 'Run for' : 'Fire for'} (s)<input type="number" step={0.1} min={0.1} value={ev.duration || 0.5} onChange={(e) => { const d = Math.max(0.1, Number(e.target.value)); update({ duration: d }); }} /></label>}
      {ev.kind === 'cue' && <CueTimes cueId={ev.ref} />}
      {ev.kind === 'fxStop' && <label>Does<select value={ev.fxAction || 'stop'} onChange={(e) => update({ fxAction: e.target.value as NonNullable<TimelineEvent['fxAction']> })}>{fxActions.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>}
      {ev.kind === 'fxStop' && (ev.fxAction || 'stop') === 'stop' && <label title="How much of the running effects it stops — 100% stops them, 50% takes them down to half">Stops<input type="number" min={5} max={100} step={5} value={Math.round((ev.amount ?? 1) * 100)} onChange={(e) => update({ amount: Math.max(0.05, Math.min(1, Number(e.target.value) / 100)) })} />%</label>}
      {(ev.kind === 'blackout' || ev.kind === 'fxStop' || isLevel(ev.kind)) && <label title={ev.kind === 'blackout' ? 'How long the lights take to go out (or come up, for Lights up)' : ev.kind === 'fxStop' ? 'How long the effects take to fade away' : 'How long it takes to get to its level'}>Fade in (s)<input type="number" step={0.1} min={0} value={ev.fadeIn ?? ''} placeholder={ev.kind === 'blackout' ? '2' : '0'} onChange={(e) => update({ fadeIn: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} /></label>}
      {(ev.kind === 'blackout' || ev.kind === 'fxStop' || isLevel(ev.kind)) && <label title="At the end of its length: how long it takes to go back">Fade out (s)<input type="number" step={0.1} min={0} value={ev.fadeOut ?? ''} placeholder={ev.kind === 'blackout' ? '2' : '0'} disabled={(ev.kind === 'blackout' || isLevel(ev.kind)) && !ev.duration} onChange={(e) => update({ fadeOut: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} /></label>}
      {ev.kind === 'fxStop' && <label title="The effects are overridden for this long, then go back to how the cues have them">Lasts (s)<input type="number" step={0.1} min={0.1} value={ev.duration ?? 4} onChange={(e) => update({ duration: Math.max(0.1, Number(e.target.value) || 4) })} /></label>}
      {(ev.kind === 'blackout' || ev.kind === 'follow' || isLevel(ev.kind)) && <label title="Empty = until something else changes it. With a length, it goes back afterwards.">Lasts (s)<input type="number" step={0.1} min={0} value={ev.duration ?? ''} placeholder="—" onChange={(e) => update({ duration: e.target.value && Number(e.target.value) > 0 ? Number(e.target.value) : undefined })} /></label>}
      <Button size="sm" variant="ghost" onClick={() => { timelineClip = JSON.parse(JSON.stringify(ev)); L.notify('Copied — ⌘V pastes it at the playhead'); }} title="Copy (⌘C)"><Copy size={13} />Copy</Button>
      <Button size="sm" variant="danger" onClick={remove}><Trash2 size={13} />Delete</Button>
      {ev.kind === 'pyro' && <SfxEventChannels ev={ev} devs={devs} update={update} />}
    </div>
  );
}

/**
 * The channels a Pyro & SFX event fires, per unit: tick the ones to fire, and set each one's level and how long it runs.
 * Fixed channels (a hazer's fan) and safety channels are listed but not played here — fixed ones stay where
 * they're set on the Pyro & SFX screen; safety goes out by itself while armed.
 */
function SfxEventChannels({ ev, devs, update }: { ev: TimelineEvent; devs: import('./types').Fixture[]; update: (p: Partial<TimelineEvent>) => void }) {
  const L = useLumen();
  const dur = ev.duration && ev.duration > 0 ? ev.duration : 0.5;
  const live = eventChannels(ev, L.show);
  // The event's own choice, filled in from the defaults the first time a channel is changed.
  const current = (): NonNullable<TimelineEvent['fire']> => {
    const out: NonNullable<TimelineEvent['fire']> = {};
    for (const f of devs) { out[f.id] = {}; for (const c of live.filter((x) => x.f.id === f.id)) out[f.id][c.ch] = { value: c.value, ...(c.dur !== dur ? { dur: c.dur } : {}) }; }
    return out;
  };
  /** Save the choice; the event gets as long as its longest channel so the block on the lane shows it. */
  const save = (fire: NonNullable<TimelineEvent['fire']>) => {
    const longest = Math.max(0.1, ...Object.values(fire).flatMap((m) => Object.values(m).map((c) => c.dur || 0)));
    update({ fire, ...(longest > dur ? { duration: Math.round(longest * 100) / 100 } : {}) });
  };
  const setCh = (id: number, ch: number, patch: { value: number; dur?: number } | null) => {
    const fire = current();
    const m = { ...(fire[id] || {}) };
    if (patch) m[ch] = { ...(m[ch] || { value: 255 }), ...patch }; else delete m[ch];
    if (patch && patch.dur != null && Math.abs(patch.dur - dur) < 0.001) delete m[ch].dur;
    save({ ...fire, [id]: m });
  };
  const all = (id: number | null, on: boolean) => {
    const fire = current();
    for (const f of devs) {
      if (id != null && f.id !== id) continue;
      const cfg = sfxConfig(f);
      fire[f.id] = on ? Object.fromEntries(outputChannels(f, cfg).map((ch) => [ch, fire[f.id]?.[ch] || { value: isFiring(cfg.type) && ch === cfg.fireChannel ? cfg.fireValue : 255 }])) : {};
    }
    save(fire);
  };
  /** Copy the first unit's channels to every unit with the same channel layout. */
  const copyFirst = () => {
    const fire = current(), first = devs[0];
    for (const f of devs.slice(1)) if (f.channels === first.channels && f.model === first.model) fire[f.id] = JSON.parse(JSON.stringify(fire[first.id] || {}));
    save(fire); L.notify(`${first.name}'s channels copied to the other ${first.model} units`);
  };
  if (!devs.length) return <p className="muted-note sfx-ev-empty">Choose a unit or a group above.</p>;
  // What this event does, in a line per kind of thing: level, how long, and what keeps it safe.
  const pct = (v: number) => Math.round((v / 255) * 100);
  const lv = live.map((c) => pct(c.value)), ds = live.map((c) => c.dur);
  const span = (xs: number[], unit: string) => (xs.length ? (Math.min(...xs) === Math.max(...xs) ? `${Math.round(xs[0] * 100) / 100}${unit}` : `${Math.round(Math.min(...xs) * 100) / 100}–${Math.round(Math.max(...xs) * 100) / 100}${unit}`) : '—');
  const pyroDevs = devs.filter((f) => isFiring(sfxConfig(f).type));
  const ps = L.show.pyroSafety;
  const noSafety = pyroDevs.filter((f) => !f.channelNames.some((_, ch) => channelUse(f, ch, sfxConfig(f)) === 'safety'));
  const notArmed = pyroDevs.filter((f) => !(L.sfx.armed && L.sfx.armedIds.includes(f.id)));
  const zero = live.filter((c) => c.value === 0);
  const armedWarn = devs.some((f) => isFiring(sfxConfig(f).type) && !(L.sfx.armed && L.sfx.armedIds.includes(f.id)));
  return (
    <div className="sfx-ev">
      <div className="sfx-ev-head">
        <strong>Channels to fire</strong>
        <span className="muted-note">{live.length ? `${live.length} channel${live.length > 1 ? 's' : ''} on ${new Set(live.map((c) => c.f.id)).size} unit${new Set(live.map((c) => c.f.id)).size > 1 ? 's' : ''}` : 'Nothing ticked — this event does nothing'}{armedWarn ? ' · pyro only fires if armed at that moment' : ''}</span>
        {devs.length > 1 && <button className="chip-btn" onClick={copyFirst} title="Give every unit of the same type the first unit's channels">Same as first unit</button>}
        <button className="chip-btn" onClick={() => all(null, true)}>All</button>
        <button className="chip-btn" onClick={() => all(null, false)}>None</button>
      </div>
      <div className="sfx-ev-summary">
        <span><small>Goes to</small><b>{span(lv, '%')}</b></span>
        <span><small>For</small><b>{span(ds, ' s')}</b></span>
        {pyroDevs.length > 0 && <span><small>Master safety</small><b>{ps?.on ? `U${ps.universe + 1}.${ps.address} at ${pct(ps.value)}%` : 'Not set'}</b></span>}
        {pyroDevs.length > 0 && <span><small>Device safety</small><b>{noSafety.length === 0 ? 'On every unit' : noSafety.length === pyroDevs.length ? 'None' : `${pyroDevs.length - noSafety.length} of ${pyroDevs.length} units`}</b></span>}
      </div>
      {(zero.length > 0 || notArmed.length > 0 || (noSafety.length > 0 && !ps?.on)) && <ul className="sfx-ev-warns">
        {zero.length > 0 && <li>{zero.length} ticked channel{zero.length > 1 ? 's are' : ' is'} at 0% — {zero.length > 1 ? 'they do' : 'it does'} nothing.</li>}
        {notArmed.length > 0 && <li>{notArmed.length === pyroDevs.length ? 'The pyro here is not armed right now' : `${notArmed.map((f) => f.name).join(', ')} ${notArmed.length > 1 ? 'are' : 'is'} not armed right now`} — it only fires if it&apos;s armed when the playhead gets here.</li>}
        {noSafety.length > 0 && !ps?.on && <li>{noSafety.map((f) => f.name).join(', ')} {noSafety.length > 1 ? 'have' : 'has'} no safety channel and there is no master safety channel. Set one on the Pyro &amp; SFX screen.</li>}
      </ul>}
      <div className="sfx-ev-units">
        {devs.map((f) => {
          const cfg = sfxConfig(f), pyro = isFiring(cfg.type);
          const mine = live.filter((c) => c.f.id === f.id);
          return (
            <div className={'sfx-ev-unit' + (pyro ? ' pyro' : '')} key={f.id}>
              <div className="sfx-ev-unit-head"><strong>{f.name}</strong><small>{pyro ? 'Pyro' : 'Special effect'} · U{f.universe + 1}.{f.address}–{f.address + f.channels - 1}</small>
                {devs.length > 1 && <span className="sfx-ev-unit-btns"><button className="link-btn" onClick={() => all(f.id, true)}>All</button><button className="link-btn" onClick={() => all(f.id, false)}>None</button></span>}</div>
              <table className="sfx-ev-table">
                <thead><tr><th /><th>Channel</th><th>DMX</th><th>Level</th><th>For (s)</th></tr></thead>
                <tbody>{f.channelNames.map((name, ch) => {
                  const use = channelUse(f, ch, cfg), c = mine.find((x) => x.ch === ch);
                  if (use !== 'output') return <tr key={ch} className="sfx-ev-locked"><td /><td>{ch + 1}. {name}</td><td className="mono">{chanAddress(f, ch)}</td>
                    <td colSpan={2}>{use === 'fixed' ? `Fixed at ${Math.round(((cfg.fixed?.[ch] ?? 0) / 255) * 100)}% — set on Pyro & SFX` : use === 'safety' ? `Safety — held at ${Math.round(((ch === cfg.safetyChannel ? cfg.safetyValue : 255) / 255) * 100)}% while armed` : 'Not used'}</td></tr>;
                  return <tr key={ch} className={c ? 'on' : ''}>
                    <td><input type="checkbox" checked={!!c} onChange={(e) => setCh(f.id, ch, e.target.checked ? { value: pyro && ch === cfg.fireChannel ? cfg.fireValue : 255 } : null)} aria-label={`Fire ${name}`} /></td>
                    <td>{ch + 1}. {name}</td>
                    <td className="mono">{chanAddress(f, ch)}</td>
                    <td>{c ? <span className="sfx-ev-level"><input type="range" min={0} max={255} value={c.value} onChange={(e) => setCh(f.id, ch, { value: Number(e.target.value), dur: c.dur })} aria-label={`${name} level`} /><b>{Math.round((c.value / 255) * 100)}%</b></span> : <span className="faint">—</span>}</td>
                    <td>{c ? <input className="sfx-ev-dur" type="number" min={0.1} step={0.1} value={c.dur} onChange={(e) => setCh(f.id, ch, { value: c.value, dur: Math.max(0.1, Number(e.target.value)) })} aria-label={`${name} seconds`} /> : <span className="faint">—</span>}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
          );
        })}
      </div>
      <p className="muted-note">{chanUseLabels.fixed} and {chanUseLabels.safety.toLowerCase()} channels are set per device on the Pyro &amp; SFX screen.</p>
    </div>
  );
}

/** Muted preview that chases the player's clock; can be popped out to a projector or second screen. */
/** The back-wall video's address, and a loop that keeps a <video> (and any pop-out) on the player's clock. */
export function useVideoSync(v: React.RefObject<HTMLVideoElement | null>, track: Track) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let live = true; if (track.video) mediaUrl(track.video.mediaId).then((u) => { if (live) setSrc(u); }); return () => { live = false; }; }, [track.video]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const want = player.time - (track.audio ? track.videoOffset || 0 : 0);
      for (const el of [v.current, player.popout && !player.popout.closed ? (player.popout.document.querySelector('video') as HTMLVideoElement | null) : null]) {
        if (!el) continue;
        const loops = player.loop && !track.audio && !(player.start > 0) && player.end === Infinity;
        if (el.loop !== loops) el.loop = loops;
        followClock(el, want, player.playing, loops ? player.duration : 0);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [track, v]);
  return track.video ? src : null;
}

export function VideoPreview({ track }: { track: Track }) {
  const v = useRef<HTMLVideoElement>(null);
  const src = useVideoSync(v, track);
  // Shows what the wall shows: dimmed by the wall's level and the output's Brightness, black when either is Black.
  const L = useLumen();
  useSyncExternalStore(outputs.subscribe, () => outputs.version, () => 0);
  const level = wallLevel(L.show.videoWall);
  const popOut = () => { void outputs.displays().then((d) => outputs.openScreen(d.find((x) => x.id === outputs.screen.displayId) || d.find((x) => !x.primary) || d[0])); };
  return (
    <div className="video-preview">
      {src && <div className="vp-frame"><video ref={v} src={src} muted playsInline style={{ opacity: level }} /><FxHost video={v} opacity={level} /></div>}
      <button className="link-btn" onClick={popOut}><ExternalLink size={12} />Show on the video output</button>
    </div>
  );
}

/**
 * A cue's timing, edited here on the timeline: fade up, fade down, delay in (before the up fade) and delay out (before
 * the down fade). Changes the cue itself, so it runs the same from GO.
 */
function CueTimes({ cueId }: { cueId?: number }) {
  const L = useLumen();
  const cue = L.cues.list.find((c) => c.id === cueId);
  if (!cue) return null;
  const set = (p: Partial<import('./types').Cue>) => L.setShow((s) => ({ ...s, cues: (s.cues || []).map((c) => (c.id === cue.id ? { ...c, ...p } : c)) }));
  const num = (v: string) => Math.max(0, Math.round(Number(v) * 10) / 10);
  return <span className="cue-times">
    <b className="cue-times-q">Q{cue.number}</b>
    <label title="How long lights take to come up (and change colour or move)">Fade up<input type="number" step={0.5} min={0} value={cue.fade} onChange={(e) => set({ fade: num(e.target.value) })} />s</label>
    <label title="How long lights take to go down — empty = same as fade up">Fade down<input type="number" step={0.5} min={0} value={cue.fadeDown ?? ''} placeholder={String(cue.fade)} onChange={(e) => set({ fadeDown: e.target.value === '' ? undefined : num(e.target.value) })} />s</label>
    <label title="Wait before the up fade starts">Delay in<input type="number" step={0.5} min={0} value={cue.delay} onChange={(e) => set({ delay: num(e.target.value) })} />s</label>
    <label title="Wait before the down fade starts — empty = same as delay in">Delay out<input type="number" step={0.5} min={0} value={cue.delayOut ?? ''} placeholder={String(cue.delay)} onChange={(e) => set({ delayOut: e.target.value === '' ? undefined : num(e.target.value) })} />s</label>
  </span>;
}

/**
 * A hover pop-up that always stays inside the timeline's frame: it goes below the pill if it fits, otherwise above,
 * otherwise beside it, and is then nudged so no edge sticks out of the frame.
 */
function PopBox({ evId, children, ...rest }: { evId: number; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const frameEl = (el.closest('.tl-grid') || el.closest('.tl-scroll')) as HTMLElement | null;
    const pill = frameEl?.querySelector(`[data-ev="${evId}"]`) as HTMLElement | null;
    const scroller = el.closest('.tl-scroll');
    const place = () => {
      if (!frameEl || !pill) return;
      const F = frameEl.getBoundingClientRect(), P = pill.getBoundingClientRect(), m = 6;
      el.style.maxHeight = `${F.height - m * 2}px`;
      const w = el.offsetWidth, h = el.offsetHeight;
      // Anchor on the visible part of the pill (it may be scrolled half out of view).
      const pl = Math.max(P.left, F.left), pr = Math.min(P.right, F.right);
      const tries = [
        { x: pl, y: P.bottom + 4, ok: P.bottom + 4 + h <= F.bottom - m },
        { x: pl, y: P.top - 4 - h, ok: P.top - 4 - h >= F.top + m },
        { x: pr + 6, y: P.top + P.height / 2 - h / 2, ok: pr + 6 + w <= F.right - m },
        { x: pl - 6 - w, y: P.top + P.height / 2 - h / 2, ok: pl - 6 - w >= F.left + m },
      ];
      const t = tries.find((c) => c.ok) || (F.bottom - P.bottom > P.top - F.top ? tries[0] : tries[1]);
      const x = Math.min(Math.max(t.x, F.left + m), F.right - m - w);
      const y = Math.min(Math.max(t.y, F.top + m), F.bottom - m - h);
      el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.visibility = 'visible';
    };
    place();
    scroller?.addEventListener('scroll', place); window.addEventListener('resize', place);
    return () => { scroller?.removeEventListener('scroll', place); window.removeEventListener('resize', place); };
  });
  return <div ref={box} {...rest} style={{ position: 'fixed', visibility: 'hidden', transform: 'none', overflowY: 'auto' }}>{children}</div>;
}

/** The fade drawn inside a blackout or effects pill: the fade in at the start, the fade out after its length. */
function EventRamp({ ev, span }: { ev: TimelineEvent; span: number }) {
  // Always the shape of the event's intensity: ramp up over the fade in, flat while it runs, ramp down over the fade out.
  const fi = ev.kind === 'pyro' ? 0 : ev.fadeIn ?? (ev.kind === 'blackout' ? 2 : 0), fo = ev.kind === 'pyro' ? 0 : ev.fadeOut ?? (ev.kind === 'blackout' ? 2 : 0);
  const len = ev.duration || (ev.kind === 'fxStop' ? 4 : 0);
  const x = (t: number) => (Math.min(t, span) / span) * 100;
  const pts = ['M0 10', `L${x(fi)} 1`];
  if (len) pts.push(`L${x(len)} 1`, `L${x(len + fo)} 10`); else pts.push('L100 1');
  return <svg className="tl-cue-ramp" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><path className="fill" d={pts.join(' ') + (len ? '' : ' L100 10') + ' Z'} /><path d={pts.join(' ')} vectorEffect="non-scaling-stroke" /></svg>;
}

/** The fade drawn inside a cue's pill: rising over the up fade (after its delay), dashed falling over the down fade. */
function CueRamp({ cue, len }: { cue: import('./types').Cue; len: number }) {
  const W = 100, x = (t: number) => (t / len) * W;
  const up = { a: cue.delay || 0, b: (cue.delay || 0) + cue.fade };
  const split = cue.fadeDown != null || cue.delayOut != null;
  const dn = { a: cue.delayOut ?? cue.delay ?? 0, b: (cue.delayOut ?? cue.delay ?? 0) + (cue.fadeDown ?? cue.fade) };
  return <svg className="tl-cue-ramp" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
    {cue.fade > 0 && <><path className="fill" d={`M${x(up.a)} 10 L${x(up.b)} 0 L100 0 L100 10 Z`} /><path d={`M${x(up.a)} 10 L${x(up.b)} 0 L100 0`} vectorEffect="non-scaling-stroke" /></>}
    {split && (cue.fadeDown ?? cue.fade) > 0 && <path className="down" d={`M${x(dn.a)} 0 L${x(dn.b)} 10`} vectorEffect="non-scaling-stroke" />}
  </svg>;
}

/** Several events picked (box tool or shift-click): change them all at once. Empty boxes mean they differ. */
function BulkInspector({ ids, track, setEvents, clear }: { ids: number[]; track: Track; setEvents: (fn: (ev: TimelineEvent[]) => TimelineEvent[]) => void; clear: () => void }) {
  const L = useLumen();
  const evs = track.events.filter((e) => ids.includes(e.id));
  const cueIds = [...new Set(evs.filter((e) => e.kind === 'cue' && e.ref != null).map((e) => e.ref!))];
  const cues = (L.show.cues || []).filter((c) => cueIds.includes(c.id));
  const fadeK = (e: TimelineEvent) => e.kind === 'blackout' || e.kind === 'fxStop' || isLevel(e.kind);
  const fadeEvs = evs.filter(fadeK);
  const houseEvs = evs.filter((e) => e.kind === 'house');
  const same = <T,>(xs: T[]) => (xs.length && xs.every((x) => x === xs[0]) ? xs[0] : undefined);
  const setCues = (fn: (c: import('./types').Cue) => Partial<import('./types').Cue>) => L.setShow((s) => ({ ...s, cues: (s.cues || []).map((c) => (cueIds.includes(c.id) ? { ...c, ...fn(c) } : c)) }));
  const setEv = (pred: (e: TimelineEvent) => boolean, fn: (e: TimelineEvent) => Partial<TimelineEvent>) => setEvents((list) => list.map((x) => (ids.includes(x.id) && pred(x) ? { ...x, ...fn(x) } : x)));
  const shift = (d: number) => { const min = Math.min(...evs.map((e) => e.time)); const dd = Math.max(d, -min); setEv(() => true, (x) => ({ time: Math.round((x.time + dd) * 100) / 100 })); };
  const num = (v: string) => (v === '' ? null : Math.max(0, Number(v)));
  const kinds = [...new Set(evs.map((e) => laneInfo.find((l) => l.kind === e.kind)?.label || e.kind))];
  return (
    <div className="event-inspector bulk-inspector">
      <strong>{evs.length} events picked</strong><span className="muted-note">{kinds.join(' · ')}</span>
      <span className="bulk-move">Move<button className="mini-btn" onClick={() => shift(-1)}>−1 s</button><button className="mini-btn" onClick={() => shift(-0.1)}>−0.1</button><button className="mini-btn" onClick={() => shift(0.1)}>+0.1</button><button className="mini-btn" onClick={() => shift(1)}>+1 s</button></span>
      {cues.length > 0 && <>
        <label title="Fade for every picked cue">Cue fade (s)<input type="number" min={0} step={0.5} value={same(cues.map((c) => c.fade)) ?? ''} placeholder="mixed" onChange={(e) => { const v = num(e.target.value); if (v != null) setCues((c) => ({ fade: v, ...(c.fadeDown != null ? { fadeDown: v } : {}) })); }} /></label>
        <span className="bulk-move">{[1, 2, 3].map((n) => <button key={n} className="mini-btn" onClick={() => setCues((c) => ({ fade: n, ...(c.fadeDown != null ? { fadeDown: n } : {}) }))}>Fade {n} s</button>)}<button className="mini-btn" onClick={() => setCues((c) => ({ fade: 0, ...(c.fadeDown != null ? { fadeDown: 0 } : {}), ...(c.fade > 0 ? { fadeMem: { fade: c.fade, fadeDown: c.fadeDown } } : {}) }))}>Snap</button></span>
        <label title="Delay before every picked cue">Cue delay (s)<input type="number" min={0} step={0.5} value={same(cues.map((c) => c.delay || 0)) ?? ''} placeholder="mixed" onChange={(e) => { const v = num(e.target.value); if (v != null) setCues(() => ({ delay: v })); }} /></label>
        <label title="Empty = wait for GO">Cue follow (s)<input type="number" min={0} step={0.5} value={same(cues.map((c) => c.follow)) ?? ''} placeholder={same(cues.map((c) => c.follow)) === null ? 'GO' : 'mixed'} onChange={(e) => setCues(() => ({ follow: num(e.target.value) }))} /></label>
      </>}
      {fadeEvs.length > 0 && <>
        <label>Fade in (s)<input type="number" min={0} step={0.1} value={same(fadeEvs.map((e) => e.fadeIn)) ?? ''} placeholder="mixed" onChange={(e) => { const v = num(e.target.value); setEv(fadeK, () => ({ fadeIn: v ?? undefined })); }} /></label>
        <label>Fade out (s)<input type="number" min={0} step={0.1} value={same(fadeEvs.map((e) => e.fadeOut)) ?? ''} placeholder="mixed" onChange={(e) => { const v = num(e.target.value); setEv(fadeK, () => ({ fadeOut: v ?? undefined })); }} /></label>
      </>}
      {houseEvs.length > 0 && <label title="Empty = each preset's own fade">House fade (s)<input type="number" min={0} step={0.5} value={same(houseEvs.map((e) => e.fade)) ?? ''} placeholder="mixed" onChange={(e) => { const v = num(e.target.value); setEv((x) => x.kind === 'house', () => ({ fade: v ?? undefined })); }} /></label>}
      <Button size="sm" variant="ghost" onClick={clear}>Clear</Button>
      <Button size="sm" variant="danger" onClick={() => { setEvents((list) => list.filter((x) => !ids.includes(x.id))); clear(); }}><Trash2 size={13} />Delete {evs.length}</Button>
    </div>
  );
}

/**
 * Edit rows: which rows the timeline shows and in what order — saved with the show, the same on every piece's
 * timeline. A hidden row's events still play (its power button is what stops them playing).
 */
function RowsEditor({ at, close }: { at: { x: number; y: number }; close: () => void }) {
  const L = useLumen();
  const rows = rowsOf(L.show);
  const save = (next: { kind: TimelineEvent['kind']; shown: boolean }[]) => L.setShow((s) => ({ ...s, timelineRows: { order: next.map((r) => r.kind), hidden: next.filter((r) => !r.shown).map((r) => r.kind) } }));
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= rows.length) return; const n = [...rows]; [n[i], n[j]] = [n[j], n[i]]; save(n); };
  const [drag, setDrag] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.edit-rows-btn')) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('pointerdown', off); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('pointerdown', off); window.removeEventListener('keydown', esc); };
  }, [close]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div ref={box} className="rows-editor" role="dialog" aria-label="Edit rows" onPointerDown={(e) => e.stopPropagation()}
      // Fixed on the screen just under the button, so a small timeline (the Control page's drawer) can't cut it off.
      style={(() => { const W = window.innerWidth, H = window.innerHeight, top = Math.max(8, Math.min(at.y, H - 300)); return { left: Math.max(8, Math.min(at.x, W - 280)), top, maxHeight: H - top - 8 }; })()}>
      <b>Timeline rows</b>
      <small>For every piece. Tick to show, drag (or the arrows) to reorder. A hidden row still plays.</small>
      <ol>
        {rows.map((r, i) => (
          <li key={r.kind} className={(r.shown ? '' : 'off') + (drag === i ? ' dragging' : '')} draggable onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; }} onDragOver={(e) => { if (drag != null) e.preventDefault(); }} onDrop={() => { if (drag != null && drag !== i) { const n = [...rows]; const [m] = n.splice(drag, 1); n.splice(i, 0, m); save(n); } setDrag(null); }} onDragEnd={() => setDrag(null)}>
            <span className="rows-grip" aria-hidden>⋮⋮</span>
            <label><input type="checkbox" checked={r.shown} onChange={(e) => save(rows.map((x) => (x.kind === r.kind ? { ...x, shown: e.target.checked } : x)))} />{r.label}</label>
            <span className="rows-arrows">
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${r.label} up`}>↑</button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move ${r.label} down`}>↓</button>
            </span>
          </li>
        ))}
      </ol>
      <div className="rows-foot"><button type="button" className="link-btn" onClick={() => L.setShow((s) => ({ ...s, timelineRows: undefined }))}>Back to the usual order</button><button type="button" className="link-btn" onClick={close}>Done</button></div>
    </div>, document.body);
}
