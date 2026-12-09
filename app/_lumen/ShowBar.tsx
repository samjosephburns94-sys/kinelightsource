'use client';
import { FxHost } from './VideoFxPanel';
import { Circle, FolderOpen, Minus, Pause, Play, Plus, SkipBack } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { activeProduction, findTrack } from './acts';
import { followSummary } from './followspots';
import { tracker } from './tracking';
import { useLumen } from './context';
import { LOCKED_TIP, useShowLock } from './showLock';
import { player } from './player';
import { outputs, wallLevel } from './outputs';
import { drawWave, useWave } from './waveform';
import RenameCuePop from './RenameCuePop';
import { smpte } from './timeline';
import { usePlayerTime, useVideoSync } from './TrackTimeline';
import type { Track } from './types';
import { accentHex } from './look';

/** The closest the bar zooms in: two seconds across. */
const MIN_SPAN = 2;

/**
 * Control-screen strip: load a piece from the show and scrub along its track. Moving the playhead brings the
 * lights to the cue (or look / blackout) that the piece's timeline has at that point — pyro is never fired by scrubbing.
 * The bar shows the piece itself — its waveform, and the back-wall video live beside it — so you can follow the track
 * without opening the timeline. REC on: clicking the bar adds a cue there (from the lights as they are now).
 * Scroll on the bar (or pinch, or + / −) to zoom in and out round the pointer, down to two seconds across; shift +
 * scroll or a sideways swipe moves along. Drag any marker — cue, look, blackout, pyro, effects stop, tracking — to move
 * it, or select it and nudge with ← → (one frame; ⇧ ten).
 */
