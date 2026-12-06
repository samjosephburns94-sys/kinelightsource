'use client';
import { ChevronDown, ChevronUp, GripHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { findTrack, mapTracks } from './acts';
import { useLumen } from './context';
import { player } from './player';
import { Timeline, usePlayerTime } from './TrackTimeline';
import { onPanel } from './panels';
import type { Track } from './types';

/**
 * Control: the loaded piece's full timeline, pulled up from the bottom of the stage view. Drag the tab to make it
 * taller or shorter (drag it right down to close); click the tab to open or close it. Inside: every lane, zoom
 * (scroll) to place cues to the frame, drag events, switch lanes on and off — while running the show.
 */
export default function TimelineDrawer() {
  const L = useLumen();
  usePlayerTime();
  const track = player.track ? findTrack(L.show, player.track.id) : null;
  const [h, setH] = useState(() => { try { const v = Number(localStorage.getItem('lumen-drawer-h')); return Number.isFinite(v) && v > 0 ? v : 320; } catch { return 320; } });
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('lumen-drawer-open') === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('lumen-drawer-h', String(Math.round(h))); localStorage.setItem('lumen-drawer-open', open ? '1' : '0'); } catch { /* ignore */ } }, [h, open]);
  const box = useRef<HTMLDivElement>(null);
  // A key can open and close it (Stream Deck, MIDI, APC).
  // Closing slides down with the timeline still showing; it's taken away once the slide has finished.
  const [shown, setShown] = useState(open);
  const [dragNow, setDragNow] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setShown(open), open ? 0 : 380); return () => window.clearTimeout(t); }, [open]);
  /**
   * The heights the drawer can stop at: the bottom of each row of the timeline (so it locks onto every row), up to its
   * full height — it can't be pulled taller than the timeline goes, nor past the top of the stage.
   */
  const stops = () => {
    const el = box.current, parent = el?.parentElement; if (!el || !parent) return { list: [] as number[], max: 320 };
    const tab = (el.querySelector('.tld-tab') as HTMLElement | null)?.offsetHeight || 0;
    const body = el.querySelector('.tld-body') as HTMLElement | null, wrap = body?.querySelector('.timeline-wrap') as HTMLElement | null;
    const room = parent.clientHeight - 40;
    if (!body || !wrap) return { list: [], max: Math.min(room, 320) };
    const top = body.getBoundingClientRect().top - body.scrollTop;
    const pad = parseFloat(getComputedStyle(body).paddingBottom) || 0;
    const rows = [...wrap.querySelectorAll('.wave-lane, .lane')].map((r) => Math.round(r.getBoundingClientRect().bottom - top + tab + pad));
    // How tall the timeline really is: the bottom of its last row, or of the event panel under it if one is open.
    const bottoms = [...wrap.querySelectorAll('.wave-lane, .lane, .tl-bottom')].map((r) => r.getBoundingClientRect().bottom - top);
    const full = Math.round(tab + Math.max(0, ...bottoms) + pad);
    const max = Math.min(room, full);
    const list = [...new Set([...rows, full])].filter((x) => x <= max).sort((a, b) => a - b);
    if (!list.length || list[list.length - 1] < max) list.push(max);
    return { list, max };
  };
  const dragging = useRef(false);
  /** The drawer's full height last time it was measured (to tell if it was fully open). */
  const fullAt = useRef<number | null>(null);
  /**
   * The tab (and a Stream Deck / MIDI key) steps through: closed → the track and cues → everything → the track and
   * cues → closed, and round again.
   */
  const levelRef = useRef(open ? 2 : 0), dirRef = useRef(1), smallH = useRef<number | null>(null), fullH = useRef<number | null>(null);
  const cueHeight = () => {
    const el = box.current, body = el?.querySelector('.tld-body') as HTMLElement | null, lane = el?.querySelector('.lane.lane-cue') as HTMLElement | null;
    if (!el || !body || !lane) return null;
    const tab = (el.querySelector('.tld-tab') as HTMLElement | null)?.offsetHeight || 0, pad = parseFloat(getComputedStyle(body).paddingBottom) || 0;
    return Math.round(lane.getBoundingClientRect().bottom - (body.getBoundingClientRect().top - body.scrollTop) + tab + pad);
  };
  const cycle = () => {
    const cur = levelRef.current;
    if (cur >= 2) dirRef.current = -1; else if (cur <= 0) dirRef.current = 1;
    const next = Math.max(0, Math.min(2, cur + dirRef.current));
    levelRef.current = next;
    if (next === 0) { setOpen(false); return; }
    // Head straight for the height it had last time (so it slides there in one go), then fine-tune once measured.
    const guess = next === 2 ? fullH.current : smallH.current;
    if (guess) setH(guess);
    setOpen(true);
    // Once the timeline is there to measure: up to the bottom of the cues row, or all of it.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const { max } = stops(), c = cueHeight();
      if (c) smallH.current = Math.min(max, c);
      fullH.current = max;
      setH(next === 2 ? max : Math.min(max, c ?? smallH.current ?? 220));
    }));
    // And once it has finished opening (the rows are all laid out by then): exactly to the bottom of the cues row.
    if (next === 1) window.setTimeout(() => { if (levelRef.current !== 1) return; const c = cueHeight(); if (c) { smallH.current = c; setH(Math.min(stops().max, c)); } }, 420);
  };
  const cycleRef = useRef(cycle);
  useEffect(() => { cycleRef.current = cycle; });
  useEffect(() => onPanel('timeline', () => cycleRef.current()), []);
  const nearest = (list: number[], v: number) => list.reduce((b, x) => (Math.abs(x - v) < Math.abs(b - v) ? x : b), list[0] ?? v);
  // Keep it no taller than the timeline (and the stage) whenever either changes size.
  useEffect(() => {
    if (!open) return;
    // Fully open and the timeline gets taller (cues spread over rows, a lane back on): it grows to show it all.
    const fix = () => {
      if (dragging.current) return;
      const { list, max } = stops(), prev = fullAt.current;
      fullAt.current = max;
      // Part-open (the track and cues): stay at the bottom of the cues row, whatever else changes size.
      if (levelRef.current === 1) { const c = cueHeight(); if (c) { setH(Math.min(max, c)); return; } }
      setH((x) => (prev != null && x >= prev - 2 && max > x ? max : x > max ? max : list.length && !list.includes(x) ? nearest(list, x) : x));
    };
    const t = window.setTimeout(fix, 60);
    // Pulled up further than the timeline goes (or the timeline got shorter — a lane switched off, cue rows closed up):
    // it pulls itself back down.
    const ro = new ResizeObserver(fix), parent = box.current?.parentElement, grid = box.current?.querySelector('.timeline-wrap');
    if (parent) ro.observe(parent);
    if (grid) ro.observe(grid);
    box.current?.querySelectorAll('.tl-grid, .tl-bottom').forEach((el) => ro.observe(el));
    return () => { window.clearTimeout(t); ro.disconnect(); };
  }, [open, track?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The stage above fits in what's left (the plan view refits itself to the smaller space).
  useEffect(() => { box.current?.parentElement?.style.setProperty('--tld-h', `${open ? h : 0}px`); }, [open, h]);
  const drag = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const parent = box.current?.parentElement; if (!parent) return;
    const y0 = e.clientY, h0 = open ? h : 0;
    let moved = false, st = stops();
    dragging.current = true; setDragNow(true); parent.classList.add('tld-drag');
    const move = (m: PointerEvent) => {
      const nh = h0 + (y0 - m.clientY);
      if (Math.abs(y0 - m.clientY) > 4) moved = true;
      if (!moved) return;
      if (nh < 90) { setOpen(false); return; }
      if (!open && !st.list.length) { setOpen(true); requestAnimationFrame(() => { st = stops(); }); }
      setOpen(true);
      const clamped = Math.min(st.max, Math.max(160, nh));
      setH(st.list.length ? nearest(st.list.filter((x) => x >= 120), clamped) : clamped);
    };
    const up = () => {
      dragging.current = false; setDragNow(false); parent.classList.remove('tld-drag');
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (!moved) { cycle(); return; }
      // Dragged: where it ended up counts as part-open or fully open.
      requestAnimationFrame(() => { levelRef.current = !box.current?.classList.contains('open') ? 0 : (box.current.offsetHeight >= stops().max - 2 ? 2 : 1); });
      // Let go: settle on a row, no taller than the timeline.
      requestAnimationFrame(() => { const { list, max } = stops(); setH((x) => Math.min(max, list.length ? nearest(list, x) : x)); });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const edit = (fn: (t: Track) => Track) => { if (track) L.setShow((s) => mapTracks(s, (t) => (t.id === track.id ? fn(t) : t))); };
  return (
    <div className={'tl-drawer' + (open ? ' open' : '') + (dragNow ? ' dragging' : '')} ref={box} style={{ height: open ? h : 0 }}>
      <div className="tld-tab" onPointerDown={drag} title="Drag up to open the piece's timeline and make it bigger — drag down to close · click to open or close" role="button" aria-expanded={open}
        tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cycle(); } if (e.key === 'ArrowUp') { setOpen(true); setH((x) => Math.min(stops().max, x + 40)); } if (e.key === 'ArrowDown') setH((x) => { if (x - 40 < 160) setOpen(false); return Math.max(160, x - 40); }); }}>
        <GripHorizontal size={13} />
        <span>Timeline{track ? ` · ${track.name}` : ''}</span>
        {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
      </div>
      {(open || shown) && <div className="tld-body">
        {track && (track.audio || track.video) ? <Timeline track={track} editTrack={edit} compact />
          : <p className="muted-note">{track ? 'This piece has no track yet — add its audio or video on the Shows screen.' : 'Load a piece (the folder button on the show bar) to see its timeline here.'}</p>}
      </div>}
    </div>
  );
}