export default function ShowBar() {
  // Show mode: the bar can't be clicked, dragged or nudged to move the show (showLock.ts).
  const locked = useShowLock();
  const L = useLumen();
  usePlayerTime();
  const prod = activeProduction(L.show);
  const track = player.track ? findTrack(L.show, player.track.id) : null;
  const dur = Math.max(0.1, player.duration || track?.duration || 0);
  const t = player.time;
  const fps = track?.fps || 25;
  const [renaming, setRenaming] = useState<number | null>(null);
  const [spanSet, setSpanSet] = useState<number | null>(60); // seconds across (60 to start with; zoom to change it)
  const [start, setStart] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ id: number; time: number } | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [barW, setBarW] = useState(600);
  useLayoutEffect(() => {
    const el = bar.current; if (!el) return;
    const ro = new ResizeObserver(() => setBarW(el.clientWidth));
    ro.observe(el); setBarW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  // The playhead stays in the middle, with 60 s across to start with (zooming changes how many); before the start
  // and after the end of the track is just empty.
  const span = Math.max(MIN_SPAN, spanSet ?? 60);
  const clampStart = (x: number) => x;
  const v0 = t - span / 2;
  void start;
  const zoomed = true;

  const cueEvents = [...(track?.events || [])].sort((a, b) => a.time - b.time);
  const follows = cueEvents.filter((e) => e.kind === 'follow');
  const groupName = (id: number) => tracker.groups.find((g) => g.id === id)?.name || 'a group';
  const label = (ref?: number, kind?: string) => {
    if (kind === 'blackout') return 'BO';
    if (kind === 'follow') return 'Tracking';
    if (kind === 'fxStop') return 'FX stop';
    if (kind === 'pyro') return L.show.fixtures.find((f) => f.id === ref)?.name || 'Pyro';
    if (kind === 'look') return L.show.looks.find((l) => l.id === ref)?.name || 'Look';
    const c = L.cues.list.find((x) => x.id === ref);
    return c ? `Q${c.number}` : 'Q';
  };
  const load = (id: number) => {
    const piece = findTrack(L.show, id);
    if (!piece) return;
    L.cues.setSong(piece.id);
    setSpanSet((x) => x ?? 60); setSel(null);
    if (piece.audio || piece.video) { player.load(piece, { dark: !player.playing }); L.notify(`${piece.name} loaded — press play or drag along the bar`); }
    else L.notify(`${piece.name} has no track yet — add one on the Shows screen`);
  };
  const hasMedia = !!player.media && !!track;
  const rec = player.recording && hasMedia;
  const pct = (time: number) => ((time - v0) / span) * 100;
  const frame = (time: number) => Math.round(time * fps) / fps;
  const timeAt = (clientX: number) => { const r = bar.current!.getBoundingClientRect(); return Math.max(0, Math.min(dur, v0 + ((clientX - r.left) / r.width) * span)); };
  const moveEvent = (id: number, time: number) => player.actions?.edit(track!.id, (list) => list.map((e) => (e.id === id ? { ...e, time: Math.max(0, Math.min(dur, Math.round(time * 100) / 100)) } : e)));
  /** Zoom to show `next` seconds across, keeping the point under the pointer (or the playhead) where it is. */
  const setZoomAt = (next: number, at = t) => {
    void at;
    setSpanSet(Math.max(MIN_SPAN, Math.min(Math.max(60, dur * 1.2), next)));
  };
  const zoomIn = (at?: number) => setZoomAt(span / 2, at);
  const zoomOut = (at?: number) => setZoomAt(span * 2, at);
  /** Right-click: a marker's menu, or the bar's. */
  const barMenu = (e: React.MouseEvent) => {
    if (!hasMedia || !track || locked) return;
    const markId = (e.target as HTMLElement).closest<HTMLElement>('.sb-mark, .sb-follow')?.dataset.id;
    const ev = markId ? cueEvents.find((x) => x.id === Number(markId)) : undefined;
    if (ev) {
      const cue = ev.kind === 'cue' ? L.cues.list.find((c) => c.id === ev.ref) : undefined;
      L.openMenu(e, `${label(ev.ref, ev.kind)} · ${smpte(ev.time, fps).slice(3)}`, [
        { label: 'Play from here', run: () => { player.seek(ev.time); void player.play(); } },
        ...(cue ? [{ label: 'Rename…', run: () => setRenaming(cue.id) }, { label: `Go to Q${cue.number}`, run: () => L.cues.goTo(cue.id) }] : []),
        { label: 'Move to the playhead', run: () => moveEvent(ev.id, player.time) },
        'sep',
        { label: 'Delete this mark', danger: true, hint: 'The cue itself stays in the cue list', run: () => player.actions?.edit(track.id, (list) => list.filter((x) => x.id !== ev.id)) },
      ]);
      return;
    }
    const at = timeAt(e.clientX);
    L.openMenu(e, `${track.name} · ${smpte(at, fps).slice(3)}`, [
      { label: 'Play from here', run: () => { player.seek(at); void player.play(); } },
      { label: player.playing ? 'Pause' : 'Play', run: () => (player.playing ? player.pause() : void player.play()) },
      { label: 'Back to the start', run: () => player.seek(player.start) },
      'sep',
      { label: 'Record a cue here', hint: 'The lights as they are now, at this point in the track', run: () => L.cues.record(undefined, track.id, at) },
      { label: player.recording ? 'REC off' : 'REC on', run: () => player.setRecording(!player.recording) },
      'sep',
      { label: 'Zoom in here', run: () => zoomIn(at) },
      { label: 'Zoom out', disabled: !zoomed, run: () => zoomOut(at) },
    ]);
  };

  const down = (e: React.PointerEvent) => {
    if (locked) return;
    if (!hasMedia || e.button !== 0) return;
    const el = e.target as HTMLElement;
    const markId = el.closest<HTMLElement>('.sb-mark, .sb-follow')?.dataset.id;
    bar.current!.focus();
    // A cue's marker: select it; drag to move it.
    if (markId) {
      const id = Number(markId), ev = cueEvents.find((x) => x.id === id);
      if (!ev) return;
      setSel(id);
      const x0 = e.clientX, t0 = ev.time;
      let moved = false;
      bar.current!.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => { const r = bar.current!.getBoundingClientRect(); const nt = frame(t0 + ((m.clientX - x0) / r.width) * span); if (Math.abs(m.clientX - x0) > 3) moved = true; if (moved) setDrag({ id, time: Math.max(0, Math.min(dur, nt)) }); };
      const up = (m: PointerEvent) => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        setDrag(null);
        if (moved) { const r = bar.current!.getBoundingClientRect(); const nt = frame(t0 + ((m.clientX - x0) / r.width) * span); moveEvent(id, nt); L.notify(`${label(ev.ref, ev.kind)} moved to ${smpte(nt, fps).slice(3)}`); }
        else player.seek(ev.time);
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      return;
    }
    setSel(null);
    const at = frame(timeAt(e.clientX));
    // REC on: a click adds a cue right there, from the lights as they are now — or, in the Tracking lane underneath,
    // records who the lights are following from that point.
    const r = bar.current!.getBoundingClientRect(), inTracking = e.clientY > r.top + r.height * 0.62;
    if (rec && inTracking) {
      player.seek(at);
      player.recordAt(at, 'follow', undefined, { spots: L.show.tracking?.spots || [] });
      L.notify(`Tracking recorded at ${smpte(at, fps).slice(3)}: ${followSummary(L.show.tracking?.spots, groupName)}`);
      return;
    }
    if (rec) { player.seek(at); L.cues.record(undefined, track!.id, at); return; }
    // Otherwise drag to scrub.
    player.seek(at);
    bar.current!.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => player.seek(frame(timeAt(m.clientX)));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  // Scroll (or pinch) zooms round the pointer; shift + scroll or a sideways swipe moves along the piece.
  useEffect(() => {
    const el = bar.current; if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!player.media) return;
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!sideways && !e.shiftKey) { e.preventDefault(); if (e.deltaY) setZoomAt(span * Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), timeAt(e.clientX)); return; }
      const dx = sideways ? e.deltaX : e.deltaY;
      if (dx && zoomed) { e.preventDefault(); setStart(clampStart(v0 + (dx / el.clientWidth) * span)); }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // + and − zoom from anywhere on Control (not while typing).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!player.media || e.metaKey || e.ctrlKey || e.altKey || el?.closest('input, textarea, select, [contenteditable="true"]') || el === bar.current) return;
      if (e.key === '+' || e.key === '=') zoomIn();
      else if (e.key === '-' || e.key === '_') zoomOut();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  // Keys on the bar: ← → move the selected cue a frame (⇧ ten frames) or the playhead; + − zoom; Enter adds a cue at
  // the playhead (REC on); Delete takes the selected marker off the timeline; Esc deselects.
  const key = (e: React.KeyboardEvent) => {
    if (!hasMedia) return;
    const step = (e.shiftKey ? 10 : 1) / fps;
    const ev = sel != null ? cueEvents.find((x) => x.id === sel) : undefined;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); e.stopPropagation();
      if (locked) return;
      const d = e.key === 'ArrowLeft' ? -step : step;
      if (ev) { const nt = frame(ev.time + d); moveEvent(ev.id, nt); player.seek(nt); }
      else player.seek(frame(t + d));
      return;
    }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); e.stopPropagation(); zoomIn(); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); e.stopPropagation(); zoomOut(); return; }
    if (e.key === 'Enter' && rec) { e.preventDefault(); e.stopPropagation(); L.cues.record(undefined, track!.id, frame(t)); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && ev) {
      e.preventDefault(); e.stopPropagation();
      player.actions?.edit(track!.id, (list) => list.filter((x) => x.id !== ev.id)); setSel(null);
      L.notify(`${label(ev.ref, ev.kind)} taken off the timeline${ev.kind === 'cue' ? ' (the cue itself is still in the list)' : ''}`); return;
    }
    if (e.key === 'Escape' && sel != null) { e.stopPropagation(); setSel(null); }
  };

  // Time marks along the bar when zoomed in.
  const tick = span <= 2.5 ? 0.25 : span <= 6 ? 0.5 : span <= 12 ? 1 : span <= 35 ? 5 : span <= 65 ? 10 : 30;
  const ticks = zoomed ? Array.from({ length: Math.floor(span / tick) + 2 }, (_, i) => Math.ceil(v0 / tick) * tick + i * tick).filter((x) => x <= v0 + span) : [];
  const selEv = sel != null ? cueEvents.find((x) => x.id === sel) : undefined;

  return (
    <div className="show-bar">
      {renaming != null && <RenameCuePop cueId={renaming} onClose={() => setRenaming(null)} />}
      <label className="sb-load" title="Load a piece from the show">
        <FolderOpen size={14} />
        <select value={track?.id ?? ''} onChange={(e) => e.target.value && load(Number(e.target.value))} aria-label="Load from show">
          <option value="">Load from show…</option>
          {prod?.acts.map((a) => <optgroup key={a.id} label={a.name}>{a.tracks.map((p) => <option key={p.id} value={p.id}>{p.name}{p.audio || p.video ? '' : ' (no track)'}</option>)}</optgroup>)}
        </select>
      </label>
      <button className="sb-btn" onClick={() => player.seek(player.start)} disabled={!hasMedia || locked} title={locked ? LOCKED_TIP : 'To the start (Home)'}><SkipBack size={14} /></button>
      <button className="sb-btn play" onClick={() => (player.playing ? player.pause() : player.play())} disabled={!hasMedia} title="Play / pause (P)">{player.playing ? <Pause size={15} /> : <Play size={15} />}</button>
      <button className={'sb-btn sb-rec' + (rec ? ' on' : '')} disabled={!hasMedia} onClick={() => { player.setRecording(!player.recording); L.notify(player.recording ? 'REC on — click the bar to add a cue there (zoom in to place it to the frame), or play and press GO' : 'REC off'); }} title="Record cues (R). On: click the bar to add a cue there, or play and press GO" aria-pressed={rec}><Circle size={12} fill={rec ? 'currentColor' : 'none'} />REC</button>
      <span className="sb-time">{hasMedia ? smpte(drag ? drag.time : t, fps).slice(3) : '--:--:--'}</span>
      {hasMedia && track?.video && <BarVideo track={track} />}
      <div className={'sb-scrub' + (hasMedia ? '' : ' empty') + (rec ? ' rec' : '') + (zoomed ? ' zoomed' : '') + (locked ? ' locked' : '')} title={locked && hasMedia ? LOCKED_TIP : undefined} onContextMenu={barMenu} ref={bar} tabIndex={hasMedia ? 0 : -1} role="slider" aria-label={rec ? 'Piece timeline — click to add a cue' : 'Position in the piece'} aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(t)} aria-valuetext={smpte(t, fps).slice(3)} onPointerDown={down} onKeyDown={key}>
        {hasMedia && track && <BarWave track={track} from={v0} span={span} />}
        {ticks.map((x) => <span key={x} className="sb-tick" style={{ left: `${pct(x)}%` }}>{tick < 1 ? smpte(x, fps).slice(6, 11) : smpte(x, fps).slice(3, 8)}</span>)}
        {hasMedia && <div className="sb-fill" style={{ width: `${Math.max(0, Math.min(100, pct(t)))}%` }} />}
        <div className="sb-lane-label" aria-hidden>TRK</div>
        {hasMedia && follows.map((e, i) => {
          const at = drag?.id === e.id ? drag.time : e.time, end = follows[i + 1] ? follows[i + 1].time : dur;
          if (end < v0 || at > v0 + span) return null;
          const on = t >= at && t < end, txt = followSummary(e.spots, groupName);
          return <i key={e.id} data-id={e.id} className={'sb-follow' + (on ? ' on' : '') + (sel === e.id ? ' sel' : '') + (txt === 'No tracking' ? ' none' : '')} style={{ left: `${pct(at)}%`, width: `${Math.max(0.5, pct(Math.min(end, v0 + span)) - pct(at))}%` }} title={`${smpte(at, fps).slice(3)} · ${txt} — drag to move; select and ← → to nudge`}><b>{txt}</b></i>;
        })}
        {hasMedia && (() => {
          const marks = cueEvents.filter((e) => e.kind !== 'follow').map((e) => ({ e, at: drag?.id === e.id ? drag.time : e.time })).sort((a, b) => a.at - b.at);
          return marks.map(({ e, at }, i) => {
            if (at < v0 - span * 0.05 || at > v0 + span * 1.05) return null;
            // Each label gets the room up to the next marker, so close ones shorten instead of overlapping (zoom in to read them).
            const next = marks[i + 1], room = next ? ((next.at - at) / span) * barW - 7 : 160;
            return <i key={e.id} data-id={e.id} className={'sb-mark ' + e.kind + (at <= t ? ' past' : '') + (sel === e.id ? ' sel' : '')} style={{ left: `${pct(at)}%` }} title={`${label(e.ref, e.kind)} · ${smpte(at, fps).slice(3)} — drag to move; select and use ← → to nudge a frame`}>{room >= 9 && <b style={{ maxWidth: Math.min(160, room) }}>{label(e.ref, e.kind)}</b>}</i>;
          });
        })()}
        {!hasMedia && <span className="sb-hint">Load a piece with a track to scrub through its cues</span>}
        {hasMedia && rec && <span className="sb-hint rec">REC · click to add a cue · click the TRK lane to record tracking{zoomed ? '' : ' · zoom in to place it exactly'}</span>}
        {hasMedia && !rec && !cueEvents.length && <span className="sb-hint">Press REC, then click the bar to add cues — or place them on the Shows screen</span>}
      </div>
      <span className="sb-time dim">{hasMedia ? (selEv ? `${label(selEv.ref, selEv.kind)} ${smpte(drag?.id === selEv.id ? drag.time : selEv.time, fps).slice(3)}` : zoomed ? `${span < 10 ? span.toFixed(1) : Math.round(span)}s view` : smpte(dur, fps).slice(3, 11)) : ''}</span>
      <div className="sb-zoom">
        <button className="sb-btn" disabled={!hasMedia || !zoomed} onClick={() => zoomOut()} title="Zoom out (−, or scroll down on the bar)" aria-label="Zoom out"><Minus size={13} /></button>
        <button className="sb-btn" disabled={!hasMedia || span <= Math.min(MIN_SPAN, dur) + 0.01} onClick={() => zoomIn()} title="Zoom in (+, or scroll up / pinch on the bar)" aria-label="Zoom in"><Plus size={13} /></button>
      </div>
    </div>
  );
}

/** The piece's waveform (and beat grid) for the part of it the bar is showing. */
function BarWave({ track, from, span }: { track: Track; from: number; span: number }) {
  const c = useRef<HTMLCanvasElement>(null);
  const hw = useWave((track.audio || track.video)?.mediaId);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = c.current?.parentElement; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const cv = c.current; if (!cv || !size.w) return;
    const dpr = window.devicePixelRatio || 1, w = size.w, h = size.h;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const peaks = track.peaks || [], d = track.duration || 1;
    // The song's waveform is always green (as everywhere).
    if (hw) drawWave(g, hw, 0, w, 1, (x) => from + (x / w) * span, h * 0.31, h * 0.29, '#8fd14f');
    else if (peaks.length) {
      g.fillStyle = '#8fd14f88';
      const mid = h * 0.31, amp = h * 0.29;
      for (let x = 0; x < w; x++) {
        const a = from + (x / w) * span, b = from + ((x + 1) / w) * span;
        const i0 = Math.floor((a / d) * peaks.length), i1 = Math.max(i0 + 1, Math.ceil((b / d) * peaks.length));
        if (i0 >= peaks.length || i1 <= 0) continue;
        let m = 0; for (let i = Math.max(0, i0); i < Math.min(peaks.length, i1); i++) m = Math.max(m, peaks[i]);
        const y = Math.max(0.5, m * amp); g.fillRect(x, mid - y, 1, y * 2);
      }
    }
    if (track.bpm) {
      const step = 60 / track.bpm, off = track.beatOffset || 0, px = (step / span) * w;
      if (px >= 3) for (let k = Math.ceil((from - off) / step); off + k * step <= from + span; k++) {
        const x = ((off + k * step - from) / span) * w;
        g.fillStyle = k % 4 === 0 ? accentHex() + '30' : '#ffffff0d'; g.fillRect(Math.round(x), 0, 1, h * 0.62);
      }
    }
  }, [hw, track.peaks, track.duration, track.bpm, track.beatOffset, from, span, size]);
  return <canvas ref={c} className="sb-wave" style={{ width: size.w, height: size.h }} aria-hidden />;
}

/** The back-wall video, live, beside the bar (double-click to pop it out to a second screen). */
function BarVideo({ track }: { track: Track }) {
  const v = useRef<HTMLVideoElement>(null);
  const src = useVideoSync(v, track);
  // Shows what the wall shows: dimmed by the wall's level and the output's Brightness, black when either is Black.
  const L = useLumen();
  useSyncExternalStore(outputs.subscribe, () => outputs.version, () => 0);
  const level = wallLevel(L.show.videoWall);
  return <div className="sb-video" title={`The back-wall video, live — as the wall shows it (${Math.round(level * 100)}%)`}>{src && <video ref={v} src={src} muted playsInline style={{ opacity: level }} />}{src && <FxHost video={v} opacity={level} />}</div>;
}
