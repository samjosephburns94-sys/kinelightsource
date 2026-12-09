'use client';
import { MixerStepEdit } from './MixerStepEdit';
import { captureScene } from './appAudio';
import { MoreHorizontal, Crosshair, SlidersVertical, ChevronDown, ChevronRight, TrendingDown, Disc3, AlarmClock, Clock, BellRing, Eraser, Pause, ClipboardCheck, SeparatorHorizontal, Hourglass, Square, Video, Timer, Moon, Sunrise, LampCeiling, ArrowDown, ArrowUp, GripVertical, Clapperboard, Hash, StickyNote, FolderPlus, ListOrdered, ListRestart, TriangleAlert, Scissors, History, Music, Copy, ClipboardPaste, CopyPlus, Play, Plus, RefreshCw, SkipBack, SkipForward, Trash2, Upload } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { activeProduction, allTracks, cueLabel, findTrack, mapProduction, mapTracks, newSong } from './acts';
import { useLumen, usePageMenu } from './context';
import CueHistory from './CueHistory';
import { clashCount, moveToNumber, withNumbers } from './cueNumbers';
import RenumberPop from './RenumberPop';
import { askedPiece, clearAsked } from './showsOpen';
import { cueMenu, goMenu } from './menus';
import type { MenuItem } from './ContextMenu';
import { copyAct, copyCues, copyPiece, copyShow, duplicateShow, getClip, pasteAct, pasteCues, pastePiece, pasteShow, setClip, type Clip } from './copyShow';
import { deleteMedia, getMedia, mediaDuration, putMedia } from './media';
import { player } from './player';
import { CallBoard } from './CallBoard';
import { LevelCtl } from './LevelCtl';
import { LOCKED_TIP, showMode as showModeStore } from './showLock';
import { soundFileOf } from './trackLevel';
import { side, stepPlayer, subscribeSteps } from './stepSound';
import { askForPiece } from './showsOpen';
import { detectTempo, peaksOf, smpte } from './timeline';
import { Timeline, TrackHeader, type MediaSlot } from './TrackTimeline';
import { assignMedia, mediaItems, MediaPicker, TrimDialog } from './MediaPage';
import { lxAutoHouse, lxNextPiece, POST_SHOW } from './house';
import { startRehearsalTracking } from './TrackingPage';
import type { Act, Cue, Interval, LxChange, Production, Track } from './types';
import { Button, Empty, PageHead } from './ui';
import { downloadShow, pickShowFile, printCueSheet } from './showFile';
import { PreShowButton } from './PreShowCheck';
import { roColor, stepLabel, rowTimes, timerSecs, lxLen, mmss, spotifySecs, SPOTIFY_ACTIONS, spotifyName, spotifyUriOf, fadeSecs, fadeTargetLine, fadeChoices, FADE_WHAT } from './runningOrder';
import { stepPeaks } from './peakCache';
import { makeWaveform, useWave, waveBars, waveNow } from './waveform';
import { drawStage, type StageEvent } from './stageDraw';
import { followsFromStart, projectChain, type ProjItem } from './runningOrder';

type Pick = 'all' | 'loose' | number;
/** Each act gets its own colour down the running order. */
const actColors = ['#fbbf24', '#38bdf8', '#f472b6', '#a78bfa', '#34d399', '#fb923c'];

/**
 * Cue lists can be shown ascending (first cue at the top) or descending (last cue at the top). It only changes how a
 * list is shown — GO always runs the cues in order. Remembered separately for a piece's own list and the running order.
 */
type SortDir = 'asc' | 'desc';
type SortKey = 'piece' | 'order';
const SORT_DEFAULT: Record<SortKey, SortDir> = { piece: 'desc', order: 'asc' };
const sortSubs = new Set<() => void>();
const sortRead = (k: SortKey): SortDir => { try { const v = localStorage.getItem('kinelight-cue-sort-' + k); return v === 'asc' || v === 'desc' ? v : SORT_DEFAULT[k]; } catch { return SORT_DEFAULT[k]; } };
function useCueSort(k: SortKey): [SortDir, (d: SortDir) => void] {
  const dir = useSyncExternalStore((f) => { sortSubs.add(f); return () => { sortSubs.delete(f); }; }, () => sortRead(k), () => SORT_DEFAULT[k]);
  return [dir, (d) => { try { localStorage.setItem('kinelight-cue-sort-' + k, d); } catch { /* ignore */ } sortSubs.forEach((f) => f()); }];
}
/** Ascending / Descending for the cue lists. */
function CueSortSwitch({ k }: { k: SortKey }) {
  const [dir, set] = useCueSort(k);
  return <span className="mode-switch cue-sort-switch" role="group" aria-label="Sort cues" title="How the cue lists are shown. GO always runs the cues in order, whichever way they're listed.">
    <button className={dir === 'asc' ? 'on' : ''} aria-pressed={dir === 'asc'} onClick={() => set('asc')}><ArrowUp size={12} />Ascending</button>
    <button className={dir === 'desc' ? 'on' : ''} aria-pressed={dir === 'desc'} onClick={() => set('desc')}><ArrowDown size={12} />Descending</button>
  </span>;
}
/** A cue's number: typed, then set with Enter or by clicking away. Whole numbers; a cue already on that number moves up. */
function CueNumberCell({ cue, commit }: { cue: Cue; commit: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => { if (draft == null) return; const n = Math.round(Number(draft)); setDraft(null); if (draft.trim() !== '' && Number.isFinite(n) && n >= 1 && n !== cue.number) commit(n); };
  return <input className="cell-input fid" type="number" min={1} step={1} value={draft ?? cue.number} title="Whole numbers. Press Enter to set it — if another cue has that number, it and the cues after it move up one."
    onChange={(e) => setDraft(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); else if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); } }} aria-label={`Number of cue ${cue.number}`} />;
}
/**
 * The Cues tab of the left column: every cue of the open piece (and only that piece), in the order chosen for piece
 * lists. Click one to find it in the table; double-click to go to it; right-click for its menu.
 */
function PieceCueList({ piece, cues: inOrder, back }: { piece: Track; cues: Cue[]; back: () => void }) {
  const L = useLumen();
  const [dir] = useCueSort('piece');
  const cues = dir === 'desc' ? [...inOrder].reverse() : inOrder;
  const live = L.cues.current, nextId = (() => { const i = L.cues.list.findIndex((c) => c.id === live); return L.cues.list[i + 1]?.id; })();
  const find = (id: number) => { const row = document.getElementById(`cue-row-${id}`); if (!row) return; row.scrollIntoView({ block: 'center', behavior: 'smooth' }); row.classList.remove('found'); void row.offsetWidth; row.classList.add('found'); };
  return (
    <div className="side-cues-list">
      <div className="side-cues-head"><b>{piece.name}</b><small>{cues.length} cue{cues.length === 1 ? '' : 's'}</small><CueSortSwitch k="piece" /></div>
      {!cues.length ? <p className="muted-note">No cues in this piece yet — set the lights and press Record cue.</p>
        : cues.map((c) => (
          <button key={c.id} className={'side-cue' + (c.id === live ? ' live' : c.id === nextId ? ' next' : '')} onClick={() => find(c.id)} onDoubleClick={() => L.cues.goTo(c.id)} onContextMenu={(e) => L.openMenu(e, `Q${c.number}${c.name ? ' · ' + c.name : ''}`, cueMenu(L, c))} title={`${c.name || 'Cue ' + c.number} — click to find it in the list, double-click to go to it${c.note ? ` · note: ${c.note}` : ''}`}>
            <b>Q{c.number}</b><span>{c.name || <i>No name</i>}</span><small>{c.delay ? `${c.delay}+` : ''}{c.fade}s{c.follow != null ? ' ↻' : ''}</small>{c.id === live ? <em>LIVE</em> : c.id === nextId ? <em className="nx">NEXT</em> : null}
          </button>
        ))}
      <button className="link-btn side-cues-back" onClick={back}>‹ Running order</button>
    </div>
  );
}
/** Renumber button for a cue list, with a warning when cues in it share a number. */
function RenumberButton({ trackId, small }: { trackId?: number | null; small?: boolean }) {
  const L = useLumen();
  const [open, setOpen] = useState(false);
  const clashes = clashCount(L.show, trackId);
  return <>
    {clashes > 0 && <span className="cue-clash" title="Cues that share a number, or have a point number. Renumber gives each its own whole number without changing the order."><TriangleAlert size={12} />{clashes} to fix</span>}
    <Button size={small ? 'sm' : undefined} variant={small ? 'outline' : 'ghost'} title="Renumber the cues — match the line numbers, 1 2 3 in each piece, or only fix clashes. The order doesn't change." onClick={() => setOpen(true)}><ListRestart size={small ? 13 : 15} />Renumber</Button>
    {open && <RenumberPop trackId={trackId} onClose={() => setOpen(false)} />}
  </>;
}

/** Cues, organised as show → acts → songs → cues. A song can carry its track (audio / video) and a timeline. */
export default function CuesPage() {
  const L = useLumen();
  const { show, setShow } = L;
  const prods = show.productions || [];
  const prod = activeProduction(show);
  // Shows always opens on the running order; pieces are opened from there. (A link that asked for a piece — Media ›
  // Open in Shows — opens that piece.)
  const [sel, setSel] = useState<Pick>(() => { const want = askedPiece(); return want != null && findTrack(L.show, want) ? want : 'all'; });
  useEffect(() => { clearAsked(); }, []);
  const [choosing, setChoosing] = useState<MediaSlot | null>(null);
  const [busy, setBusy] = useState('');
  const fileIn = useRef<HTMLInputElement>(null);
  const target = useRef<{ actId: number; songId?: number } | null>(null);
  const videoIn = useRef<HTMLInputElement>(null);

  // Every show starts with one act so there's somewhere to put songs.
  useEffect(() => {
    if (prods.length) return;
    const id = Date.now();
    const name = show.shows.find((s) => s.id === show.activeShow)?.name || 'Show';
    setShow((s) => (s.productions?.length ? s : { ...s, productions: [{ id, name, acts: [{ id: id + 1, name: 'Act 1', tracks: [] }] }], activeProduction: id }));
  }, [prods.length, setShow, show.shows, show.activeShow]);

  // A piece that's open stays open, whatever the show does: GO never carries the page into the next piece.
  const song = typeof sel === 'number' ? findTrack(show, sel) : null;
  /** Where the show is: the piece its live cue belongs to (if that isn't the piece that's open). */
  const livePiece = (() => { const c = L.cues.list.find((x) => x.id === L.cues.current); const t = c?.trackId != null ? findTrack(show, c.trackId) : null; return t && song && t.id !== song.id ? t : null; })();
  /**
   * GO while a piece is open (Space, or the GO button here): it runs this piece's cues and stops at its last one — it
   * never runs on into the next piece or a step between pieces. If the show is somewhere else, it starts this piece at
   * its first cue. Returns true when GO has been dealt with here (so the show's own GO mustn't also run).
   */
  const pieceGo = (): boolean => {
    if (!song) return false;
    const mine = L.cues.list.filter((c) => c.trackId === song.id);
    if (!mine.length) { L.notify(`${song.name} has no cues yet — nothing for GO to run here`); return true; }
    const at = mine.findIndex((c) => c.id === L.cues.current);
    if (at < 0) { L.steps.runPiece(song.id); L.notify(`${song.name}: started at its first cue`); return true; }
    if (at === mine.length - 1) { L.notify(`That was the last cue of ${song.name}. GO stops here while the piece is open — open the Running order to carry on with the show`); return true; }
    const next = L.steps.lines[L.steps.pos + 1];
    if (next && next.kind === 'cue' && next.cue.id === mine[at + 1].id) return false; // the show's own GO does exactly this
    L.cues.goTo(mine[at + 1].id); return true;
  };
  const pieceGoRef = useRef(pieceGo); useEffect(() => { pieceGoRef.current = pieceGo; });
  /** The left column, with a piece open: the running order, or this piece's cues. */
  const [sideTab, setSideTab] = useState<'order' | 'cues'>('order');
  const pick = (v: Pick) => { setSel(v); L.cues.setSong(typeof v === 'number' ? v : null); };
  useEffect(() => { const f = () => { setSel('all'); L.cues.setSong(null); }; window.addEventListener('kinelight-clear', f); return () => window.removeEventListener('kinelight-clear', f); });
  useEffect(() => { if (song && (song.audio || song.video)) player.load(song, { dark: !player.playing }); }, [song?.id, song?.audio?.mediaId, song?.video?.mediaId]); // eslint-disable-line react-hooks/exhaustive-deps

  const editProd = (fn: (p: Production) => Production) => prod && setShow((s) => mapProduction(s, prod.id, fn));
  const editAct = (actId: number, fn: (a: Act) => Act) => editProd((p) => ({ ...p, acts: p.acts.map((a) => (a.id === actId ? fn(a) : a)) }));
  const editTrack = (id: number, patch: Partial<Track> | ((t: Track) => Track)) => setShow((s) => mapTracks(s, (t) => (t.id === id ? (typeof patch === 'function' ? patch(t) : { ...t, ...patch }) : t)));
  const cuesOf = (trackId: number | null) => L.cues.list.filter((c) => (trackId == null ? c.trackId == null || !findTrack(show, c.trackId) : c.trackId === trackId));
  const loose = cuesOf(null);

  const addAct = () => editProd((p) => ({ ...p, acts: [...p.acts, { id: Date.now(), name: `Act ${p.acts.length + 1}`, tracks: [] }] }));
  const addSong = (actId: number, index?: number) => {
    const count = prod?.acts.reduce((n, a) => n + a.tracks.length, 0) || 0;
    const t = newSong(`Piece ${count + 1}`);
    editAct(actId, (a) => { const tracks = [...a.tracks]; tracks.splice(index ?? tracks.length, 0, t); return { ...a, tracks }; });
    pick(t.id);
  };
  // LX changes (house lights) in the running order: at the start of an act or after a piece.
  const lxAt = (actId: number, after: number | null) => (prod?.lx || []).filter((x) => x.actId === actId && x.after === after);
  /** Put a step at its place in the list: before `beforeId` if given (same slot), else at the end of its slot. */
  const placeLx = (list: LxChange[], item: LxChange, beforeId?: number | null) => {
    const rest = list.filter((x) => x.id !== item.id);
    let at = beforeId != null ? rest.findIndex((x) => x.id === beforeId && x.actId === item.actId && x.after === item.after) : -1;
    if (at < 0) { const last = rest.map((x, i) => (x.actId === item.actId && x.after === item.after ? i : -1)).filter((i) => i >= 0).at(-1); at = last != null ? last + 1 : rest.length; }
    rest.splice(at, 0, item); return rest;
  };
  const addLx = (actId: number, after?: number | null, kind: LxChange['kind'] = 'house', beforeId?: number | null) => {
    const presets = show.house?.presets || [];
    if (kind === 'house' && !presets.length) { L.notify('Make house presets on the House lights screen first (Preshow, Show, Interval…)'); }
    const act = prod?.acts.find((a) => a.id === actId);
    const at = after !== undefined ? after : act?.tracks.at(-1)?.id ?? 0;
    const id = Math.max(0, ...(prod?.lx || []).map((x) => x.id)) + 1;
    editProd((p) => ({ ...p, lx: placeLx(p.lx || [], { id, actId, after: at, kind, preset: kind === 'house' ? presets[0]?.id ?? null : null, auto: false, media: null, ...(kind === 'wait' ? { wait: 10 } : kind === 'timer' ? { timer: 300 } : kind === 'spotify' ? { spotify: { action: 'playUri' as const, uri: L.show.spotifyPlaylists?.[0]?.uri } } : kind === 'fade' ? { fadeOf: { what: 'sound' as const, to: 0, secs: 5, stop: true } } : kind === 'mixer' ? { mixer: captureScene(3) } : {}) }, beforeId) }));
    if (kind === 'audio' || kind === 'video') setStepMedia({ id, kind });
  };
  // Dragging in the running order (left and right): an Add button (a new thing) or an existing step (moving it).
  // A space opens where it will go; letting go puts it there.
  const [newDrag, setNewDrag] = useState<Drag | null>(null);
  const [newAt, setNewAt] = useState<DropAt | null>(null);
  /** Every place a step can go, in running order: the start of each act, then after each of its pieces. */
  const lxSlots = () => [...(prod?.acts || []).flatMap((a) => [{ actId: a.id, after: null as number | null }, { actId: a.id, after: 0 as number | null }, ...a.tracks.map((t) => ({ actId: a.id, after: t.id as number | null }))]), { actId: POST_SHOW, after: null as number | null }];
  /** Drop handlers for a gap (pre-show / interval before `actId`, or the post-show). */
  const dropNew = () => {
    const d = newDrag, at = newAt; setNewDrag(null); setNewAt(null);
    if (!d || !at) return;
    if (at.kind === 'piece') { if (d.kind === 'piece') addSong(at.actId, at.index); return; }
    if (d.kind === 'piece') return;
    if (d.moveId != null) moveLx(d.moveId, at.actId, at.after, at.beforeId);
    else addLx(at.actId, at.after as number | undefined, d.kind, at.beforeId);
  };
  const moveLx = (id: number, actId: number, after: number | null, beforeId?: number | null) => editProd((p) => { const x = (p.lx || []).find((y) => y.id === id); return x ? { ...p, lx: placeLx(p.lx || [], { ...x, actId, after }, beforeId === id ? null : beforeId) } : p; });
  const dz = makeDz(newDrag, newAt, setNewAt, dropNew);
  // Pointer dragging (works with a mouse, trackpad or touch): press on an Add button or a step and move it. The
  // running order (left and right) shows a space where it will go; let go to put it there. A press without moving
  // is a normal click.
  const [ghost, setGhost] = useState<{ x: number; y: number; label: string } | null>(null);
  const atRef = useRef<DropAt | null>(null);
  const dragged = useRef(false);
  const targetAt = (x: number, y: number, kind: AddKind): DropAt | null | 'keep' => {
    const el = document.elementFromPoint(x, y)?.closest('[data-dz]') as HTMLElement | null; if (!el || !prod) return null;
    const [t, a, b] = (el.dataset.dz || '').split(':'); if (t === 'slot') return 'keep';
    const actId = Number(a), piece = kind === 'piece', act = prod.acts.find((x) => x.id === actId);
    if (t === 'step') {
      if (piece) return null;
      const after = b === 'null' ? null : Number(b), id = Number((el.dataset.dz || '').split(':')[3]);
      const sibs = (prod.lx || []).filter((x) => x.actId === actId && x.after === after), k = sibs.findIndex((x) => x.id === id);
      const r = el.getBoundingClientRect(), below = y > r.top + r.height / 2;
      return { kind: 'step', actId, after, beforeId: below ? sibs[k + 1]?.id ?? null : id };
    }
    if (t === 'gap') { if (!piece) return { kind: 'step', actId, after: null }; const ac = actId === POST_SHOW ? prod.acts.at(-1) : act; return ac ? { kind: 'piece', actId: ac.id, index: actId === POST_SHOW ? ac.tracks.length : 0 } : null; }
    if (!act) return null;
    // Inside an act: at its top (before the first piece) or after a piece — never out in the gap.
    if (t === 'act') return piece ? { kind: 'piece', actId, index: 0 } : { kind: 'step', actId, after: 0 };
    if (t === 'actend') return piece ? { kind: 'piece', actId, index: act.tracks.length } : { kind: 'step', actId, after: act.tracks.at(-1)?.id ?? 0 };
    if (t === 'piece') { const i = Number(b), r = el.getBoundingClientRect(), below = y > r.top + r.height / 2; return piece ? { kind: 'piece', actId, index: i + (below ? 1 : 0) } : { kind: 'step', actId, after: below ? act.tracks[i]?.id ?? 0 : i > 0 ? act.tracks[i - 1].id : 0 }; }
    return null;
  };
  const commitDrop = (d: Drag, at: DropAt | null) => {
    if (!at) return;
    if (at.kind === 'piece') { if (d.kind === 'piece') addSong(at.actId, at.index); return; }
    if (d.kind === 'piece') return;
    if (d.moveId != null) moveLx(d.moveId, at.actId, at.after, at.beforeId);
    else addLx(at.actId, at.after as number | undefined, d.kind, at.beforeId);
  };
  const pointerDrag = (e: React.PointerEvent, d: Drag, label: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('input, select, textarea, .lx-nudge button, .lx-del, .lx-run')) return;
    const sx = e.clientX, sy = e.clientY; let started = false;
    const move = (m: PointerEvent) => {
      if (!started) { if (Math.hypot(m.clientX - sx, m.clientY - sy) < 5) return; started = true; dragged.current = true; setNewDrag(d); atRef.current = null; setNewAt(null); document.body.classList.add('ro-dragging'); }
      m.preventDefault();
      setGhost({ x: m.clientX, y: m.clientY, label });
      const t = targetAt(m.clientX, m.clientY, d.kind);
      if (t !== 'keep') { atRef.current = t; setNewAt(t); }
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (started) { commitDrop(d, atRef.current); setNewDrag(null); setNewAt(null); setGhost(null); atRef.current = null; document.body.classList.remove('ro-dragging'); setTimeout(() => { dragged.current = false; }, 0); }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const moveStep = { start: (x: LxChange) => { setNewDrag({ kind: x.kind, moveId: x.id }); setNewAt(null); }, end: () => { setNewDrag(null); setNewAt(null); } };
  /** Drop handlers for a gap (pre-show / interval before `actId`, or the post-show). */
  const gapDrop = (actId: number) => ({
    active: false,
    onDragOver: (e: React.DragEvent) => {
      if (newDrag?.kind === 'piece') { const a = actId === POST_SHOW ? prod?.acts.at(-1) : prod?.acts.find((x) => x.id === actId); if (a) dz.aim(e, { kind: 'piece', actId: a.id, index: actId === POST_SHOW ? a.tracks.length : 0 }); return; }
      dz.aim(e, { kind: 'step', actId, after: null });
    },
    onDrop: dz.drop,
  });
  const sideStep = (x: LxChange) => <Fragment key={x.id}>{dz.slot({ kind: 'step', actId: x.actId, after: x.after, beforeId: x.id }, true)}{sideRow(x)}</Fragment>;
  const sideRow = (x: LxChange) => <LxRow key={x.id} lx={x} prod={prod!} edit={editLx} remove={removeLx} choose={(x) => { if (!dragged.current) setStepMedia({ id: x.id, kind: x.kind === 'video' ? 'video' : 'audio' }); }} compact onNudge={(d) => nudgeLx(x, d)} dragging={newDrag?.moveId === x.id} onPointerDown={(e) => pointerDrag(e, { kind: x.kind, moveId: x.id }, ADD_NAME[x.kind])} />;
  const setInterval_ = (actId: number, patch: Partial<Interval>) => editProd((p) => ({ ...p, intervals: { ...(p.intervals || {}), [actId]: { mins: 20, ...(p.intervals?.[actId] || {}), ...patch } } }));
  const moveAct = (i: number, d: -1 | 1) => editProd((p) => { const acts = [...p.acts], j = i + d; if (j < 0 || j >= acts.length) return p; [acts[i], acts[j]] = [acts[j], acts[i]]; return { ...p, acts }; });
  const nudgeLx = (x: LxChange, d: -1 | 1) => {
    // Past the next step in the same place first, then into the next place.
    const sibs = (prod?.lx || []).filter((y) => y.actId === x.actId && y.after === x.after), k = sibs.findIndex((y) => y.id === x.id);
    if (d < 0 && k > 0) { moveLx(x.id, x.actId, x.after, sibs[k - 1].id); return; }
    if (d > 0 && k < sibs.length - 1) { moveLx(x.id, x.actId, x.after, sibs[k + 2]?.id ?? null); return; }
    const slots = lxSlots(), i = slots.findIndex((sl) => sl.actId === x.actId && sl.after === x.after), to = slots[i + d];
    if (to) moveLx(x.id, to.actId, to.after, d > 0 ? (prod?.lx || []).find((y) => y.actId === to.actId && y.after === to.after)?.id ?? null : null);
  };
  /** Where the bottom buttons add things: after the piece that's open, else at the end of the last act. */
  const addHere = (kind: LxChange['kind'] | 'piece') => {
    const act = typeof sel === 'number' ? actOf(sel) : prod?.acts.at(-1);
    if (!act) { L.notify('Add an act first'); return; }
    if (kind === 'piece') { addSong(act.id); return; }
    addLx(act.id, typeof sel === 'number' ? sel : undefined, kind);
  };
  // Choosing (or uploading) the file for an audio playback or video step.
  const [stepMedia, setStepMedia] = useState<{ id: number; kind: 'audio' | 'video' } | null>(null);
  const stepIn = useRef<HTMLInputElement>(null);
  const uploadStep = async (file?: File) => {
    const target = stepMedia; if (!file || !target) return;
    setBusy(`Storing ${file.name}…`);
    try {
      const mediaId = await putMedia(file);
      const duration = await mediaDuration(file, file.type.startsWith('video') ? 'video' : 'audio');
      editLx(target.id, { media: { mediaId, name: file.name, duration, type: file.type } });
      void makeWaveform(mediaId);
      setStepMedia(null); L.notify(`${file.name} added to the running order`);
    } finally { setBusy(''); }
  };
  const editLx = (id: number, patch: Partial<LxChange>) => editProd((p) => ({ ...p, lx: (p.lx || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const removeLx = (id: number) => editProd((p) => ({ ...p, lx: (p.lx || []).filter((x) => x.id !== id) }));
  // Drag a piece up or down the running order — or into another act.
  const [drag, setDrag] = useState<{ id: number; over: number | null; act: number | null; after: boolean } | null>(null);
  const movePiece = (id: number, toAct: number, toIndex: number) => editProd((p) => {
    const from = p.acts.find((a) => a.tracks.some((t) => t.id === id)); if (!from) return p;
    const piece = from.tracks.find((t) => t.id === id)!;
    const acts = p.acts.map((a) => ({ ...a, tracks: a.tracks.filter((t) => t.id !== id) }));
    const fromIndex = from.tracks.indexOf(piece);
    const idx = from.id === toAct && fromIndex < toIndex ? toIndex - 1 : toIndex;
    return { ...p, acts: acts.map((a) => (a.id === toAct ? { ...a, tracks: [...a.tracks.slice(0, idx), piece, ...a.tracks.slice(idx)] } : a)), lx: (p.lx || []).map((x) => (x.after === id ? { ...x, actId: toAct } : x)) };
  });
  const dropPiece = () => {
    if (!drag || drag.act == null) { setDrag(null); return; }
    const act = prod?.acts.find((a) => a.id === drag.act);
    if (act) {
      const overIdx = drag.over != null ? act.tracks.findIndex((t) => t.id === drag.over) : -1;
      const to = overIdx < 0 ? act.tracks.length : overIdx + (drag.after ? 1 : 0);
      movePiece(drag.id, act.id, to);
    }
    setDrag(null);
  };
  const moveSong = (actId: number, i: number, d: number) => editAct(actId, (a) => { const list = [...a.tracks]; const j = i + d; if (j < 0 || j >= list.length) return a; [list[i], list[j]] = [list[j], list[i]]; return { ...a, tracks: list }; });
  /**
   * Delete a piece: it moves to Deleted pieces (with its cues, songs and videos — in the show folder they move to
   * Media / <show> / Deleted pieces). Restore it from there, or delete it again to remove it for good.
   */
  const deleteSong = (t: Track) => {
    const n = cuesOf(t.id).length;
    if (!window.confirm(`Delete ${t.name}${n ? ` and its ${n} cue${n > 1 ? 's' : ''}` : ''}?\n\nIt moves to Deleted pieces at the bottom of the running order — you can restore it from there. Deleting it again from Deleted pieces removes it for good.`)) return;
    setShow((s) => ({ ...mapProduction(s, prod!.id, (p) => {
      const act = p.acts.find((a) => a.tracks.some((x) => x.id === t.id)); const i = act ? act.tracks.findIndex((x) => x.id === t.id) : -1;
      const before = act && i > 0 ? act.tracks[i - 1].id : null;
      const kept = { track: t, actId: act?.id ?? 0, actName: act?.name || '', index: Math.max(0, i), cues: (s.cues || []).filter((c) => c.trackId === t.id), deletedAt: new Date().toISOString() };
      // House lights changes after this piece move up to the piece before it (or the start of the act).
      return { ...p, acts: p.acts.map((a) => ({ ...a, tracks: a.tracks.filter((x) => x.id !== t.id) })), lx: (p.lx || []).map((x) => (x.after === t.id ? { ...x, after: before } : x)), deletedPieces: [kept, ...(p.deletedPieces || [])] };
    }), cues: (s.cues || []).filter((c) => c.trackId !== t.id) }));
    pick('all');
    L.notify(`${t.name} moved to Deleted pieces`);
  };
  /** Put a deleted piece back where it was (or at the end of the last act if its act has gone). */
  const restorePiece = (d: import('./types').DeletedPiece) => setShow((s) => ({ ...mapProduction(s, prod!.id, (p) => {
    const act = p.acts.find((a) => a.id === d.actId) || p.acts.at(-1);
    if (!act) return p;
    return { ...p, acts: p.acts.map((a) => (a.id === act.id ? { ...a, tracks: [...a.tracks.slice(0, d.index), d.track, ...a.tracks.slice(d.index)] } : a)), deletedPieces: (p.deletedPieces || []).filter((x) => x.track.id !== d.track.id) };
  }), cues: [...(s.cues || []), ...d.cues] }));
  /** Delete a piece for good (its files go to Deleted media in the show folder). */
  const deleteForever = (d: import('./types').DeletedPiece) => {
    if (!window.confirm(`Delete ${d.track.name} for good? Its ${d.cues.length} cue${d.cues.length === 1 ? '' : 's'} go and can’t be brought back (its files move to Deleted media in the show folder).`)) return;
    const used = new Set(allTracks(show).flatMap((t) => [t.audio?.mediaId, t.video?.mediaId, t.rehearsal?.mediaId]).filter(Boolean));
    for (const r of [d.track.audio, d.track.video, d.track.rehearsal]) if (r && !used.has(r.mediaId)) deleteMedia(r.mediaId);
    editProd((p) => ({ ...p, deletedPieces: (p.deletedPieces || []).filter((x) => x.track.id !== d.track.id) }));
  };
  const deleteAct = (act: Act) => {
    const ids = act.tracks.map((t) => t.id), n = (show.cues || []).filter((c) => c.trackId != null && ids.includes(c.trackId)).length;
    if ((act.tracks.length || n) && !window.confirm(`Delete ${act.name}, its ${act.tracks.length} piece${act.tracks.length === 1 ? '' : 's'} and ${n} cue${n === 1 ? '' : 's'}?`)) return;
    act.tracks.forEach((t) => { if (t.audio) deleteMedia(t.audio.mediaId); if (t.video) deleteMedia(t.video.mediaId); });
    setShow((s) => ({ ...mapProduction(s, prod!.id, (p) => ({ ...p, acts: p.acts.filter((a) => a.id !== act.id), lx: (p.lx || []).map((x) => { if (x.actId !== act.id) return x; const i = p.acts.findIndex((a) => a.id === act.id), nextAct = p.acts[i + 1]; return { ...x, actId: nextAct ? nextAct.id : POST_SHOW, after: null }; }) })), cues: (s.cues || []).filter((c) => c.trackId == null || !ids.includes(c.trackId)) }));
    pick('all');
  };
  const deleteShow = () => {
    if (!prod || prods.length < 2) return;
    const ids = new Set(prod.acts.flatMap((a) => a.tracks.map((t) => t.id)));
    const n = L.cues.list.filter((c) => c.trackId != null && ids.has(c.trackId)).length;
    if (!window.confirm(`Delete the show “${prod.name}”, its ${ids.size} piece${ids.size === 1 ? '' : 's'} and ${n} cue${n === 1 ? '' : 's'}?`)) return;
    const rest = prods.filter((p) => p.id !== prod.id);
    setShow((s) => ({ ...s, productions: rest, activeProduction: rest[0].id, cues: (s.cues || []).filter((c) => c.trackId == null || !ids.has(c.trackId)) }));
    pick('all');
  };
  const newShow = () => {
    // eslint-disable-next-line react-hooks/purity -- only runs from a click or the menu, never while drawing
    const id = Date.now();
    setShow((s) => ({ ...s, productions: [...(s.productions || []), { id, name: `Show ${(s.productions?.length || 0) + 1}`, acts: [{ id: id + 1, name: 'Act 1', tracks: [] }] }], activeProduction: id }));
    pick('all');
  };

  // Copy, paste and duplicate (right-click a show, an act or a piece; the copy buttons do Duplicate).
  const [clipNow, setClipNow] = useState<Clip | null>(() => getClip());
  const keep = (c: Clip | null, what: string) => { if (!c) return; setClip(c); setClipNow(c); L.notify(`Copied ${what} — right-click where it should go and Paste`); };
  const dupShow = (id: number) => {
    const name = prods.find((p) => p.id === id)?.name;
    setShow((s) => duplicateShow(s, id)?.show ?? s); pick('all');
    L.notify(`Duplicated ${name} — the copy is open`);
  };
  const dupAct = (prodId: number, act: Act) => { const c = copyAct(L.show, prodId, act.id); if (c?.kind === 'act') { setShow((s) => pasteAct(s, prodId, c, act.id)); L.notify(`Duplicated ${act.name}`); } };
  const dupPiece = (prodId: number, actId: number, t: Track) => {
    const c = copyPiece(L.show, t), r = pastePiece(L.show, prodId, actId, c as Extract<Clip, { kind: 'piece' }>, t.id);
    setShow(() => r.show); pick(r.id); L.notify(`Duplicated ${t.name} with its ${c.cues.length} cue${c.cues.length === 1 ? '' : 's'}`);
  };
  /** Paste what's on the clipboard, as near to where you right-clicked as makes sense. */
  const paste = (where: { prodId: number; actId?: number; trackId?: number }) => {
    const c = getClip(); if (!c) return;
    const p = prods.find((x) => x.id === where.prodId); if (!p) return;
    if (c.kind === 'show') { setShow((s) => pasteShow(s, c).show); pick('all'); L.notify(`Pasted the show ${c.name} as a new show`); return; }
    if (c.kind === 'act') { setShow((s) => pasteAct(s, p.id, c, where.actId)); L.notify(`Pasted ${c.name}`); return; }
    if (c.kind === 'piece') {
      const actId = where.actId ?? p.acts.at(-1)?.id; if (actId == null) return;
      const r = pastePiece(L.show, p.id, actId, c, where.trackId); setShow(() => r.show); pick(r.id); L.notify(`Pasted ${c.name}`); return;
    }
    if (c.kind === 'cues' && where.trackId != null) { const r = pasteCues(L.show, where.trackId, c); setShow(() => r.show); L.notify(`Pasted ${c.name} at the end of ${findTrack(L.show, where.trackId)?.name}`); }
  };
  /** Right-click a gap (pre-show, interval, post-show): add a step there, or paste one. */
  const gapMenu = (e: React.MouseEvent, actId: number, name: string) => {
    if ((e.target as HTMLElement).closest('.lx-row, .lx-break, input, select')) return;
    const add = (k: LxChange['kind']) => addLx(actId, null as unknown as number, k);
    L.openMenu(e, name, [
      { label: 'Add house lights here', run: () => add('house') }, { label: 'Add audio playback here', run: () => add('audio') }, { label: 'Add video here', run: () => add('video') },
      { label: 'Add a wait here', run: () => add('wait') }, { label: 'Add a timer here', run: () => add('timer') }, { label: 'Add a break here', run: () => add('break') }, { label: 'Add a mixer change here', run: () => add('mixer') },
      'sep',
      { label: stepClip ? `Paste ${stepLabel(L.show, stepClip)} here` : 'Paste a step', disabled: !stepClip, run: () => { const c = stepClip; if (c) editProd((p) => ({ ...p, lx: [...(p.lx || []), { ...JSON.parse(JSON.stringify(c)) as LxChange, id: Math.max(0, ...(p.lx || []).map((x) => x.id)) + 1, actId, after: null }] })); } },
    ]);
  };
  const pasteLabel = (to: 'show' | 'act' | 'piece') => {
    const c = getClip(); if (!c) return { label: 'Paste', disabled: true };
    const ok = c.kind === 'show' || c.kind === 'act' || (c.kind === 'piece') || (c.kind === 'cues' && to === 'piece');
    const what = c.kind === 'show' ? `show “${c.name}” as a new show` : c.kind === 'act' ? `act “${c.name}”${to === 'show' ? ' at the end' : ' after this'}` : c.kind === 'piece' ? `“${c.name}”${to === 'piece' ? ' after this' : to === 'act' ? ' into this act' : ' into the last act'}` : `${c.name} into this piece`;
    return { label: `Paste ${what}`, disabled: !ok };
  };
  const openMenu = (e: React.MouseEvent, title: string, items: MenuItem[]) => L.openMenu(e, title, items);
  const showMenu = (e: React.MouseEvent, p: Production) => openMenu(e, p.name, [
    { label: 'Duplicate show', icon: <CopyPlus size={14} />, hint: 'A copy of the whole show — acts, pieces, cues, timelines and running-order steps', run: () => dupShow(p.id) },
    { label: 'Copy show', icon: <Copy size={14} />, run: () => keep(copyShow(L.show, p.id), `the show ${p.name}`) },
    { ...pasteLabel('show'), icon: <ClipboardPaste size={14} />, run: () => paste({ prodId: p.id }) },
  ]);
  const actMenu = (e: React.MouseEvent, p: Production, act: Act) => openMenu(e, act.name, [
    { label: 'Duplicate act', icon: <CopyPlus size={14} />, hint: 'A copy of this act, its pieces and cues, straight after it', run: () => dupAct(p.id, act) },
    { label: 'Copy act', icon: <Copy size={14} />, run: () => keep(copyAct(L.show, p.id, act.id), act.name) },
    { ...pasteLabel('act'), icon: <ClipboardPaste size={14} />, run: () => paste({ prodId: p.id, actId: act.id }) },
    'sep',
    { label: `Delete ${act.name}`, danger: true, run: () => deleteAct(act) },
  ]);
  const pieceMenu = (e: React.MouseEvent, p: Production, act: Act, t: Track) => {
    const n = cuesOf(t.id).length;
    openMenu(e, t.name, [
      { label: 'Duplicate piece', icon: <CopyPlus size={14} />, hint: 'A copy of this piece with its cues and timeline, straight after it', run: () => dupPiece(p.id, act.id, t) },
      { label: 'Copy piece', icon: <Copy size={14} />, run: () => keep(copyPiece(L.show, t), t.name) },
      { label: `Copy its ${n} cue${n === 1 ? '' : 's'}`, icon: <Copy size={14} />, disabled: !n, run: () => keep(copyCues(cuesOf(t.id)), `${n} cue${n === 1 ? '' : 's'} from ${t.name}`) },
      { ...pasteLabel('piece'), icon: <ClipboardPaste size={14} />, run: () => paste({ prodId: p.id, actId: act.id, trackId: t.id }) },
      'sep',
      { label: `Delete ${t.name}`, danger: true, run: () => deleteSong(t) },
    ]);
  };

  /** Import a track: a new song in the chosen act, or the media for an existing song. */
  const importTo = (actId: number, songId?: number) => { target.current = { actId, songId }; fileIn.current?.click(); };
  async function importFile(file?: File) {
    const to = target.current; if (!file || !to) return;
    setBusy(`Reading ${file.name}…`);
    try {
      const isVideo = file.type.startsWith('video');
      const mediaId = await putMedia(file);
      const duration = await mediaDuration(file, isVideo ? 'video' : 'audio');
      const ref = { mediaId, name: file.name, duration, type: file.type };
      let id = to.songId;
      if (id != null) editTrack(id, { audio: isVideo ? null : ref, video: isVideo ? ref : findTrack(show, id)?.video || null, duration });
      else {
        const t: Track = { ...newSong(file.name.replace(/\.[^.]+$/, '')), audio: isVideo ? null : ref, video: isVideo ? ref : null, duration };
        id = t.id;
        editAct(to.actId, (a) => ({ ...a, tracks: [...a.tracks, t] }));
      }
      pick(id);
      setBusy('Analysing the audio…');
      try {
        const ctx = new AudioContext();
        const buf = await ctx.decodeAudioData(await file.arrayBuffer());
        ctx.close();
        const tempo = await detectTempo(buf);
        void makeWaveform(mediaId, buf);
        editTrack(id, { peaks: peaksOf(buf), bpm: tempo ? Math.round(tempo.bpm * 10) / 10 : null, beatOffset: tempo ? Math.round(tempo.offset * 1000) / 1000 : 0 });
        L.notify(tempo ? `${file.name}: about ${Math.round(tempo.bpm)} BPM — check it against the beat grid` : `${file.name} added`);
      } catch { L.notify(`${file.name} added — couldn't read its waveform`); }
    } catch { L.notify('Could not store that file'); }
    setBusy('');
  }
  const videoSlot = useRef<'video' | 'rehearsal'>('video');
  async function attachVideo(file?: File) {
    if (!file || !song) return;
    const slot = videoSlot.current;
    setBusy(`Storing ${file.name}…`);
    const mediaId = await putMedia(file);
    const duration = await mediaDuration(file, 'video');
    const ref = { mediaId, name: file.name, duration, type: file.type };
    editTrack(song.id, slot === 'video' ? { video: ref, videoOffset: 0, duration: song.duration || duration } : { rehearsal: ref, duration: song.duration || duration });
    // A back-wall video's sound makes the timeline's waveform when the piece has no song.
    if (slot === 'video' && !song.audio) void makeWaveform(mediaId);
    setBusy('');
    L.notify(slot === 'video' ? 'Back-wall video added — it plays on the video wall in time with the song' : 'Rehearsal video added — press “Track it” to follow the people in it');
  }
  const addMedia = (slot: MediaSlot) => {
    if (!song) return;
    if (slot === 'audio') { importTo(actOf(song.id)!.id, song.id); return; }
    videoSlot.current = slot; videoIn.current?.click();
  };
  const removeMedia = (slot: MediaSlot) => {
    if (!song) return;
    const ref = song[slot]; if (!ref) return;
    // The file stays in this browser (another piece may use it); in the show folder it moves to Deleted media.
    editTrack(song.id, { [slot]: null });
  };
  const trackRehearsal = async () => {
    if (!song?.rehearsal) return;
    if (player.track?.id !== song.id) await player.load(song);
    // Go to Tracking straight away — the tracker can take a few seconds to load.
    L.go('tracking');
    L.notify('Loading the tracker for the rehearsal video…');
    if (await startRehearsalTracking(L.show)) L.notify('Tracking the rehearsal video — play the piece and the tracking follows it');
  };

  /** In the running order, clicking a piece on the left scrolls the right-hand side to it (Open opens its timeline). */
  const [focusPiece, setFocusPiece] = useState<number | null>(null);
  const showInOrder = (id: number) => {
    setFocusPiece(id);
    document.getElementById(`ro-piece-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => setFocusPiece((f) => (f === id ? null : f)), 1800);
  };
  const actOf = (id: number) => prod?.acts.find((a) => a.tracks.some((t) => t.id === id)) || null;
  const recordInto = sel === 'loose' ? null : typeof sel === 'number' ? sel : undefined;
  // Edit mode / Show mode (top right). Show mode locks to this show's running order: no show picker, no sidebar,
  // just the running order with GO.
  const [mode, setModeState] = useState<'edit' | 'show'>(() => { try { return localStorage.getItem('kinelight-shows-mode') === 'show' ? 'show' : 'edit'; } catch { return 'edit'; } });
  // Show mode keys: Space GO, P pause, Esc panic (lights fade out), ← back one line (live), ↑ ↓ move what's standing by.
  useEffect(() => {
    if (mode !== 'show') return;
    const key = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement | null; if (tg && typeof tg.closest === 'function' && tg.closest('input, textarea, select, [contenteditable]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key, stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (k === ' ' || e.code === 'Space') { stop(); L.cues.go(); }
      else if (k === 'p' || k === 'P') { stop(); L.steps.pause(); }
      else if (k === 'Escape') { stop(); L.steps.escape(); }
      else if (k === 'ArrowLeft') { stop(); L.steps.back(); }
      else if (k === 'ArrowUp') { stop(); L.steps.standby(-1); }
      else if (k === 'ArrowDown') { stop(); L.steps.standby(1); }
    };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [mode, L.cues, L.steps]);
  // Edit mode with a piece open: Space / G run this piece's cues and stop at its last one (see pieceGo).
  useEffect(() => {
    if (mode !== 'edit' || typeof sel !== 'number') return;
    const key = (e: KeyboardEvent) => {
      if (!(e.code === 'Space' || e.key === 'g' || e.key === 'G') || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
      const tg = e.target as HTMLElement | null; if (tg && typeof tg.closest === 'function' && tg.closest('input, textarea, select, [contenteditable]')) return;
      if (document.querySelector('.dialog-backdrop')) return;
      if (pieceGoRef.current()) { e.preventDefault(); e.stopPropagation(); (document.activeElement as HTMLElement | null)?.blur?.(); }
    };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [mode, sel]);
  // (Kept for the whole app — showLock.ts: in Show mode the timelines are locked, here and on Control.)
  const setMode = (m: 'edit' | 'show') => { setModeState(m); showModeStore.set(m); if (m === 'show') { pick('all'); (document.activeElement as HTMLElement | null)?.blur?.(); } };
  const [renumbering, setRenumbering] = useState(false);
  const uploadShow = async () => {
    try {
      const f = await pickShowFile(); if (!f) return;
      if (!window.confirm(`Open ${f.name}? It replaces the show on screen (a backup of this one is kept in the showcontrol folder).`)) return;
      L.setShow(() => f.show); if (f.programmer) L.setProg(() => f.programmer!);
      L.notify(`Opened ${f.name} — ${f.show.fixtures.length} fixtures, ${(f.show.productions || []).length} show${(f.show.productions || []).length === 1 ? '' : 's'}`);
    } catch (e) { L.notify(e instanceof Error ? e.message : 'Could not open that file'); }
  };
  usePageMenu(() => [
    { label: mode === 'show' ? 'Edit mode' : 'Show mode', hint: '\\', run: () => setMode(mode === 'show' ? 'edit' : 'show') },
    { label: 'New show', run: newShow },
    ...(prod ? [{ label: 'Duplicate this show', run: () => dupShow(prod.id) }, { label: 'Add an act', run: addAct }] : []),
    { label: 'Print the cue sheet', run: () => { if (!printCueSheet(L.show, L.cues.list)) L.notify('Allow pop-ups for Kinelight to print the cue sheet'); } },
    { label: 'Renumber cues…', run: () => setRenumbering(true) },
  ]);
  // \ swaps between Edit mode and Show mode.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== '\\' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tg = e.target as HTMLElement | null; if (tg && typeof tg.closest === 'function' && tg.closest('input, textarea, select, [contenteditable]')) return;
      e.preventDefault(); e.stopPropagation(); setMode(mode === 'show' ? 'edit' : 'show');
    };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const songCount = prod?.acts.reduce((n, a) => n + a.tracks.length, 0) || 0;

  return (
    <div className={'page shows-page' + (mode === 'show' ? ' show-mode' : '')}>
      <PageHead eyebrow="PLAYBACK" title={mode === 'show' ? prod?.name || 'Show' : 'Shows'} text={mode === 'show' ? 'Show mode — the running order, locked to this show. Switch to Edit mode to change anything.' : "Pick a show along the top. Its acts and pieces run down the left in order; each piece's cues are on the right."}>
        <span className="mode-switch" role="group" aria-label="Mode" title="Swap between Edit mode and Show mode with \"><button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>Edit mode</button><button className={mode === 'show' ? 'on' : ''} onClick={() => setMode('show')}>Show mode</button><kbd className="mode-kbd">\</kbd></span>
        <span className="mode-switch cue-mode-switch" role="group" aria-label="Cue mode" title="Normal: each cue is the whole stage. Tracking: a cue only holds what you changed, and everything else carries on from the cues before."><button className={L.show.cueMode !== 'tracking' ? 'on' : ''} onClick={() => L.setShow((s) => ({ ...s, cueMode: 'normal' }))}>Normal mode</button><button className={L.show.cueMode === 'tracking' ? 'on' : ''} onClick={() => L.setShow((s) => ({ ...s, cueMode: 'tracking' }))}>Tracking mode</button></span>
        <label className="mib-switch" title="Moving lights that are dark get ready for the next cue they're in — colour, position and beam — so they don't swing as they fade up"><input type="checkbox" checked={L.show.moveInBlack !== false} onChange={(e) => L.setShow((s) => ({ ...s, moveInBlack: e.target.checked }))} />Move in black{L.show.moveInBlack !== false && <><input type="number" min={0} step={0.5} value={L.show.mibFade ?? 1.5} onChange={(e) => L.setShow((s) => ({ ...s, mibFade: Math.max(0, Number(e.target.value)) }))} aria-label="Move in black time" />s</>}</label>
        <PreShowButton />
        <Button variant="ghost" title="Go to a cue by number (J)" onClick={L.jumpToCue}><Hash size={15} />Go to cue</Button>
        <Button variant="ghost" title="Cue sheet, renumber, download, upload, delete all cues" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); L.openMenu({ clientX: r.left, clientY: r.bottom + 4, preventDefault: () => {} }, 'Show', [
          { label: 'Print the cue sheet', run: () => { if (!printCueSheet(L.show, L.cues.list)) L.notify('Allow pop-ups for Kinelight to print the cue sheet'); } },
          { label: 'Renumber cues…', run: () => setRenumbering(true) },
          'sep',
          { label: 'Download the show file', run: () => L.notify(`Saved ${downloadShow(L.show, L.prog)}`) },
          { label: 'Open a show file…', run: () => void uploadShow() },
          ...(L.cues.list.length > 0 ? ['sep' as const, { label: `Delete all ${L.cues.list.length} cues…`, danger: true, run: () => { if (window.confirm(`Delete all ${L.cues.list.length} cues in this show? The lights let go of the last cue. You can Undo.`)) L.cues.clearAll(); } }] : []),
        ]); }}><MoreHorizontal size={15} />More</Button>
        <Button variant="outline" onClick={L.cues.back} title="Back (⇧Space)"><SkipBack size={15} />Back</Button>
        <Button variant="outline" title="Record a cue (Q)" onClick={() => L.cues.record(undefined, recordInto)}><ListOrdered size={15} />Record cue{song ? ` in ${song.name}` : ''}</Button>
        <Button onClick={() => { if (!pieceGo()) L.cues.go(); }} className="go-btn-small" title={song ? `GO (Space) — runs ${song.name}'s cues and stops at its last one` : 'GO (Space)'}><SkipForward size={15} />GO</Button>
      </PageHead>
      <div className="show-strip" role="tablist" aria-label="Recorded shows">
        {prods.map((p) => {
          const pieces = p.acts.reduce((n, a) => n + a.tracks.length, 0);
          const ids = new Set(p.acts.flatMap((a) => a.tracks.map((t) => t.id)));
          const cues = L.cues.list.filter((c) => c.trackId != null && ids.has(c.trackId)).length;
          const secs = p.acts.reduce((n, a) => n + a.tracks.reduce((m, t) => m + (t.duration || 0), 0), 0);
          const on = p.id === prod?.id;
          return <button key={p.id} role="tab" aria-selected={on} className={'show-card' + (on ? ' active' : '')} onClick={() => { setShow((s) => ({ ...s, activeProduction: p.id })); pick('all'); }} onContextMenu={(e) => showMenu(e, p)} title="Right-click to duplicate, copy or paste">
            <strong>{p.name}</strong>
            <span>{p.acts.length} act{p.acts.length === 1 ? '' : 's'} · {pieces} piece{pieces === 1 ? '' : 's'} · {cues} cue{cues === 1 ? '' : 's'}</span>
            <small>{secs ? `${Math.floor(secs / 3600) ? `${Math.floor(secs / 3600)} h ` : ''}${Math.round((secs % 3600) / 60)} min of music` : 'No tracks yet'}</small>
          </button>;
        })}
        <button className="show-card add" onClick={newShow}><Plus size={16} /><strong>New show</strong><span>Starts with Act 1</span></button>
        {prod && <button className="show-card add" onClick={() => dupShow(prod.id)} title={`A copy of ${prod.name} — handy as a template`}><CopyPlus size={16} /><strong>Duplicate show</strong><span>Copies {prod.name}</span></button>}
        {clipNow?.kind === 'show' && <button className="show-card add" onClick={() => prod && paste({ prodId: prod.id })} title="Paste the copied show as a new show"><ClipboardPaste size={16} /><strong>Paste show</strong><span>{clipNow.name}</span></button>}
      </div>
      {renumbering && <RenumberPop trackId={sel === 'loose' ? null : typeof sel === 'number' ? sel : undefined} onClose={() => setRenumbering(false)} />}
      <input ref={fileIn} hidden type="file" accept="audio/*,video/*" onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={videoIn} hidden type="file" accept="video/*" onChange={(e) => { attachVideo(e.target.files?.[0]); e.target.value = ''; }} />
      {prod && <div className="shows-layout">
        <aside className={'shows-side acts-side' + (sideTab === 'cues' ? ' side-cues' : '')}>
          {<div className="side-tabs" role="tablist" aria-label="Left column">
            <button role="tab" aria-selected={sideTab === 'order'} className={sideTab === 'order' ? 'on' : ''} onClick={() => setSideTab('order')}>Order</button>
            <button role="tab" aria-selected={sideTab === 'cues'} className={sideTab === 'cues' ? 'on' : ''} onClick={() => setSideTab('cues')} title={song ? `Every cue in ${song.name}` : 'Every cue in the show, piece by piece'}>Cues <em>{song ? cuesOf(song.id).length : L.cues.list.length}</em></button>
          </div>}
          {song && sideTab === 'cues' && <PieceCueList piece={song} cues={cuesOf(song.id)} back={() => pick('all')} />}
          {!song && sideTab === 'cues' && <div className="side-cues-list">
            <div className="side-cues-head"><b>Every cue</b><small>{L.cues.list.length} cues</small></div>
            {allTracks(show).filter((t) => cuesOf(t.id).length > 0).map((t) => <Fragment key={t.id}>
              <button className="side-cue-piece" onClick={() => pick(t.id)} title={`Open ${t.name}`}><b>{t.name}</b><small>{cuesOf(t.id).length}</small></button>
              {cuesOf(t.id).map((c) => <button key={c.id} className={'side-cue' + (c.id === L.cues.current ? ' live' : '')} onClick={() => { pick(t.id); setTimeout(() => { const row = document.getElementById(`cue-row-${c.id}`); if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('found'); } }, 250); }} onDoubleClick={() => L.cues.goTo(c.id)} title={`${c.name || 'Cue'} — click opens its piece, double-click goes to it`}>
                <b>Q{c.number}</b><span>{c.name || <i>No name</i>}</span><small>{c.fade}s</small>{c.id === L.cues.current ? <em>LIVE</em> : null}</button>)}
            </Fragment>)}
            {!L.cues.list.length && <p className="muted-note">No cues yet. Open a piece, set the lights and press Record cue.</p>}
          </div>}
          <div className="side-block show-name-row">
            <input className="side-title" value={prod.name} onChange={(e) => editProd((p) => ({ ...p, name: e.target.value }))} aria-label="Show name" />
            <button className="mini-btn" onClick={() => dupShow(prod.id)} title={`Duplicate ${prod.name} (right-click for copy and paste)`} onContextMenu={(e) => showMenu(e, prod)}><CopyPlus size={12} /></button>
            {prods.length > 1 && <button className="mini-btn danger" onClick={deleteShow} title={`Delete ${prod.name}`}><Trash2 size={12} /></button>}
          </div>
          <button className={'side-item' + (sel === 'all' ? ' active' : '')} onClick={() => pick('all')}><span><Clapperboard size={13} />Running order</span><small>{L.cues.list.length} cues · {songCount} pieces</small></button>
          <div className="ro-add" aria-label="Add to the running order">
            <button onClick={() => { if (!dragged.current) addHere('piece'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'piece' }, ADD_NAME['piece'])} title="Click to add, or drag it onto the running order"><Plus size={14} /><span>Piece</span></button>
            <button onClick={() => { if (!dragged.current) addHere('house'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'house' }, ADD_NAME['house'])} title="Click to add, or drag it onto the running order"><LampCeiling size={14} /><span>House lights</span></button>
            <button onClick={() => { if (!dragged.current) addHere('audio'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'audio' }, ADD_NAME['audio'])} title="Click to add, or drag it onto the running order"><Music size={14} /><span>Audio playback</span></button>
            <button onClick={() => { if (!dragged.current) addHere('video'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'video' }, ADD_NAME['video'])} title="Click to add, or drag it onto the running order"><Video size={14} /><span>Video</span></button>
            <button onClick={() => { if (!dragged.current) addHere('break'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'break' }, ADD_NAME['break'])} title="A break: just a little gap in the running order. Click to add, or drag it into place"><SeparatorHorizontal size={14} /><span>Break</span></button>
            <button onClick={() => { if (!dragged.current) addHere('wait'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'wait' }, ADD_NAME['wait'])} title="A wait: the next step or cue goes by itself after this many seconds. Click to add, or drag it onto the running order"><Hourglass size={14} /><span>Wait</span></button>
            <button onClick={() => { if (!dragged.current) addHere('timer'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'timer' }, ADD_NAME['timer'])} title="A timer: runs as soon as it's active (for a set time, or until a time of day), fills the timeline, and pops up 'Timer finished' at the end. Click to add, or drag it onto the running order"><AlarmClock size={14} /><span>Timer</span></button>
            <button onClick={() => { if (!dragged.current) addHere('spotify'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'spotify' }, ADD_NAME['spotify'])} title="Spotify on this Mac: play a playlist, fade, pause, set the volume… Click to add, or drag it onto the running order"><Disc3 size={14} /><span>Spotify</span></button>
            <button onClick={() => { if (!dragged.current) addHere('fade'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'fade' }, ADD_NAME['fade'])} title="A fade: fade another Q's sound (a track, an audio / video file or Spotify), a video's picture, or the house lights to a level over a time — e.g. Q58's sound to 0 over 5 s, or a video's picture up from 0 to 100. Click to add, or drag it onto the running order"><TrendingDown size={14} /><span>Fade</span></button>
            <button onClick={() => { if (!dragged.current) addHere('mixer'); }} onPointerDown={(e) => pointerDrag(e, { kind: 'mixer' }, ADD_NAME['mixer'])} title="Mixer: fade the Sound mixer's faders (the foyer, Spotify, the show…) to set levels over a time. It starts with the mixer as it is now — Edit to change the levels. Click to add, or drag it onto the running order"><SlidersVertical size={14} /><span>Mixer</span></button>
            <button onClick={addAct}><FolderPlus size={14} /><span>Act</span></button>
          </div>
          <p className="muted-note ro-add-note">{typeof sel === 'number' ? `Adds after ${song?.name || 'the open piece'}.` : 'Adds at the end of the last act — open a piece to add after it.'} Or drag these buttons onto the running order on the right. Drag house lights, audio and video onto a piece (after it), into Pre-show, an Interval or Post-show, or use ▲▼.</p>
          <Checklist prod={prod} edit={editProd} compact />
          <div className={'ro-lock-zone' + (checklistDone(prod) ? '' : ' locked')}>
          {loose.length > 0 && <button className={'side-item' + (sel === 'loose' ? ' active' : '')} onClick={() => pick('loose')}><span>Not in a piece</span><small>{loose.length} cues — run first</small></button>}
          {prod.acts.map((act, ai) => (
            <Fragment key={act.id}>
            <Gap onMenu={(e) => gapMenu(e, act.id, ai === 0 ? 'Pre-show' : 'Interval')} dzId={act.id} kind={ai === 0 ? 'pre' : 'interval'} steps={lxAt(act.id, null)} render={sideStep} drop={gapDrop(act.id)} dragging={!!newDrag && newDrag.kind !== 'piece'} compact slot={dz.slot({ kind: 'step', actId: act.id, after: null })}
              timer={ai > 0 ? <IntervalTimer iv={prod.intervals?.[act.id]} set={(p) => setInterval_(act.id, p)} compact /> : null} />
            <div data-dz={`actend:${act.id}`} className={'act-block' + (drag && drag.act === act.id && drag.over == null ? ' drop-into' : '')} key={act.id} style={{ '--act': actColors[ai % actColors.length] } as React.CSSProperties}
              onDragOver={(e) => { if (newDrag) { dz.aim(e, newDrag.kind === 'piece' ? { kind: 'piece', actId: act.id, index: act.tracks.length } : { kind: 'step', actId: act.id, after: act.tracks.at(-1)?.id ?? null }); return; } if (!drag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (drag.act !== act.id || (e.target as HTMLElement).closest('.side-item.song') == null) setDrag({ ...drag, act: act.id, over: (e.target as HTMLElement).closest('.side-item.song') ? drag.over : null }); }}
              onDrop={(e) => { if (newDrag) { dz.drop(e); return; } e.preventDefault(); dropPiece(); }}>
              <div className="act-head" onContextMenu={(e) => actMenu(e, prod, act)} data-dz={`act:${act.id}`} onDragOver={(e) => { if (newDrag) dz.aim(e, newDrag.kind === 'piece' ? { kind: 'piece', actId: act.id, index: 0 } : { kind: 'step', actId: act.id, after: null }); }}>
                <span className="act-num">ACT {ai + 1}</span>
                <input value={act.name} onChange={(e) => editAct(act.id, (a) => ({ ...a, name: e.target.value }))} aria-label="Act name" />
                <button className="mini-btn" onClick={() => addSong(act.id)} title={`Add a piece to ${act.name}`}><Plus size={13} /></button>
                <button className="mini-btn" onClick={() => importTo(act.id)} disabled={!!busy} title={`Import a track into ${act.name}`}><Upload size={13} /></button>
                {prod.acts.length > 1 && <span className="act-move"><button className="mini-btn" onClick={() => moveAct(ai, -1)} disabled={ai === 0} title={`Move ${act.name} earlier`} aria-label="Move act up"><ArrowUp size={11} /></button><button className="mini-btn" onClick={() => moveAct(ai, 1)} disabled={ai === prod.acts.length - 1} title={`Move ${act.name} later`} aria-label="Move act down"><ArrowDown size={11} /></button></span>}
                <button className="mini-btn" onClick={() => dupAct(prod.id, act)} title={`Duplicate ${act.name} (right-click for copy and paste)`}><CopyPlus size={12} /></button>
                <button className="mini-btn danger" onClick={() => deleteAct(act)} title={`Delete ${act.name}`}><Trash2 size={12} /></button>
              </div>
              {lxAt(act.id, 0).map(sideStep)}
              {dz.slot({ kind: 'step', actId: act.id, after: 0 }, true)}
              {act.tracks.map((t, i) => {
                const n = cuesOf(t.id).length, live = L.cues.list.find((c) => c.id === L.cues.current)?.trackId === t.id;
                return (
                  <Fragment key={t.id}>
                  {dz.slot({ kind: 'piece', actId: act.id, index: i }, true)}
                  <div data-dz={`piece:${act.id}:${i}`} className={'side-item song' + (sel === t.id ? ' active' : '') + (live ? ' live' : '') + (drag?.id === t.id ? ' dragging' : '') + (drag && drag.over === t.id && drag.id !== t.id ? (drag.after ? ' drop-after' : ' drop-before') : '')} role="button" tabIndex={0} onContextMenu={(e) => pieceMenu(e, prod, act, t)} onClick={() => (sel === 'all' ? showInOrder(t.id) : pick(t.id))} onKeyDown={(e) => { if (e.key === 'Enter') (sel === 'all' ? showInOrder(t.id) : pick(t.id)); }}
                    draggable title="Drag up or down to change the running order (or into another act) · right-click to duplicate, copy or paste"
                    onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.name); setDrag({ id: t.id, over: null, act: act.id, after: false }); }}
                    onDragOver={(e) => { if (newDrag) { dz.overPiece(e, act, i); return; } if (!drag) return; e.preventDefault(); e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); const after = e.clientY > r.top + r.height / 2; if (drag.over !== t.id || drag.after !== after || drag.act !== act.id) setDrag({ ...drag, over: t.id, after, act: act.id }); }}
                    onDrop={(e) => { if (newDrag) { dz.drop(e); return; } e.preventDefault(); e.stopPropagation(); dropPiece(); }}
                    onDragEnd={() => setDrag(null)}>
                    <GripVertical size={12} className="song-grip" aria-hidden="true" />
                    <span><b>{ai + 1}.{i + 1}</b>{t.name}<i className="media-tags">{t.audio && <em className="mt-trk" title="Music track">TRK</em>}{t.video && <em className="mt-vid" title="Back-wall video">VID</em>}{t.rehearsal && <em className="mt-reh" title="Rehearsal video for tracking">REH</em>}</i></span>
                    <small>{n} cue{n === 1 ? '' : 's'}{t.duration ? ` · ${smpte(t.duration, t.fps).slice(3, 8)}` : ''}{live ? ' · live' : ''}</small>
                    {sel === t.id && <em className="song-move"><button onClick={(e) => { e.stopPropagation(); moveSong(act.id, i, -1); }} disabled={i === 0} aria-label="Move up"><ArrowUp size={11} /></button><button onClick={(e) => { e.stopPropagation(); moveSong(act.id, i, 1); }} disabled={i === act.tracks.length - 1} aria-label="Move down"><ArrowDown size={11} /></button><button className="danger" onClick={(e) => { e.stopPropagation(); deleteSong(t); }} aria-label={`Delete ${t.name}`} title="Delete this piece (it moves to Deleted pieces)"><Trash2 size={11} /></button></em>}
                  </div>
                  {lxAt(act.id, t.id).map(sideStep)}
                  {dz.slot({ kind: 'step', actId: act.id, after: t.id }, true)}
                  </Fragment>
                );
              })}
              {dz.slot({ kind: 'piece', actId: act.id, index: act.tracks.length }, true)}
              {!act.tracks.length && <p className="muted-note">No pieces — press + for an empty piece or ⇪ to import its track.</p>}
            </div>
            </Fragment>
          ))}
          {prod.acts.length > 0 && <Gap onMenu={(e) => gapMenu(e, POST_SHOW, 'Post-show')} dzId={POST_SHOW} kind="post" steps={lxAt(POST_SHOW, null)} render={sideStep} drop={gapDrop(POST_SHOW)} dragging={!!newDrag && newDrag.kind !== 'piece'} compact slot={dz.slot({ kind: 'step', actId: POST_SHOW, after: null })} />}
          </div>
          {(prod.deletedPieces || []).length > 0 && <details className="deleted-pieces">
            <summary><Trash2 size={13} />Deleted pieces <em>{prod.deletedPieces!.length}</em></summary>
            {prod.deletedPieces!.map((d) => <div key={d.track.id} className="deleted-piece">
              <span><b>{d.track.name}</b><small>{d.actName} · {d.cues.length} cue{d.cues.length === 1 ? '' : 's'} · deleted {new Date(d.deletedAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}</small></span>
              <button className="link-btn" onClick={() => { restorePiece(d); L.notify(`${d.track.name} is back in ${d.actName || 'the running order'}`); }}>Restore</button>
              <button className="mini-btn danger" onClick={() => deleteForever(d)} title="Delete for good" aria-label={`Delete ${d.track.name} for good`}><Trash2 size={11} /></button>
            </div>)}
          </details>}
          <input ref={stepIn} hidden type="file" accept={stepMedia?.kind === 'video' ? 'video/*' : 'audio/*,video/*'} onChange={(e) => { void uploadStep(e.target.files?.[0]); e.target.value = ''; }} />
          {stepMedia && <MediaPicker slot={stepMedia.kind === 'audio' ? 'audio' : 'video'} title={stepMedia.kind === 'audio' ? 'Choose the audio to play back' : 'Choose the video to play'} onClose={() => setStepMedia(null)}
            onPick={(item) => { editLx(stepMedia.id, { media: { mediaId: item.ref.mediaId, name: item.ref.name, duration: item.ref.duration, type: item.ref.type } }); if (item.kind === 'new') L.setShow((s) => ({ ...s, mediaLibrary: (s.mediaLibrary || []).filter((m) => m.mediaId !== item.id) })); setStepMedia(null); }}
            extra={<Button size="sm" variant="outline" onClick={() => stepIn.current?.click()}><Upload size={13} />Upload a file instead</Button>} />}
          {busy && <p className="muted-note">{busy}</p>}
          {ghost && <div className={'drag-ghost slot-' + (newDrag?.kind || '')} style={{ left: ghost.x + 14, top: ghost.y + 10 }}>{ghost.label}</div>}
          <p className="muted-note">Tracks and videos are kept in this browser. Show files you download include the cues and timelines, not the media.</p>
        </aside>

        <section className="shows-main">
          {(sel === 'all' || mode === 'show') && <RunningOrder prod={prod} loose={loose} cuesOf={cuesOf} open={pick} dz={dz} newDrag={newDrag} moveStep={moveStep} focus={focusPiece} showMode={mode === 'show'} lx={{ prod: editProd, track: (id, p) => setShow((s) => mapTracks(s, (t) => (t.id === id ? { ...t, ...p } : t))), interval: setInterval_, at: lxAt, edit: editLx, remove: removeLx, add: addLx, del: deleteSong, choose: (x) => setStepMedia({ id: x.id, kind: x.kind === 'video' ? 'video' : 'audio' }) }} />}
          {sel === 'loose' && <section className="panel cue-panel"><div className="song-title"><h2>Not in a piece</h2><small>These run before the first act.</small><CueSortSwitch k="piece" /></div><CueTable cues={loose} sort="piece" /></section>}
          {song && <>
            {livePiece && <div className="piece-moved" role="status"><span>The show is in <b>{livePiece.name}</b> — this page stays on {song.name}.</span><button className="link-btn" onClick={() => pick(livePiece.id)}>Go to {livePiece.name}</button><button className="link-btn" onClick={() => pick('all')}>Running order</button></div>}
            <nav className="piece-crumbs" aria-label="Where this piece is"><span>{prod.name}</span><b>›</b><span className="crumb-act">{actOf(song.id)?.name}</span><b>›</b><strong>{song.name}</strong></nav>
            {(song.audio || song.video) ? <PieceTimeline song={song} editTrack={(fn) => editTrack(song.id, fn)} />
              : <p className="muted-note">Add the piece’s track (audio or video) below to timecode its cues, looks, blackouts and pyro to the music.</p>}
            <section className="panel cue-panel">
              <div className="song-title"><h2>{actOf(song.id)?.name} · {song.name}</h2><CueSortSwitch k="piece" /><RenumberButton trackId={song.id} small /><Button size="sm" variant="outline" onClick={() => L.cues.record(undefined, song.id)}><ListOrdered size={13} />Record cue</Button></div>
              {/* Descending (the default here) puts the last cue in the piece at the top, so the one just recorded is right there. */}
              <CueTable cues={cuesOf(song.id)} sort="piece" empty="No cues in this piece yet — set the lights and press Record cue." />
            </section>
            <TrackHeader track={song} edit={(p) => editTrack(song.id, p)} onAdd={addMedia} onChoose={(slot) => setChoosing(slot)} onRemove={removeMedia} onTrack={trackRehearsal} onDelete={() => deleteSong(song)} />
            {choosing && <MediaPicker slot={choosing} forTrack={song} onClose={() => setChoosing(null)} onPick={(item) => { const slot = choosing; setChoosing(null); void assignMedia(L, song.id, slot, item.ref); L.notify(`${item.ref.name} is now the ${slot === 'audio' ? 'song' : slot === 'video' ? 'back-wall video' : 'rehearsal video'} for ${song.name}`); }} />}
          </>}
          {typeof sel === 'number' && !song && <Empty icon={<Music size={20} />} title="Piece not found" text="Pick a piece on the left." />}
        </section>
      </div>}
    </div>
  );
}

type LxApi = { prod: (fn: (p: Production) => Production) => void; track: (id: number, p: Partial<Track>) => void; interval: (actId: number, p: Partial<Interval>) => void; at: (actId: number, after: number | null) => LxChange[]; edit: (id: number, p: Partial<LxChange>) => void; remove: (id: number) => void; add: (actId: number, after?: number | null, kind?: LxChange['kind'], beforeId?: number | null) => void; choose: (x: LxChange) => void; del: (t: Track) => void };
type AddKind = 'piece' | LxChange['kind'];
/** Where a dragged Add button would go: a piece at a place in an act, or a step in a gap (`after` null) / after a piece. */
type DropAt = { kind: 'piece'; actId: number; index: number } | { kind: 'step'; actId: number; after: number | null; /** Goes just before this step in the same place (none = at the end). */ beforeId?: number | null };
type Drag = { kind: AddKind; /** Moving this existing step (not adding a new one). */ moveId?: number };
type Dz = ReturnType<typeof makeDz>;
/** Drop zones for the running order: work out where a dragged thing would go and show a space there. */
function makeDz(d: Drag | null, at: DropAt | null, set: (a: DropAt | null) => void, onDrop: () => void) {
  const nd = d?.kind ?? null;
  const same = (a: DropAt | null, b: DropAt) => !!a && a.kind === b.kind && a.actId === b.actId && (a.kind === 'piece' ? a.index === (b as typeof a).index : a.after === (b as typeof a).after && (a.beforeId ?? null) === ((b as typeof a).beforeId ?? null));
  const aim = (e: React.DragEvent, t: DropAt | null) => { if (!nd || !t) return; if (t.kind === 'piece' ? nd !== 'piece' : nd === 'piece') return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = d?.moveId != null ? 'move' : 'copy'; if (!same(at, t)) set(t); };
  const drop = (e: React.DragEvent) => { if (!nd) return; e.preventDefault(); e.stopPropagation(); onDrop(); };
  return {
    nd, aim, drop,
    slot: (t: DropAt, compact?: boolean) => same(at, t) ? <div data-dz="slot" className={'ro-drop-slot slot-' + nd + (compact ? ' compact' : '')} onDragOver={(e) => { if (nd) { e.preventDefault(); e.stopPropagation(); } }} onDrop={drop}>{ADD_NAME[nd!]}{d?.moveId != null ? ' moves' : ' goes'} here</div> : null,
    /** Over a piece: its top half puts the new thing before it, the bottom half after it. */
    overPiece: (e: React.DragEvent, act: Act, i: number) => {
      if (!nd) return;
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), below = e.clientY > r.top + r.height / 2;
      aim(e, nd === 'piece' ? { kind: 'piece', actId: act.id, index: i + (below ? 1 : 0) } : { kind: 'step', actId: act.id, after: below ? act.tracks[i].id : i > 0 ? act.tracks[i - 1].id : 0 });
    },
    /** Over an existing step: the new thing goes in the same place (next to it). */
    onStep: (x: LxChange) => ({ onDragOver: (e: React.DragEvent) => aim(e, nd === 'piece' ? null : { kind: 'step', actId: x.actId, after: x.after }), onDrop: drop }),
  };
}
/**
 * Jump through the running order: Now, then Pre-show, each act and its pieces, the intervals and Post-show. A click
 * scrolls the running order there (the GO panel and this bar stay put above it).
 */
function RoJump({ prod }: { prod: Production }) {
  const L = useLumen();
  const go = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const now = () => {
    const live = player.track && player.track.id > 0 ? document.getElementById(`ro-piece-${player.track.id}`) : null;
    const el = live || document.querySelector('.running-order .ro-active') || (L.steps.pos >= 0 ? document.querySelector(`.running-order [data-big]`) : null);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); else L.notify('Nothing is running yet — the show starts at the top');
  };
  const postSteps = (prod.lx || []).some((x) => x.actId === POST_SHOW);
  // Jumps land just below the pinned GO panel and this bar.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current?.parentElement; if (!el) return;
    const set = () => document.documentElement.style.setProperty('--pinned-h', `${el.offsetHeight + 8}px`);
    set(); const ro = new ResizeObserver(set); ro.observe(el); return () => ro.disconnect();
  }, []);
  return <nav ref={ref} className="ro-jump" aria-label="Jump to">
    <button className="now" onClick={now} title="Where the show is now"><Crosshair size={12} />Now</button>
    <button onClick={() => go('ro-gap-pre')}>Pre-show</button>
    {prod.acts.map((a, ai) => <Fragment key={a.id}>
      {ai > 0 && <button className="gap" onClick={() => go(`ro-gap-${a.id}`)}>Interval</button>}
      <button className="act" onClick={() => go(`ro-act-${a.id}`)} title={a.name}><b>Act {ai + 1}</b>{a.name && a.name !== `Act ${ai + 1}` ? ` · ${a.name}` : ''}</button>
      {a.tracks.map((t, i) => <button key={t.id} className="piece" onClick={() => go(`ro-piece-${t.id}`)} title={t.name}>{ai + 1}.{i + 1} {t.name}</button>)}
    </Fragment>)}
    <button className={postSteps ? '' : 'faint'} onClick={() => go('ro-gap-post')}>Post-show</button>
  </nav>;
}
const ADD_NAME: Record<AddKind, string> = { piece: 'New piece', house: 'House lights', audio: 'Audio playback', video: 'Video', wait: 'Wait', break: 'Break', timer: 'Timer', spotify: 'Spotify', fade: 'Fade', mixer: 'Mixer' };
function RunningOrder({ prod, loose, cuesOf, open, lx, dz, newDrag, moveStep, focus, showMode }: { showMode?: boolean; focus?: number | null; prod: Production; loose: Cue[]; cuesOf: (id: number) => Cue[]; open: (p: Pick) => void; lx: LxApi; dz: Dz; newDrag: Drag | null; moveStep: { start: (x: LxChange) => void; end: () => void } }) {
  const L = useLumen();
  // Show mode: clicking a piece's strip goes to that point — in the piece that's playing it skips there; another
  // piece is run from its first cue (the show carries on from it), then skipped to the point clicked.
  const seekPiece = (id: number, sec: number) => {
    if (player.track?.id === id && player.media) { player.seek(Math.max(player.start, Math.min(player.end - 0.05, sec))); return; }
    L.steps.runPiece(id);
    let tries = 0;
    const wait = () => { if (player.track?.id === id && player.media && (player.duration || 0) > 0) player.seek(Math.max(player.start, Math.min(player.end - 0.05, sec))); else if (tries++ < 40) window.setTimeout(wait, 75); };
    window.setTimeout(wait, 75);
  };
  const { nd, aim, drop, slot, overPiece } = dz;
  // Edit mode: the step picked in the running order is edited in the panel down the right.
  const [selId, setSel] = useState<number | null>(null);
  const selLx = !showMode && selId != null ? (prod.lx || []).find((x) => x.id === selId) : undefined;
  useEffect(() => { if (showMode) setSel(null); }, [showMode]);
  // Ticks while something is running, so the fills and countdowns move.
  const ro = L.steps.ro, cueRun = L.cues.run;
  const [{ now: liveNow, pnow: livePnow }, setNow] = useState(() => ({ now: Date.now(), pnow: 0 }));
  // Paused: the show's clock stands still, so every bar, countdown and fill holds exactly where it is.
  const now = L.steps.pausedAt?.wall ?? liveNow, pnow = L.steps.pausedAt?.perf ?? livePnow;
  const busy = !!ro || !!cueRun || player.playing;
  useEffect(() => { if (!busy) return; const t = setInterval(() => setNow({ now: Date.now(), pnow: performance.now() }), 100); return () => clearInterval(t); }, [busy]);
  // The line that's running is shown big, and (in show mode) kept in the middle of the screen as the show goes on.
  const cueFading = !!cueRun && pnow > 0 && (pnow - cueRun.at) / 1000 < cueRun.delay + cueRun.fade;
  const bigKey = ro?.lxId != null && !ro.nextAt ? `lx${ro.lxId}` : player.playing && player.track && player.track.id > 0 ? `p${player.track.id}` : cueFading ? `p${L.cues.list.find((c) => c.id === cueRun!.id)?.trackId}` : '';
  // Each step's own progress, worked out from when it ran and how long it lasts — so when the next line starts on top
  // of it (a house fade still going as the next cue runs, a file still playing), its bar keeps filling to the end.
  const stepLenOf = (x: LxChange) => (x.kind === 'fade' || x.kind === 'mixer') ? fadeSecs(x) : x.kind === 'spotify' ? spotifySecs(x) : x.kind === 'timer' ? (ro && ro.lxId === x.id ? ro.len : timerSecs(x)) : x.kind === 'wait' ? x.wait ?? 10 : x.kind === 'house' ? x.fade ?? L.show.house?.presets?.find((p) => p.id === x.preset)?.fade ?? 0 : x.kind === 'audio' || x.kind === 'video' ? lxLen(x) : 0;
  const stepP = (x: LxChange): number | undefined => {
    { const P = stepPlayer(x.id); if (P && P.media) return Math.max(0, Math.min(1, (P.time - P.start) / Math.max(0.1, lxLen(x) || P.duration))); }
    if (ro && ro.lxId === x.id) return ro.len > 0 ? Math.min(1, (now - ro.at) / 1000 / ro.len) : 1;
    const k = L.steps.lines.findIndex((l) => l.kind === 'step' && l.lx.id === x.id), at = k >= 0 && k <= L.steps.pos ? L.steps.ranAt[k] : undefined;
    const len = stepLenOf(x); if (at == null || len <= 0) return undefined;
    const f = (now - at) / 1000 / len;
    return f >= 0 && f < 1 ? f : undefined;
  };
  const countdown = (match: boolean) => (match && ro?.nextAt ? Math.max(0, (ro.nextAt - now) / 1000) : null);
  // The next thing, when it's going to go by itself (a follow is counting down), flashes red.
  const autoPending = !!ro?.nextAt || (cueRun?.follow != null && cueRun.nextId != null);
  const nextT = autoPending ? L.steps.next() : null;
  // Before the next thing starts by itself it grows to full size with a preloader running down the countdown.
  const preKey = nextT ? (nextT.lx != null ? `lx${nextT.lx}` : nextT.piece != null && player.track?.id !== nextT.piece ? `p${nextT.piece}` : '') : '';
  const preFrac = ro?.nextAt ? Math.max(0, Math.min(1, 1 - (ro.nextAt - now) / 1000 / Math.max(0.1, ro.nextLen))) : 0;
  const preStyle = { '--ro-pre': `${preFrac * 100}%` } as React.CSSProperties;
  const focusKey = preKey || bigKey;
  useEffect(() => {
    if (!focusKey || !document.querySelector('.show-mode')) return;
    const el = document.querySelector(`[data-big="${focusKey}"]`);
    setTimeout(() => {
      if (!el) return;
      // Scroll whichever box actually scrolls (never the app shell), so the menu bar stays put.
      let box: HTMLElement | null = el.parentElement;
      while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
      const r = el.getBoundingClientRect();
      if (box) { const b = box.getBoundingClientRect(); box.scrollBy({ top: r.top - b.top - (b.height - r.height) / 2, behavior: 'smooth' }); }
      else window.scrollBy({ top: r.top - (window.innerHeight - r.height) / 2, behavior: 'smooth' });
    }, 120);
  }, [focusKey]);
  const row = (x: LxChange) => { const f = followParts(L.show, x); return <Fragment key={x.id}>{slot({ kind: 'step', actId: x.actId, after: x.after, beforeId: x.id })}<LxRow lx={x} prod={prod} edit={lx.edit} remove={lx.remove} choose={lx.choose} dragging={newDrag?.moveId === x.id} dropProps={dz.onStep(x)} progress={stepP(x)} nextAuto={nextT?.lx === x.id} big={bigKey === `lx${x.id}` || preKey === `lx${x.id}`} preload={preKey === `lx${x.id}` ? preStyle : undefined} showMode={showMode} />{f && <FollowGap parts={f} left={countdown(ro?.lxId === x.id)} total={ro?.nextLen} />}</Fragment>; };
  /**
   * Steps that go together: a step whose follow counts from when it starts sets the next one going while it is still
   * running, so they share a row (side by side, with the delay between them). The follow after the last one is shown
   * under the row as usual.
   */
  const lineOf = (x: LxChange) => L.steps.lines.find((l) => l.kind === 'step' && l.lx.id === x.id)?.n;
  /** "+ with GO": a new step that goes at the same moment as the ones in this row. */
  const addWith = (e: React.MouseEvent, g: LxChange[]) => {
    const last = g.at(-1)!, list = lx.at(last.actId, last.after), k = list.findIndex((x) => x.id === last.id), before = list[k + 1]?.id ?? null;
    const add = (kind: LxChange['kind']) => {
      const id = Math.max(0, ...(prod.lx || []).map((x) => x.id)) + 1;
      lx.edit(last.id, { follow: 0, followEnd: false });
      lx.add(last.actId, last.after, kind, before);
      setSel(id);
    };
    L.openMenu(e, 'Add a step that goes with this GO', ([['house', 'House lights'], ['audio', 'Audio'], ['video', 'Video'], ['spotify', 'Spotify'], ['fade', 'Fade'], ['mixer', 'Mixer'], ['timer', 'Timer']] as const).map(([kind, label]) => ({ label, run: () => add(kind) })));
  };
  /**
   * Steps that go together: a step whose follow counts from when it starts sets the next one going while it is still
   * running, so they share a row — one GO, one number — each one a small card. The follow after the last one is shown
   * under the row as usual. Edit mode: click a card to change it in the panel on the right.
   */
  const rows = (list: LxChange[]) => {
    const groups: LxChange[][] = [];
    for (const x of list) { const g = groups.at(-1), prev = g?.at(-1); if (g && prev && prev.kind !== 'break' && x.kind !== 'break' && prev.follow != null && followsFromStart(prev)) g.push(x); else groups.push([x]); }
    return groups.map((g) => {
      if (g.length === 1 && g[0].kind === 'break') return row(g[0]);
      const first = g[0], last = g.at(-1)!, f = followParts(L.show, last);
      const nums = g.map(lineOf).filter((n): n is number => n != null), n = nums[0], pos = L.steps.pos;
      const live = g.some((x) => stepP(x) != null);
      const state = live ? 'live' : nums.length && nums.every((k) => k <= pos + 1) ? 'done' : n === pos + 2 ? 'next' : '';
      return <Fragment key={`g${first.id}`}>
        {slot({ kind: 'step', actId: first.actId, after: first.after, beforeId: first.id })}
        <div className={'go-row' + (state ? ' ' + state : '') + (showMode ? ' show' : '')} title={g.length > 1 ? `One GO runs these ${g.length} together` : undefined}>
          <div className="go-num"><small>{state === 'next' ? 'NEXT' : state === 'live' ? 'NOW' : 'GO'}</small><b>{n ?? '–'}</b></div>
          <div className="go-cards">
            {g.map((x, i) => <Fragment key={x.id}>
              {i > 0 && g[i - 1].follow ? <span className="go-wait" title="Goes this long after the one before starts">+{g[i - 1].follow} s</span> : null}
              {i > 0 && slot({ kind: 'step', actId: x.actId, after: x.after, beforeId: x.id })}
              <StepCard lx={x} prod={prod} len={stepLenOf(x)} progress={stepP(x)} nextAuto={nextT?.lx === x.id} big={bigKey === `lx${x.id}` || preKey === `lx${x.id}`} preload={preKey === `lx${x.id}` ? preStyle : undefined}
                dropProps={dz.onStep(x)} sel={selId === x.id} pick={showMode ? undefined : () => setSel((s) => (s === x.id ? null : x.id))} remove={lx.remove} showMode={showMode} />
            </Fragment>)}
            {!showMode && <button type="button" className="go-add" onClick={(e) => addWith(e, g)} title="Add a step that goes at the same moment as this GO">+ with GO{n != null ? ` ${n}` : ''}</button>}
          </div>
          {showMode && <button className="ro-play-here go-play" onClick={() => L.steps.run(first)} title="Play from here — the show carries on from this line"><Play size={12} />Play from here</button>}
        </div>
        {f && <FollowGap parts={f} left={countdown(ro?.lxId === last.id)} total={ro?.nextLen} />}
      </Fragment>;
    });
  };
  if (!L.cues.list.length && !prod.acts.some((a) => a.tracks.length)) return <Empty icon={<ListOrdered size={20} />} title="No cues yet" text="Add a piece to an act on the left (or import its track), set the lights on Control, then press Record cue. Cues not in a piece run first." />;
  return (
    <div className={'running-order' + (selLx ? ' has-panel' : '')}>
      <div className="ro-pinned">
        <RoGo prod={prod} now={now} pnow={pnow} locked={!!showMode} calls={<CallBoard prod={prod} edit={lx.prod} showMode={showMode} />} />
        <RoJump prod={prod} />
      </div>
      {showMode && L.steps.pos < 0 && !checklistDone(prod) && <Checklist prod={prod} edit={lx.prod} compact />}
      {!showMode && L.cues.list.length > 0 && <div className="ro-sortbar"><span>Cues in each piece</span><CueSortSwitch k="order" /></div>}
      <div className="ro-lock-zone">
      {loose.length > 0 && <section className="panel cue-panel"><div className="song-title"><h2>Not in a piece</h2><small>run first</small></div><CueTable cues={loose} sort="order" /></section>}
      {prod.acts.map((act, ai) => (
        <Fragment key={act.id}>
        <span className="ro-anchor" id={ai === 0 ? 'ro-gap-pre' : `ro-gap-${act.id}`} />
        <Gap dzId={act.id} kind={ai === 0 ? 'pre' : 'interval'} steps={lx.at(act.id, null)} render={row} renderAll={rows}
          timer={ai > 0 ? <IntervalTimer iv={prod.intervals?.[act.id]} set={(p) => lx.interval(act.id, p)} /> : null}
          dragging={!!nd && nd !== 'piece'} slot={slot({ kind: 'step', actId: act.id, after: null })}
          drop={{ active: false, onDragOver: (e) => aim(e, nd === 'piece' ? { kind: 'piece', actId: act.id, index: 0 } : { kind: 'step', actId: act.id, after: null }), onDrop: drop }} />
        <section id={`ro-act-${act.id}`} data-dz={`actend:${act.id}`} className="act-section" style={{ '--act': actColors[ai % actColors.length] } as React.CSSProperties}
          onDragOver={(e) => aim(e, nd === 'piece' ? { kind: 'piece', actId: act.id, index: act.tracks.length } : { kind: 'step', actId: act.id, after: act.tracks.at(-1)?.id ?? null })} onDrop={drop}>
          <h2 className="act-title" data-dz={`act:${act.id}`} onDragOver={(e) => aim(e, nd === 'piece' ? { kind: 'piece', actId: act.id, index: 0 } : { kind: 'step', actId: act.id, after: 0 })}><span>ACT {ai + 1}</span>{act.name}</h2>
          {rows(lx.at(act.id, 0))}
          {slot({ kind: 'step', actId: act.id, after: 0 })}
          {act.tracks.map((t, i) => (
            <Fragment key={t.id}>
            {slot({ kind: 'piece', actId: act.id, index: i })}
            <details id={`ro-piece-${t.id}`} data-big={`p${t.id}`} data-dz={`piece:${act.id}:${i}`} style={{ ...(player.track?.id === t.id && (player.duration || t.duration) ? { '--ro-p': `${Math.min(100, (player.time / (player.duration || t.duration)) * 100)}%` } : {}), ...(preKey === `p${t.id}` ? preStyle : {}) } as React.CSSProperties} className={'panel cue-panel ro-piece' + (player.track?.id === t.id ? ' ro-active' : '') + (focus === t.id ? ' ro-focus' : '') + (bigKey === `p${t.id}` || preKey === `p${t.id}` ? ' ro-big' : '') + (preKey === `p${t.id}` ? ' ro-preload' : '') + (nextT && nextT.lx == null && nextT.piece === t.id && player.track?.id !== t.id ? ' ro-next-auto' : '')} onDragOver={(e) => overPiece(e, act, i)} onDrop={drop}>
              <summary className="song-title"><h3><b>{ai + 1}.{i + 1}</b>{t.name}<small className="ro-count">{cuesOf(t.id).length} cue{cuesOf(t.id).length === 1 ? '' : 's'}</small></h3>{(t.audio || t.video) && <small className="ro-trackinfo"><Music size={11} />{t.bpm ? `${t.bpm} BPM` : 'track'}{t.autoplay ? ' · plays with first cue' : ''}</small>}{(() => { const d = t.duration || t.audio?.duration || t.video?.duration || 0; const len = Math.max(0, (t.trimEnd || d) - (t.trimStart || 0)); return len > 0 ? <small className="ro-dur" title={t.trimStart || t.trimEnd ? 'Length (trimmed)' : 'Length'}>{Math.floor(len / 60)}:{String(Math.round(len % 60)).padStart(2, '0')}</small> : null; })()}{!showMode && <>{soundFileOf(t) && <LevelCtl compact mediaId={soundFileOf(t)!} />}<button className="link-btn" onClick={(e) => { e.preventDefault(); L.steps.runPiece(t.id); }} title="Run the show from this piece's first cue"><Play size={11} />Run from here</button><button className="link-btn ro-open" onClick={(e) => { e.preventDefault(); open(t.id); }}>Open</button><button className="mini-btn danger" onClick={(e) => { e.preventDefault(); lx.del(t); }} title="Delete this piece (it moves to Deleted pieces)" aria-label={`Delete ${t.name}`}><Trash2 size={12} /></button></>}
                {showMode && <small className="ro-starts">{t.autoNext != null ? `then next in ${t.autoNext} s` : ''}</small>}
                <button className="ro-play-here piece" onClick={(e) => { e.preventDefault(); L.steps.runPiece(t.id); }} title="Play from here — the show carries on from this piece's first cue"><Play size={12} />Play from here</button>
                {!showMode && <FollowCtl right value={t.autoNext ?? null} mem={t.autoNextMem} set={(v, mem) => lx.track(t.id, { autoNext: v, ...(mem != null ? { autoNextMem: mem } : {}) })} compact fromLabel={t.autoNextStart ? 'from when it starts' : 'after it ends'} toggleFrom={() => lx.track(t.id, { autoNextStart: !t.autoNextStart })}  pop={t.popNext} togglePop={() => lx.track(t.id, { popNext: !t.popNext })} />}
                {!showMode && <TimeCtl value={t.at} set={(v) => lx.track(t.id, { at: v })} />}
                <PieceStrip track={t} cues={cuesOf(t.id)} live={bigKey === `p${t.id}`} seek={showMode ? (sec) => seekPiece(t.id, sec) : undefined} locked={showMode} /></summary>
              {showMode
                ? <div className="ro-cue-pills">{cuesOf(t.id).map((c) => { const ln = L.steps.lines.find((l) => l.kind === 'cue' && l.cue.id === c.id); const done = !!ln && ln.n <= L.steps.pos + 1, now = !!ln && ln.n === L.steps.pos + 1;
                    return <span key={c.id} className={'ro-cue-pill' + (done ? ' done' : '') + (now ? ' now' : '')} title={`${c.name || 'Cue ' + c.number}${c.fade ? ` · ${c.fade} s fade` : ' · snap'}`}><b>Q{c.number}</b>{c.name && <em>{c.name}</em>}</span>; })}
                    {!cuesOf(t.id).length && <span className="muted-note">No cues</span>}</div>
                : <CueTable cues={cuesOf(t.id)} sort="order" compact empty="No cues yet." />}
            </details>
            {(() => { const f = followParts(L.show, t); return f ? <FollowGap parts={f} left={countdown(ro?.pieceId === t.id)} total={ro?.nextLen} /> : null; })()}
            {rows(lx.at(act.id, t.id))}
            {slot({ kind: 'step', actId: act.id, after: t.id })}
            </Fragment>
          ))}
          {slot({ kind: 'piece', actId: act.id, index: act.tracks.length })}
          {!act.tracks.length && <p className="muted-note">No pieces in {act.name}.</p>}
        </section>
        </Fragment>
      ))}
      {prod.acts.length > 0 && <span className="ro-anchor" id="ro-gap-post" />}
      {prod.acts.length > 0 && <Gap dzId={POST_SHOW} kind="post" steps={lx.at(POST_SHOW, null)} render={row} renderAll={rows}
        dragging={!!nd && nd !== 'piece'} slot={slot({ kind: 'step', actId: POST_SHOW, after: null })}
        drop={{ active: false, onDragOver: (e) => { const last = prod.acts.at(-1)!; aim(e, nd === 'piece' ? { kind: 'piece', actId: last.id, index: last.tracks.length } : { kind: 'step', actId: POST_SHOW, after: null }); }, onDrop: drop }} />}
      </div>
      {selLx && <StepPanel lx={selLx} prod={prod} n={lineOf(selLx)} before={(() => { const l = lx.at(selLx.actId, selLx.after), k = l.findIndex((x) => x.id === selLx.id); return k > 0 ? l[k - 1] : undefined; })()} api={lx} close={() => setSel(null)} />}
    </div>
  );
}

/** Split timing for one cue: colour / position / beam times, the light-by-light spread, and move in black. */
function CueTiming({ cue, update }: { cue: Cue; update: (patch: Partial<Cue>) => void }) {
  const t = cue.times || {};
  const set = (k: 'color' | 'position' | 'beam', raw: string) => {
    const next = { ...t, [k]: raw === '' ? undefined : Math.max(0, Number(raw)) };
    update({ times: Object.values(next).some((x) => x != null) ? next : undefined });
  };
  // The table scrolls sideways, so the pop-up is placed on the page (not inside the table) where the button is.
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const parts = [t.color != null && `C ${t.color}`, t.position != null && `P ${t.position}`, t.beam != null && `B ${t.beam}`, (cue.spread || 0) > 0 && `↦ ${cue.spread}`].filter(Boolean);
  return (
    <details className={'cue-timing' + (parts.length ? ' has' : '') + (cue.noMib ? ' nomib' : '')} onToggle={(e) => { const d = e.currentTarget; if (!d.open) { setAt(null); return; } const r = d.querySelector('summary')!.getBoundingClientRect(); setAt({ x: Math.min(r.left, window.innerWidth - 256), y: r.bottom + 220 > window.innerHeight ? r.top - 226 : r.bottom + 4 }); }}>
      <summary title="Split timing">{parts.length ? parts.join(' · ') : 'Fade'}{cue.noMib ? ' · no MIB' : ''}</summary>
      <div className="ct-pop" style={at ? { left: at.x, top: at.y } : undefined}>
        <p>Empty = follows the cue&rsquo;s fade ({cue.fade}s). Intensity always uses the fade.</p>
        {([['color', 'Colour'], ['position', 'Position'], ['beam', 'Beam']] as const).map(([k, label]) => <label key={k}>{label}<input type="number" min={0} step={0.5} placeholder={String(cue.fade)} value={t[k] ?? ''} onChange={(e) => set(k, e.target.value)} /><small>s</small></label>)}
        <label title="Seconds from the first light to the last, left to right on stage">Spread<input type="number" min={0} step={0.5} placeholder="0" value={cue.spread || ''} onChange={(e) => update({ spread: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} /><small>s</small></label>
        <label className="ct-check"><input type="checkbox" checked={!cue.noMib} onChange={(e) => update({ noMib: e.target.checked ? undefined : true })} />Move in black after this cue</label>
      </div>
    </details>
  );
}

/** A piece's timeline on Shows, with a button to tuck it away (remembered, for every piece). */
function PieceTimeline({ song, editTrack }: { song: Track; editTrack: (fn: (t: Track) => Track) => void }) {
  const [min, setMin] = useState(() => { try { return localStorage.getItem('kinelight-shows-timeline-min') === '1'; } catch { return false; } });
  const toggle = () => setMin((m) => { try { localStorage.setItem('kinelight-shows-timeline-min', m ? '0' : '1'); } catch { /* ignore */ } return !m; });
  return <div className={'piece-tl' + (min ? ' min' : '')}>
    <button className="piece-tl-toggle" onClick={toggle} aria-expanded={!min} title={min ? 'Show the timeline' : 'Hide the timeline (it stays hidden until you show it again)'}>{min ? <ChevronRight size={13} /> : <ChevronDown size={13} />}<span>Timeline</span>{min && <small>hidden — click to show</small>}</button>
    {!min && <Timeline track={song} editTrack={editTrack} />}
  </div>;
}

function CueTable({ cues: inOrder, compact, empty, sort }: { /** In running order; `sort` says which way to list them. */ cues: Cue[]; compact?: boolean; empty?: string; sort: SortKey }) {
  const L = useLumen();
  const [dir, setDir] = useCueSort(sort);
  const cues = dir === 'desc' ? [...inOrder].reverse() : inOrder;
  const { list, current } = L.cues;
  const idx = list.findIndex((c) => c.id === current);
  const next = list[idx + 1];
  const [historyOf, setHistoryOf] = useState<Cue | null>(null);
  /** Right-click a cue: the same cue menu as everywhere, plus its History here. */
  const cueMenuAt = (e: React.MouseEvent, c: Cue) => L.openMenu(e, `Q${c.number}${c.name ? ' · ' + c.name : ''}`, cueMenu(L, c, () => setHistoryOf(c)));
  const update = (id: number, patch: Partial<Cue>) => L.setShow((s) => ({ ...s, cues: (s.cues || []).map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  if (!cues.length) return <p className="muted-note cue-empty">{empty || 'No cues.'}</p>;
  return (
    <div className="table-wrap">{historyOf && <CueHistory cue={cues.find((c) => c.id === historyOf.id) || historyOf} list={list} onClose={() => setHistoryOf(null)} />}<table className={'cue-table' + (compact ? ' compact' : '')}>
      <thead><tr><th /><th aria-sort={dir === 'asc' ? 'ascending' : 'descending'}><button className="cue-sort" onClick={() => setDir(dir === 'asc' ? 'desc' : 'asc')} title={`Cues are listed ${dir === 'asc' ? 'ascending (first cue at the top)' : 'descending (last cue at the top)'} — click to swap. GO always runs them in order.`}>Cue{dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />}</button></th><th>Name</th><th>Fade (s)</th><th>Delay (s)</th><th>Follow (s)</th><th title="Colour, position and beam with their own times, lights one after another, and move in black">Timing</th><th>Note</th><th /></tr></thead>
      <tbody>{cues.map((c) => (
        <tr key={c.id} id={`cue-row-${c.id}`} className={(c.id === current ? 'current ' : '') + (c.id === next?.id ? 'next' : '')} onContextMenu={(e) => cueMenuAt(e, c)}>
          <td className="cue-state">{(() => { const n = L.steps.lines.find((l) => l.kind === 'cue' && l.cue.id === c.id)?.n; return n != null ? <b className="ro-n big" title={`Line ${n} of the running order`}>{n}</b> : null; })()}{c.id === current ? <span className="tag live">LIVE</span> : c.id === next?.id ? <span className="tag next">NEXT</span> : null}</td>
          <td><CueNumberCell cue={c} commit={(n) => L.setShow((s) => { const q = (s.cues || []).find((x) => x.id === c.id); return q ? { ...s, cues: withNumbers(s.cues || [], moveToNumber(s.cues || [], q, n)) } : s; })} /></td>
          <td><input className="cell-input cue-name" value={c.name} placeholder="Name this cue" onChange={(e) => update(c.id, { name: e.target.value })} /></td>
          <td><input className="cell-input addr" type="number" min={0} step={0.5} value={c.fade} onChange={(e) => update(c.id, { fade: Math.max(0, Number(e.target.value)) })} /></td>
          <td><input className="cell-input addr" type="number" min={0} step={0.5} value={c.delay} onChange={(e) => update(c.id, { delay: Math.max(0, Number(e.target.value)) })} /></td>
          <td><input className="cell-input addr" type="number" min={0} step={0.5} placeholder="GO" value={c.follow ?? ''} onChange={(e) => update(c.id, { follow: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })} />{c.follow != null && <button className="link-btn follow-from cue-from" onClick={() => update(c.id, { followStart: !c.followStart })} title="Count the follow from when this cue starts, or from when its fade finishes">{c.followStart ? 'from start' : 'after fade'}</button>}<PopBtn on={c.popNext} toggle={() => update(c.id, { popNext: !c.popNext })} /></td>
          <td><CueTiming cue={c} update={(patch) => update(c.id, patch)} /></td>
          <td className="cue-note-cell"><label className={'cue-note' + (c.note ? ' has' : '')}><StickyNote size={12} /><input placeholder="Add a note" value={c.note || ''} onChange={(e) => update(c.id, { note: e.target.value })} aria-label={`Note for cue ${c.number}`} /></label></td>
          <td><div className="row-actions">
            <button className="live-button" onClick={() => L.cues.goTo(c.id)}><Play size={13} />Go to</button>
            <button className="live-button" title={L.show.cueMode === 'tracking' ? 'Put what you’ve changed into this cue (tracking) — the old version is kept in History' : 'Replace with the lights as they are now — the old version is kept in History'} onClick={() => L.cues.record(c.id)}><RefreshCw size={13} />Update</button>
            <button className="live-button" title="Earlier versions, and what this cue changes from the one before" onClick={() => setHistoryOf(c)}><History size={13} />{c.history?.length ? c.history.length : ''}</button>
            <button className="delete-button" aria-label={`Delete cue ${c.number}`} onClick={() => L.setShow((s) => ({ ...s, cues: (s.cues || []).filter((x) => x.id !== c.id) }))}><Trash2 size={14} /></button>
          </div></td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}

/**
 * A piece at a glance: one line with the song's waveform and everything recorded on its timeline over it — cues
 * (as wide as their fade), looks, blackouts, effects, pyro and tracking — plus the playhead while it's loaded.
 */
/** `seek` (show mode): no hover zoom; click or drag on the strip to go to that point in the piece. */
function PieceStrip({ track, cues, live, seek, locked }: { track: Track; cues: Cue[]; live?: boolean; seek?: (t: number) => void; /** Show mode: laid out as the seekable strip is, but a click doesn't move the show. */ locked?: boolean }) {
  const pt = useSyncExternalStore(player.subscribe.bind(player), () => (player.track?.id === track.id ? Math.round(player.time * 10) / 10 : -1), () => -1);
  // Hover to zoom in: the part under the mouse is magnified and follows it left and right.
  const [hover, setHover] = useState<number | null>(null);
  const evs = track.events || [];
  const hasCues = evs.some((e) => e.kind === 'cue');
  const dur = Math.max(1, track.duration || 0, ...evs.map((e) => e.time + (e.duration || 0) + 2));
  const hw = useWave((track.audio || track.video)?.mediaId);
  const peaks = track.peaks || [];
  const N = hw ? 1200 : Math.min(1200, Math.max(240, peaks.length));
  const bars = hw ? waveBars(hw, N) : peaks.length ? Array.from({ length: N }, (_, i) => { const a = Math.floor((i / N) * peaks.length), b = Math.max(a + 1, Math.floor(((i + 1) / N) * peaks.length)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, peaks[k] || 0); return m; }) : [];
  const wave = bars.length ? 'M0 10 ' + bars.map((h, i) => `L${(i / N) * 1000} ${10 - h * 9.5}`).join(' ') + ' L1000 10 ' + [...bars].reverse().map((h, i) => `L${((N - 1 - i) / N) * 1000} ${10 + h * 9.5}`).join(' ') + ' Z' : '';
  // Live (the piece that's running): zoomed in on the playhead, which stays in the middle while the cues go past.
  const liveWin = 24;
  // In show mode (seek) the strip always shows the whole piece left to right; the GO panel above is the close-up.
  const following = live && !seek && pt >= 0 && hover == null && dur > liveWin;
  const tZ = following ? dur / liveWin : hover != null ? 5 : 1, tStart = following ? pt / dur - 0.5 / tZ : hover != null ? hover * (1 - 1 / tZ) : 0;
  // Zooming in (as a piece starts) and back out (as it ends) is animated; while following or hovering it tracks directly.
  const view = useZoomTween(tZ, tStart, following ? 'f' : hover != null ? 'h' : 'o');
  const Z = view.z, w = 1 / Z, start = view.s;
  const x = (t: number) => ((t / dur - start) / w) * 100;
  const cueLen = (c?: Cue) => (c ? Math.max((c.delay || 0) + c.fade, (c.delayOut ?? c.delay ?? 0) + (c.fadeDown ?? c.fade)) : 0);
  const span = (e: import('./types').TimelineEvent) => {
    if (e.kind === 'cue') return 0; // cues are lines
    if (e.kind === 'blackout' || e.kind === 'fxStop' || e.kind === 'videoMap' || e.kind === 'videoWall') { const fi = e.fadeIn ?? (e.kind === 'blackout' ? 2 : 0), fo = e.fadeOut ?? (e.kind === 'blackout' ? 2 : 0), len = e.duration || (e.kind === 'fxStop' ? 4 : 0); return Math.max(fi, len ? len + fo : 0); }
    return e.duration || 0;
  };
  const cueOf = (e: import('./types').TimelineEvent) => cues.find((c) => c.id === e.ref);
  const name = (e: import('./types').TimelineEvent) => { if (e.kind === 'cue') { const c = cueOf(e); return c ? `Q${c.number}${c.name ? ' ' + c.name : ''}${cueLen(c) ? ` · ${c.fade} s` : ' · snap'}` : 'Cue'; } return e.kind === 'videoMap' || e.kind === 'videoWall' ? `${e.kind === 'videoMap' ? 'Video map' : 'Wall'} → ${Math.round((e.level ?? 1) * 100)}%` : e.kind === 'blackout' ? (e.on ? 'Blackout' : 'Lights up') : e.kind === 'fxStop' ? 'Effects' : e.kind === 'pyro' ? 'Pyro & SFX' : e.kind === 'follow' ? 'Tracking' : e.kind === 'look' ? 'Look' : e.kind; };
  if (!peaks.length && !evs.length) return <span className="piece-strip empty">No track or timeline yet</span>;
  const timeAtX = (el: HTMLElement, cx: number) => { const r = el.getBoundingClientRect(), f = Math.max(0, Math.min(1, (cx - r.left) / r.width)); return Math.max(0, Math.min(track.duration || dur, (start + f * w) * dur)); };
  const press = seek && !locked ? (e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault(); e.stopPropagation(); const el = e.currentTarget;
    try { el.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ }
    seek(timeAtX(el, e.clientX));
    const move = (m: PointerEvent) => { if (player.track?.id === track.id) player.seek(timeAtX(el, m.clientX)); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  } : undefined;
  return <span className={'piece-strip' + (hasCues ? ' has-cues' : '') + (hover != null ? ' zoomed' : '') + (live ? ' live' : '') + (following ? ' following' : '') + (seek && !locked ? ' seekable' : '')} title={seek && locked ? LOCKED_TIP : seek ? 'Click or drag to go to that point — the lights and follows carry on from there' : hover == null ? `${evs.length} thing${evs.length === 1 ? '' : 's'} on the timeline — hover to zoom in` : undefined}
    onMouseMove={seek ? undefined : (e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); }}
    onMouseLeave={() => setHover(null)} onPointerDown={press} onClick={(e) => { e.preventDefault(); if (seek) e.stopPropagation(); }}>
    {wave && <svg className="ps-wave" viewBox={`${start * 1000} 0 ${w * 1000} 20`} preserveAspectRatio="none" aria-hidden="true"><path d={wave} /></svg>}
    {evs.map((e) => { const l = x(e.time), wd = (span(e) / dur / w) * 100; if (l > 101 || l + Math.max(wd, 0) < -1) return null;
      if (e.kind === 'cue') {
        const c = cueOf(e), fl = c ? cueLen(c) : 0, fw = (fl / dur / w) * 100;
        // A cue: a line where it goes, and (with a fade) its ramp up across the fade.
        return <Fragment key={e.id}>
          {fl > 0 && <svg className="ps-ramp cue" style={{ left: `${l}%`, width: `${fw}%` }} viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><path className="fill" d={`M${((c!.delay || 0) / fl) * 100} 10 L${(((c!.delay || 0) + c!.fade) / fl) * 100} 0 L100 0 L100 10 Z`} /><path d={`M0 10 L${((c!.delay || 0) / fl) * 100} 10 L${(((c!.delay || 0) + c!.fade) / fl) * 100} 0 L100 0`} vectorEffect="non-scaling-stroke" /></svg>}
          <i className="ps-ev ps-cue line" style={{ left: `${l}%` }} title={`${name(e)} · ${smpte(e.time, track.fps).slice(3, 8)}`}>{c && (Z > 1 || cues.length <= 14) && <b>Q{c.number}</b>}</i>
        </Fragment>;
      }
      if (wd > 0 && (e.kind === 'blackout' || e.kind === 'fxStop' || e.kind === 'pyro')) {
        // Blackouts, effects and pyro: their shape — up over the fade in, flat while it runs, down over the fade out.
        const fi = e.kind === 'pyro' ? 0 : e.fadeIn ?? (e.kind === 'blackout' ? 2 : 0), fo = e.kind === 'pyro' ? 0 : e.fadeOut ?? (e.kind === 'blackout' ? 2 : 0), len = e.duration || (e.kind === 'fxStop' ? 4 : 0), sp = span(e) || 1;
        const X = (t: number) => (Math.min(t, sp) / sp) * 100, pts = len ? `M0 10 L${X(fi)} 1 L${X(len)} 1 L${X(len + fo)} 10` : `M0 10 L${X(fi)} 1 L100 1`;
        return <svg key={e.id} className={'ps-ramp ps-' + e.kind} style={{ left: `${l}%`, width: `${wd}%` }} viewBox="0 0 100 10" preserveAspectRatio="none"><title>{`${name(e)} · ${smpte(e.time, track.fps).slice(3, 8)}`}</title><path className="fill" d={pts + (len ? '' : ' L100 10') + ' Z'} /><path d={pts} vectorEffect="non-scaling-stroke" /></svg>;
      }
      return <i key={e.id} className={'ps-ev ps-' + e.kind + (wd > 0 ? ' long' : '')} style={{ left: `${l}%`, ...(wd > 0 ? { width: `${wd}%` } : {}) }} title={`${name(e)} · ${smpte(e.time, track.fps).slice(3, 8)}`} />; })}
    {pt >= 0 && <i className={'ps-head' + (following ? ' mid' : '')} style={{ left: `${x(pt)}%` }} />}
    {hover != null && <em className="ps-time">{smpte(hover * dur, track.fps).slice(3, 8)}</em>}
  </span>;
}

/**
 * Follow on / off for anything in the running order, and its delay: when it's on, once this finishes (the track ends,
 * the fade completes) it waits the delay, then the next step or cue goes by itself.
 */
function FollowCtl({ value, mem, set, fromLabel, toggleFrom, compact, right, pop, togglePop }: { right?: boolean; value: number | null; mem?: number; set: (v: number | null, mem?: number) => void; from?: 'start' | 'end'; fromLabel?: string; toggleFrom?: () => void; compact?: boolean; /** Pop-up when it finishes. */ pop?: boolean; togglePop?: () => void }) {
  const on = value != null;
  return <span className={'follow-ctl' + (on ? ' on' : '') + (compact ? ' compact' : '') + (right ? ' right' : '')} onClick={(e) => { e.stopPropagation(); e.preventDefault(); }}>
    {togglePop && <button className={'pop-toggle' + (pop ? ' on' : '')} onClick={(e) => { e.stopPropagation(); e.preventDefault(); togglePop(); }} aria-pressed={!!pop} title={pop ? 'Pop-up is on: when this finishes, the next is loaded and a pop-up says it is waiting for GO — click to turn off' : 'Pop-up: when this finishes, load the next and pop up that it is waiting for GO'}><BellRing size={12} />Pop-up</button>}
    <button className={'follow-toggle' + (on ? ' on' : '')} onClick={(e) => { e.stopPropagation(); e.preventDefault(); if (on) set(null, value!); else set(mem ?? 0); }} aria-pressed={on} title={on ? 'Follow is on: the next goes by itself — click to turn off' : 'Follow is off: waits for GO — click to turn on'}><i />Follow</button>
    {on && <label title="Seconds to wait before the next goes by itself">delay<input type="number" min={0} step={0.5} value={value!} onChange={(e) => set(Math.max(0, Number(e.target.value) || 0))} onClick={(e) => e.stopPropagation()} />s</label>}
    {on && fromLabel && (toggleFrom ? <button className="link-btn follow-from" onClick={(e) => { e.stopPropagation(); e.preventDefault(); toggleFrom(); }} title="Count the delay from when this starts, or from when it finishes (end of the file, the fade or the track)">{fromLabel}</button> : <small>{fromLabel}</small>)}
  </span>;
}

/** Pop-up on its own (for rows without a Follow, like a Wait, and for cues). */
function PopBtn({ on, toggle }: { on?: boolean; toggle: () => void }) {
  return <button className={'pop-toggle' + (on ? ' on' : '')} onClick={(e) => { e.stopPropagation(); e.preventDefault(); toggle(); }} aria-pressed={!!on} title={on ? 'Pop-up is on: when this finishes, a pop-up says what is next and that it is waiting for GO — click to turn off' : 'Pop-up: when this finishes, pop up what is next and that it is waiting for GO'}><BellRing size={12} />Pop-up</button>;
}
/** A set time of day for a row: the show clock on the right plans it for then, and at that time a pop-up says so. */
function TimeCtl({ value, set }: { value?: string; set: (v: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  if (!value && !open) return <button className="time-toggle" onClick={(e) => { e.stopPropagation(); e.preventDefault(); setOpen(true); }} title="Set a time of day for this — it lines up on the show clock on the right, and a pop-up says when it's time"><Clock size={12} />Time</button>;
  return <span className="time-ctl on" onClick={(e) => { e.stopPropagation(); e.preventDefault(); }}><Clock size={12} />
    <input type="time" value={value || ''} autoFocus={!value} onChange={(e) => set(e.target.value || undefined)} onBlur={() => { if (!value) setOpen(false); }} aria-label="Time of day" />
    {value && <button className="time-clear" onClick={() => { set(undefined); setOpen(false); }} aria-label="Clear the time" title="Clear the time">×</button>}
  </span>;
}

/** Between two things in the running order when the first one follows on: how the hand-over goes, in words. */
function FollowGap({ parts, left, total }: { parts: string[]; left?: number | null; total?: number }) {
  return <div className={'follow-gap' + (left != null ? ' counting' : '')}><i />{parts.map((p, i) => <span key={i}>{p}</span>)}{left != null ? <b className="follow-count">next in {left.toFixed(1)} s</b> : <b>next goes by itself</b>}<i />
    {/* The delay as a red line across the screen, running down to the next one. */}
    {left != null && <em className="follow-red"><u style={{ width: `${Math.max(0, Math.min(1, left / Math.max(0.1, total || left))) * 100}%` }} /></em>}
  </div>;
}

/**
 * The GO panel at the top of the running order: GO, what's running now (filling as it completes) and what's next,
 * with a countdown when it's going to go by itself.
 */
function RoGo({ prod, now, pnow, locked, calls }: { prod: Production; now: number; pnow: number; /** Show mode: the tracker can't be clicked, dragged or scrolled to move the show. */ locked?: boolean; /** The soundboard, along the bottom of the panel. */ calls?: React.ReactNode }) {
  const L = useLumen();
  const ro = L.steps.ro, run = L.cues.run;
  const lx = ro?.lxId != null ? (prod.lx || []).find((x) => x.id === ro.lxId) : undefined;
  const stepWave = useMediaPeaks(lx?.media?.mediaId) || undefined;
  const cue = run ? L.cues.list.find((c) => c.id === run.id) : L.cues.list.find((c) => c.id === L.cues.current);
  const piece = player.track && player.track.id > 0 ? prod.acts.flatMap((a) => a.tracks).find((t) => t.id === player.track!.id) : undefined;
  let label = 'Ready', p = 0, left = '';
  if (lx) { label = stepLabel(L.show, lx); p = ro!.len > 0 ? Math.min(1, (now - ro!.at) / 1000 / ro!.len) : 1; if (ro!.len > 0 && p < 1) { const l = Math.max(0, ro!.len - (now - ro!.at) / 1000); left = lx.kind === 'timer' ? `${mmss(l)} left` : l >= 60 ? mmss(l) : `${l.toFixed(1)} s`; } }
  else if (run && cue && pnow && (pnow - run.at) / 1000 < run.delay + run.fade) { label = `Q${cue.number}${cue.name ? ' ' + cue.name : ''}`; const t = (pnow - run.at) / 1000; p = run.fade > 0 ? Math.max(0, Math.min(1, (t - run.delay) / run.fade)) : 1; left = t < run.delay ? `delay ${(run.delay - t).toFixed(1)} s` : `fade ${Math.max(0, run.fade - (t - run.delay)).toFixed(1)} s`; }
  else if (piece && (player.duration || piece.duration)) { const d = player.duration || piece.duration; label = `${piece.name}${cue ? ` · Q${cue.number}` : ''}`; p = Math.min(1, player.time / d); left = `−${Math.floor((d - player.time) / 60)}:${String(Math.floor((d - player.time) % 60)).padStart(2, '0')}`; }
  else if (cue) { label = `Q${cue.number}${cue.name ? ' ' + cue.name : ''}`; p = 1; }
  // Countdown to an automatic GO: a step's or piece's follow, or a cue's auto-follow.
  let cd: number | null = null, cdLen = 1;
  if (ro?.nextAt) { cd = Math.max(0, (ro.nextAt - now) / 1000); cdLen = ro.nextLen; }
  else if (run?.follow != null && run.nextId != null && pnow) { const end = run.due; cd = Math.max(0, end - (pnow - run.at) / 1000); cdLen = Math.max(0.1, run.follow); if ((pnow - run.at) / 1000 < run.due - run.follow) cd = null; }
  // Whatever is still playing stays on the timeline (an audio step keeps playing while later lines run), so the
  // timeline can show two or three things at once: the track, what's running now, and what's coming and when.
  const media = !!player.media && !!player.track && (player.playing || player.track.id > 0 || (lx != null && player.track.id === -lx.id));
  const playingStep = player.track && player.track.id < 0 ? (prod.lx || []).find((x) => x.id === -player.track!.id) : undefined;
  const otherMedia = media && player.playing && playingStep && playingStep.id !== lx?.id;
  // Sound clips playing alongside in players of their own: named on the tracker with the time each has left.
  const sideKey = useSyncExternalStore(side.subscribe, () => side.key, () => '');
  const alongside = (sideKey ? sideKey.split(',').map(Number) : []).flatMap((id) => { const x = (prod.lx || []).find((s) => s.id === id), P = side.get(id); return x && P ? [`♪ ${x.note || x.media?.name || 'Audio'} · ${Math.max(0, Math.round(Math.min(P.end, P.duration || 0) - P.time))} s left`] : []; });
  const total = media ? player.duration || player.track!.duration || 0 : 0;
  const tp = media && total ? Math.min(1, player.time / total) : p;
  const tr = player.track;
  const wv = media ? waveD(tr && tr.id > 0 ? tr.peaks : stepWave, 500) : '';
  const nx = L.steps.next();
  // What will go by itself from here (and what's running over the track), as the tracker shows it.
  const firstStart = ro?.nextAt ?? (run?.follow != null && run.nextId != null && pnow ? now + Math.max(0, run.due - (pnow - run.at) / 1000) * 1000 : null);
  const chain = projectChain(L.show, prod, L.steps.lines, L.steps.pos, L.steps.paused ? null : firstStart, lx && !(playingStep && playingStep.id === lx.id) && ro ? { lx, at: ro.at, len: ro.len } : null);
  const upcoming = L.steps.lines.slice(L.steps.pos + 1, L.steps.pos + 6).map((ln) => ln.kind === 'step' ? stepLabel(L.show, ln.lx) : ln.kind === 'cue' ? `Q${ln.cue.number}${ln.cue.name ? ' ' + ln.cue.name : ''}` : ln.track.name);
  // Skipping on the tracker, across the whole show: click to go to that moment; grab and drag (or scroll / swipe
  // sideways) to slide the show past the playhead — what has run, what's running and what will follow on — and let go
  // to land there. The line that should be live at that moment is worked out from every delay, wait, fade and file
  // length, and the show carries on from there (see seekShow).
  const shift = useRef(0);
  const [preview, setPreview] = useState<{ off: number; label: string } | null>(null);
  const landing = (off: number) => { const at = Date.now() + off * 1000; const tl = L.steps.timeline(); const e = [...tl].reverse().find((x) => x.start <= at) ?? tl[0]; return e ? `${e.label}${at - e.start > 500 ? ` · ${((at - e.start) / 1000).toFixed(1)} s in` : ''}` : 'Nothing there'; };
  const commit = (off: number) => { shift.current = 0; setPreview(null); if (Math.abs(off) > 0.05) L.steps.seekShow(Date.now() + off * 1000); };
  const canSkip = !locked && (L.steps.pos >= 0 || chain.length > 0);
  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canSkip) return; const el = e.currentTarget;
    try { el.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ }
    const r = el.getBoundingClientRect(), x0 = e.clientX;
    let dragged = false;
    const move = (m: PointerEvent) => { const dx = m.clientX - x0; if (!dragged && Math.abs(dx) < 4) return; dragged = true; el.classList.add('dragging'); shift.current = -(dx / r.width) * STAGE_WIN; setPreview({ off: shift.current, label: landing(shift.current) }); };
    const up = (m: PointerEvent) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.classList.remove('dragging');
      commit(dragged ? shift.current : ((m.clientX - r.left) / r.width) * STAGE_WIN - STAGE_WIN / 2);
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  useEffect(() => { for (const l of L.steps.lines) if (l.kind === 'step' && l.lx.media && (l.lx.kind === 'audio' || l.lx.kind === 'video')) ensurePeaks(l.lx.media.mediaId); }, [L.steps.lines]);
  const stageRef = useRef<HTMLDivElement>(null);
  const wheelInfo = useRef({ can: false, landing, commit });
  useEffect(() => { wheelInfo.current = { can: canSkip, landing, commit }; });
  useEffect(() => {
    const el = stageRef.current; if (!el) return;
    let idle = 0;
    const wheel = (e: WheelEvent) => {
      const W = wheelInfo.current; if (!W.can) return;
      e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      shift.current += (d / Math.max(1, el.clientWidth)) * STAGE_WIN;
      setPreview({ off: shift.current, label: W.landing(shift.current) });
      window.clearTimeout(idle); idle = window.setTimeout(() => wheelInfo.current.commit(shift.current), 450);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { el.removeEventListener('wheel', wheel); window.clearTimeout(idle); };
  }, []);
  return <div className="ro-go">
    <button className="ro-go-btn" onClick={L.cues.go} title="GO (Space)">GO</button>
    <div ref={stageRef} className={'ro-stage' + (canSkip ? ' can' : '') + (preview ? ' previewing' : '') + (wv ? ' has-wave' : '') + (cd != null ? ' counting' : '') + (otherMedia ? ' two' : '')} onPointerDown={scrub} title={canSkip ? 'Click to go to that moment · drag, scroll or swipe to slide back and forth through the whole show, then let go — the right line goes live, part-way in, with every delay, wait and fade counted' : locked ? LOCKED_TIP : undefined}>
      {/* Always the tracker (as on the iPad): the time frame, the playhead in the middle, and whatever is playing or coming. */}
      <StageCanvas track={media && tr && tr.id > 0 ? tr : null} wave={media ? (tr && tr.id > 0 ? tr.peaks || null : stepWave || null) : null} total={media ? total : 0} dim={!!otherMedia} cues={L.cues.list} chain={chain} paused={L.steps.paused}  shift={shift} timeline={L.steps.timeline} stepK={playingStep ? L.steps.lines.findIndex((l) => l.kind === 'step' && l.lx.id === playingStep.id) : null} />
      {preview && <div className="ro-stage-preview"><b>{preview.off < 0 ? '−' : '+'}{Math.abs(preview.off).toFixed(1)} s</b><span>Let go to go to: {preview.label}</span></div>}
      {!(media && total > 0) && !chain.length && upcoming.length ? <div className="ro-ticker" key={'t' + L.steps.pos}><span>{upcoming.map((u, i) => <em key={i}>{i === 0 ? 'Next' : 'Then'}: {u}</em>)}</span></div> : null}
      {!media && !chain.length && <i className="ro-stage-fill" style={{ width: `${tp * 100}%` }} />}
      <div className="ro-stage-now" key={'now' + L.steps.pos}><small>{L.steps.paused ? 'PAUSED' : 'NOW'}</small><strong>{L.steps.pos >= 0 ? <span className="ro-stage-q">Q{L.steps.pos + 1}</span> : null}{label}</strong><em>{left}</em></div>
      {(otherMedia || alongside.length > 0) && <span className="ro-stage-also">{otherMedia ? `♪ ${playingStep!.note || playingStep!.media?.name || 'Audio'} · still playing · ${player.loop ? 'looping' : `${Math.max(0, Math.round((player.duration || 0) - player.time))} s left`}` : ''}{otherMedia && alongside.length ? '   ' : ''}{alongside.join('   ')}</span>}
      <div className="ro-stage-next"><small>STANDING BY</small><b>{nx.n != null ? <span className="ro-stage-q">Q{nx.n}</span> : null}{nx.label}</b><em>{cd != null ? `in ${cd.toFixed(1)} s` : 'on GO'}</em></div>
      {cd != null && <i className="ro-stage-count" style={{ width: `${Math.max(0, Math.min(1, cd / cdLen)) * 100}%` }} />}
    </div>
    <div className="ro-transport">
      <button className={'ro-top-btn' + (L.steps.paused ? ' on' : '')} onClick={L.steps.pause} title="Pause everything moving by itself (P) — press again to carry on">{L.steps.paused ? <Play size={15} /> : <Pause size={15} />}{L.steps.paused ? 'Resume' : 'Pause'}</button>
      <button className="ro-top-btn esc" onClick={L.steps.escape} title="Panic: stop the cues and the sound and release the lights over 5 s — press again to make it 1 s. No blackout (Esc)"><Square size={14} />Panic</button>
      <button className="ro-top-btn clear" onClick={L.steps.clear} title="Clear: saves a backup of the show, then resets what has run (back to the top) and deselects everything. The lights stay as they are"><Eraser size={14} />Clear</button>
    </div>
    {calls}
  </div>;
}
const followParts = (show: import('./types').ShowState, x: LxChange | Track): string[] | null => {
  if ('events' in x) return x.autoNext != null ? [x.autoNextStart ? 'from the start' : 'track ends', `${x.autoNext} s delay`] : null;
  if (x.kind === 'break') return null;
  if (x.kind === 'wait') return [`${x.wait ?? 10} s wait`];
  if (x.kind === 'timer') return x.follow != null ? [x.followEnd === false ? 'from when it starts' : 'when the timer ends', `${x.follow} s delay`] : null;
  if (x.follow == null) return null;
  const media = x.kind === 'audio' || x.kind === 'video';
  const fade = x.kind === 'house' ? x.fade ?? show.house?.presets?.find((p) => p.id === x.preset)?.fade : undefined;
  return [...(followsFromStart(x) ? [`from when it starts`] : media ? [`${x.kind} ends`] : fade ? [`${fade} s fade`] : []), `${x.follow} s delay`];
};

export const DEFAULT_CHECKLIST = ['Rig powered up and focus checked?', 'Sound check done and levels set?', 'Comms (cans) working with stage management?', 'Pyro / SFX area clear and safety briefing done?', 'House lights at pre-show?', 'Stage manager ready — clear to run?'];
export const checklistDone = (p: Production) => !(p.checklist || []).some((c) => !c.done);
/**
 * The pre-show checklist, above Pre-show: questions to tick before the show runs. Until every one is ticked the
 * running order below is dimmed and the first GO won't start the show.
 */
function Checklist({ prod, edit, compact }: { prod: Production; edit: (fn: (p: Production) => Production) => void; compact?: boolean }) {
  const list = prod.checklist || [];
  const [adding, setAdding] = useState('');
  const set = (fn: (l: import('./types').CheckItem[]) => import('./types').CheckItem[]) => edit((p) => ({ ...p, checklist: fn(p.checklist || []) }));
  const nextId = () => Math.max(0, ...list.map((c) => c.id)) + 1;
  const n = list.filter((c) => c.done).length, done = n === list.length;
  if (!list.length) return <div className={'checklist empty' + (compact ? ' compact' : '')}>
    <div className="checklist-head"><ClipboardCheck size={compact ? 12 : 14} /><b>Checklist</b>{!compact && <small>Questions to tick before the show can run</small>}</div>
    <button className="link-btn" onClick={() => set(() => DEFAULT_CHECKLIST.map((text, i) => ({ id: i + 1, text })))}>Start with the usual questions</button>
  </div>;
  return <div className={'checklist' + (done ? ' done' : '') + (compact ? ' compact' : '')}>
    <div className="checklist-head"><ClipboardCheck size={compact ? 12 : 14} /><b>Checklist</b><em>{n}/{list.length}</em>
      {done ? <span className="checklist-ok">Ready to run the show</span> : !compact && <small>Tick every question to unlock the show</small>}
      <span className="checklist-tools">{n > 0 && <button className="link-btn" onClick={() => set((l) => l.map((c) => ({ ...c, done: false })))} title="Untick everything (for the next show)">Reset</button>}</span>
    </div>
    {list.map((c) => <label key={c.id} className={'check-item' + (c.done ? ' on' : '')}>
      <input type="checkbox" checked={!!c.done} onChange={(e) => set((l) => l.map((x) => (x.id === c.id ? { ...x, done: e.target.checked } : x)))} />
      {compact ? <span>{c.text}</span> : <input className="check-text" value={c.text} onChange={(e) => set((l) => l.map((x) => (x.id === c.id ? { ...x, text: e.target.value } : x)))} aria-label="Question" />}
      <button className="lx-del" onClick={(e) => { e.preventDefault(); set((l) => l.filter((x) => x.id !== c.id)); }} title="Remove this question" aria-label="Remove this question"><Trash2 size={10} /></button>
    </label>)}
    {!compact && <form className="check-add" onSubmit={(e) => { e.preventDefault(); if (!adding.trim()) return; set((l) => [...l, { id: nextId(), text: adding.trim() }]); setAdding(''); }}>
      <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Add a question (e.g. Fog machine filled?)" /><button type="submit" className="mini-btn check-add-btn"><Plus size={13} />Add</button>
    </form>}
  </div>;
}

/** Animate a strip's zoom (z) and left edge (s) for 600 ms whenever its mode changes; otherwise follow the target. */
function useZoomTween(z: number, s: number, mode: string) {
  const [v, setV] = useState({ z, s });
  const cur = useRef({ z, s }), lastMode = useRef(mode), until = useRef(0), from = useRef({ z, s, t: 0 });
  useEffect(() => {
    if (lastMode.current !== mode) { lastMode.current = mode; from.current = { ...cur.current, t: performance.now() }; until.current = from.current.t + 600; }
    let raf = 0;
    const step = (now: number) => {
      const k = until.current > now ? 1 - (until.current - now) / 600 : 1, e = 1 - (1 - k) ** 3;
      const next = k >= 1 ? { z, s } : { z: from.current.z + (z - from.current.z) * e, s: from.current.s + (s - from.current.s) * e };
      cur.current = next; setV(next);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [z, s, mode]);
  return v;
}

/** Waveforms of running-order audio / video, worked out once per file. */
let stepPeakQueue: Promise<unknown> = Promise.resolve();
/** Work out a step file's waveform in the background (once), so the tracker can show it even before its strip is seen. */
function ensurePeaks(id: string) {
  if (stepPeaks.has(id)) return;
  stepPeaks.set(id, null);
  stepPeakQueue = stepPeakQueue.then(async () => {
    try { const b = await getMedia(id); if (!b) return; const ctx = new AudioContext(); const buf = await ctx.decodeAudioData(await b.arrayBuffer()); void ctx.close(); stepPeaks.set(id, peaksOf(buf)); } catch { /* no sound to show */ }
  });
}
function useMediaPeaks(id?: string) {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!id || stepPeaks.has(id)) return;
    let live = true; stepPeaks.set(id, null);
    stepPeakQueue = stepPeakQueue.then(async () => {
      try { const b = await getMedia(id); if (!b) return; const ctx = new AudioContext(); const buf = await ctx.decodeAudioData(await b.arrayBuffer()); void ctx.close(); stepPeaks.set(id, peaksOf(buf)); } catch { /* no audio in it */ }
      if (live) bump((n) => n + 1);
    });
    return () => { live = false; };
  }, [id]);
  return id ? stepPeaks.get(id) || null : null;
}
/** An audio / video step as a timeline: its waveform, and the playhead while it plays. */
function StepStrip({ lx }: { lx: LxChange }) {
  const hw = useWave(lx.media?.mediaId);
  const peaks = useMediaPeaks(hw ? undefined : lx.media?.mediaId);
  const pt = useSyncExternalStore(subscribeSteps, () => { const P = stepPlayer(lx.id); return P ? Math.round(P.time * 10) / 10 : -1; }, () => -1);
  const dur = lx.media?.duration || 0;
  const N = 300, bars = hw ? waveBars(hw, N) : peaks?.length ? Array.from({ length: N }, (_, i) => { const a = Math.floor((i / N) * peaks.length), b = Math.max(a + 1, Math.floor(((i + 1) / N) * peaks.length)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, peaks[k] || 0); return m; }) : [];
  const wave = bars.length ? 'M0 10 ' + bars.map((h, i) => `L${(i / N) * 1000} ${10 - h * 9.5}`).join(' ') + ' L1000 10 ' + [...bars].reverse().map((h, i) => `L${((N - 1 - i) / N) * 1000} ${10 + h * 9.5}`).join(' ') + ' Z' : '';
  return <span className="step-strip">
    {wave ? <svg className="ps-wave" viewBox="0 0 1000 20" preserveAspectRatio="none" aria-hidden="true"><path d={wave} /></svg> : <i className="step-strip-flat" />}
    {pt >= 0 && dur > 0 && <><i className="step-strip-done" style={{ width: `${Math.min(100, (pt / dur) * 100)}%` }} /><i className="ps-head" style={{ left: `${Math.min(100, (pt / dur) * 100)}%` }} /></>}
    {dur > 0 && <em className="ps-time">{pt >= 0 ? `${Math.floor(pt / 60)}:${String(Math.floor(pt % 60)).padStart(2, '0')} / ` : ''}{Math.floor(dur / 60)}:{String(Math.round(dur % 60)).padStart(2, '0')}</em>}
  </span>;
}

/** A waveform as an SVG path (0..1000 wide, 0..20 high). */
function waveD(peaks?: number[] | null, N = 300) {
  if (!peaks?.length) return '';
  const bars = Array.from({ length: N }, (_, i) => { const a = Math.floor((i / N) * peaks.length), b = Math.max(a + 1, Math.floor(((i + 1) / N) * peaks.length)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, peaks[k] || 0); return m; });
  return 'M0 10 ' + bars.map((h, i) => `L${(i / N) * 1000} ${10 - h * 9.5}`).join(' ') + ' L1000 10 ' + [...bars].reverse().map((h, i) => `L${((N - 1 - i) / N) * 1000} ${10 + h * 9.5}`).join(' ') + ' Z';
}

/** The GO panel's tracker: drawn every frame from the player, with the playhead always in the middle. */
const STAGE_WIN = 30;
function StageCanvas({ track, wave, total, dim, cues, chain, paused, shift, timeline, stepK }: { track: Track | null; wave: number[] | null; total: number; dim: boolean; cues: Cue[]; chain: ProjItem[]; paused: boolean; shift?: React.MutableRefObject<number>; timeline?: () => ProjItem[]; stepK?: number | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const props = useRef({ track, wave, total, dim, cues, chain, paused, shift, timeline, stepK });
  useEffect(() => { props.current = { track, wave, total, dim, cues, chain, paused, shift, timeline, stepK }; });
  const frozen = useRef(0);
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const c = ref.current, P = props.current; if (!c) return;
      const evs: StageEvent[] = (P.track?.events || []).map((e) => {
        if (e.kind === 'cue') { const q = P.cues.find((x) => x.id === e.ref); return { kind: 'cue', t: e.time, label: q ? `Q${q.number}` : 'Q', delay: q?.delay || 0, fade: q?.fade || 0 }; }
        return { kind: e.kind, t: e.time, dur: e.duration || (e.kind === 'fxStop' ? 4 : 0), fi: e.kind === 'pyro' ? 0 : e.fadeIn ?? (e.kind === 'blackout' ? 2 : 0), fo: e.kind === 'pyro' ? 0 : e.fadeOut ?? (e.kind === 'blackout' ? 2 : 0), on: e.on };
      });
      const wv = P.wave?.length ? Array.from({ length: 600 }, (_, i) => { const a = Math.floor((i / 600) * P.wave!.length), b = Math.max(a + 1, Math.floor(((i + 1) / 600) * P.wave!.length)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, P.wave![k] || 0); return Math.round(m * 99); }) : null;
      // Paused: everything on the tracker holds still.
      if (P.paused) { if (!frozen.current) frozen.current = Date.now(); } else frozen.current = 0;
      const nowMs = frozen.current || Date.now();
      // Sliding back and forth (dragging the tracker): the whole show slides past — what has run, what's running
      // (the track) and everything that follows on — so you can see where you'll land.
      const sh = P.shift?.current || 0;
      // Always the whole show around the playhead: what has run (faded, so the previous track is still there to see),
      // what's running and what follows on. The playing track itself is drawn as the track, not again as an item.
      const items = P.timeline ? P.timeline().filter((it) => !(P.track && it.trackId === P.track.id) && !(P.total > 0 && P.stepK != null && it.k === P.stepK)) : P.chain;
      const hiId = P.track ? (P.track.audio || P.track.video)?.mediaId : null;
      drawStage(c, { t: P.total > 0 ? player.time + sh : null, dur: P.total, wave: wv, hi: waveNow(hiId), events: evs, dim: P.dim, trimStart: P.track?.trimStart, trimEnd: P.track?.trimEnd, win: STAGE_WIN,
        items: items.map((it) => ({ ...it, dt: (it.start - nowMs) / 1000 - sh })) });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="ro-stage-canvas" />;
}

const GAP = { pre: { name: 'Pre-show', icon: Sunrise, hint: 'Before the first act' }, interval: { name: 'Interval', icon: Timer, hint: 'Between the acts' }, post: { name: 'Post-show', icon: Moon, hint: 'After the last act' } } as const;
/** A gap in the running order outside the acts — pre-show, an interval, post-show — holding house lights, audio and video steps. */
function Gap({ kind, steps, render, renderAll, drop, dragging, compact, timer, slot, dzId, onMenu }: { onMenu?: (e: React.MouseEvent) => void; dzId?: number; slot?: React.ReactNode; kind: keyof typeof GAP; steps: LxChange[]; render: (x: LxChange) => React.ReactNode; /** Draw the whole list at once (so steps that go together can share a row). */ renderAll?: (list: LxChange[]) => React.ReactNode; drop?: { active: boolean; onDragOver: (e: React.DragEvent) => void; onDrop: (e: React.DragEvent) => void }; dragging?: boolean; compact?: boolean; timer?: React.ReactNode }) {
  const g = GAP[kind], Icon = g.icon;
  return <div onContextMenu={onMenu} data-dz={dzId != null ? `gap:${dzId}` : undefined} className={'ro-gap gap-' + kind + (compact ? ' compact' : '') + (drop?.active ? ' lx-drop' : '') + (dragging ? ' dragging' : '') + (steps.length ? '' : ' empty')} onDragOver={drop?.onDragOver} onDrop={drop?.onDrop}>
    <div className="ro-gap-head"><Icon size={compact ? 12 : 14} /><b>{g.name}</b>{!compact && <small>{g.hint}</small>}{timer}</div>
    {renderAll ? renderAll(steps) : steps.map(render)}
    {slot}
    {!steps.length && dragging && !slot && <p className="ro-gap-hint">Drop here</p>}
  </div>;
}

/** Interval timer: set how long it should be, start it, and it counts down (and then up, in red, once it's over). */
function IntervalTimer({ iv, set, compact }: { iv?: Interval; set: (p: Partial<Interval>) => void; compact?: boolean }) {
  const mins = iv?.mins ?? 20, started = iv?.startedAt ?? null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (started == null) return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [started]);
  const left = started != null ? mins * 60 - Math.max(0, now - started) / 1000 : mins * 60;
  const over = left < 0;
  return <span className={'iv-timer' + (started != null ? ' running' : '') + (over ? ' over' : '')} onClick={(e) => e.stopPropagation()}>
    {started == null
      ? <label title="How long the interval is"><input type="number" min={1} max={180} value={mins} onChange={(e) => set({ mins: Math.max(1, Math.min(180, Number(e.target.value) || 20)) })} aria-label="Interval length in minutes" />min</label>
      : <b title={over ? 'Over time' : 'Time left'}>{over ? '+' : ''}{clock(Math.abs(left))}</b>}
    {started == null
      ? <button className="mini-btn" onClick={() => { setNow(Date.now()); set({ startedAt: Date.now() }); }} title="Start timing the interval"><Play size={11} />{!compact && 'Start'}</button>
      : <button className="mini-btn" onClick={() => set({ startedAt: null })} title="Stop and reset the timer"><Square size={10} />{!compact && 'Reset'}</button>}
  </span>;
}

const clock = (s: number) => { const t = Math.max(0, Math.floor(s)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return `${h ? h + ':' : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(x).padStart(2, '0')}`; };
/** Show time since the first GO, and where the loaded piece's track is (with time left). Click the show time to reset it. */
export function ShowClock() {
  const L = useLumen();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const start = L.showClock.start;
  // A running interval timer shows here too, so it can be watched from any screen.
  const prod = activeProduction(L.show);
  const ivEntry = Object.entries(prod?.intervals || {}).find(([, v]) => v.startedAt != null);
  const ivLeft = ivEntry ? ivEntry[1].mins * 60 - (now - ivEntry[1].startedAt!) / 1000 : 0;
  const dur = player.media ? player.duration : 0;
  return (
    <div className="show-clock">
      <button onClick={() => { if (start && window.confirm('Reset the show clock?')) L.showClock.reset(); }} title={start ? 'Show time since the first GO — click to reset' : 'Starts at the first GO'}>
        <em>SHOW</em><b>{start ? clock((now - start) / 1000) : '–:––'}</b>
      </button>
      {ivEntry && <span className={'show-clock-iv' + (ivLeft < 0 ? ' over' : '')} title={ivLeft < 0 ? 'The interval is over time' : 'Interval time left'}><em>INTERVAL</em><b>{ivLeft < 0 ? '+' : ''}{clock(Math.abs(ivLeft))}</b></span>}
      <span title="The loaded piece's track"><em>PIECE</em><b>{dur ? clock(player.time) : '–:––'}</b>{dur ? <small>−{clock(dur - player.time)}</small> : null}</span>
    </div>
  );
}

/** Re-render about 20 times a second while something is counting down. */
function useTicker(active: boolean, since: number) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(performance.now()), 50);
    return () => clearInterval(t);
  }, [active, since]);
  return Math.max(now, since);
}

/** GO / BACK block for the Control screen: live and next cue, the fade as it runs, and a countdown to auto-follows. */
/** The show clock, small, on the status line above GO (click to reset). */
function ShowTime() {
  const L = useLumen();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  const start = L.showClock.start;
  return <small className="cl-show" role="button" tabIndex={0} title={start ? 'Show time since the first GO — click to reset' : 'Show time starts at the first GO'} onClick={() => { if (start && window.confirm('Reset the show clock?')) L.showClock.reset(); }}>SHOW {start ? clock((now - start) / 1000) : '–:––'}</small>;
}

export function CueGo() {
  const L = useLumen();
  const { list, current, run } = L.cues;
  const i = list.findIndex((c) => c.id === current);
  const cur = list[i], next = list[i + 1];
  const busy = !!run && run.id === current;
  const now = useTicker(busy, run?.at ?? 0);
  const t = busy ? (now - run!.at) / 1000 : 0;
  const inDelay = busy && t < run!.delay;
  const fadeT = busy ? Math.max(0, t - run!.delay) : 0;
  const fadeP = busy ? (run!.fade > 0 ? Math.min(1, fadeT / run!.fade) : 1) : cur ? 1 : 0;
  const followLeft = busy && run!.follow != null ? run!.due - t : null;
  const status = !cur ? 'Ready' : inDelay ? `Delay ${(run!.delay - t).toFixed(1)} s` : fadeP < 1 ? `Fading ${fadeT.toFixed(1)} / ${run!.fade.toFixed(1)} s` : 'Complete';
  return (
    <div className={'cue-go' + (fadeP < 1 ? ' fading' : '') + (next ? ' ready' : '')} onContextMenu={(e) => L.openMenu(e, 'Playback', goMenu(L))}>
      <div className="cue-lines">
        <span className="cl-live"><em>Live</em><b>{cur ? cueLabel(cur, L.show) : '—'}</b></span>
        <div className="cue-progress" aria-label={status}><i style={{ width: `${fadeP * 100}%` }} /></div>
        <span className="cl-status"><small>{status}</small>{followLeft != null && followLeft > 0 ? <small className="follow">Next in {followLeft.toFixed(1)} s</small> : <ShowTime />}</span>
        <span className="cl-next"><em>Next</em>{list.length ? (next ? <>{cueLabel(next, L.show)}<small> · {next.delay ? `${next.delay}s delay · ` : ''}{next.fade}s fade{next.follow != null ? ' · auto' : ''}</small></> : 'End of the list') : 'Record cues on the Shows screen'}</span>
      </div>
      <div className="cue-buttons">
        <button className="back-btn" onClick={L.cues.back} title="Back (⇧ Space)"><SkipBack size={16} /><span>Back</span></button>
        <button className="go-btn" onClick={L.cues.go} disabled={!next} title="GO (space)">
          <span className="go-fill" style={{ width: `${fadeP < 1 ? fadeP * 100 : 0}%` }} />
          <span className="go-label">GO</span>
          {followLeft != null && followLeft > 0 && <small className="go-count">{followLeft.toFixed(1)}</small>}
        </button>
      </div>
    </div>
  );
}

/**
 * Next to GO on Control: the five cues around where the show is — the one before, the live one and the next
 * three (or the first five before anything has run). Tap one to jump straight to it.
 */
export function CueStack() {
  const L = useLumen();
  const { list, current } = L.cues;
  const i = list.findIndex((c) => c.id === current);
  const start = list.length <= 5 ? 0 : Math.max(0, Math.min(i - 1, list.length - 5));
  const rows = list.slice(start, start + 5);
  return (
    <div className="cue-stack" aria-label="Cue stack">
      <div className="cs-head"><strong>Cues</strong><small>{list.length ? `${i >= 0 ? i + 1 : 0}/${list.length}` : ''}</small>{L.show.cueMode === 'tracking' && <span className="cs-track" title="Tracking mode: cues hold only what changed">TRACK</span>}<button className="cs-rec" title="Record a cue (Q)" onClick={() => L.cues.record()}>+ Record</button>{L.cues.current != null && <button className="cs-rec" title="Update the live cue with what you've changed (⇧Q)" onClick={L.updateLive}>Update</button>}{list.length > 0 && <button className="cs-clear" title="Delete every cue in this show" aria-label="Delete all cues" onClick={() => { if (window.confirm(`Delete all ${list.length} cues in this show? The lights let go of the last cue. You can Undo.`)) L.cues.clearAll(); }}><Trash2 size={12} /></button>}</div>
      {rows.length ? <ol className="cs-list">
        {rows.map((c) => {
          const k = list.indexOf(c);
          const state = i < 0 ? (k === 0 ? 'next' : '') : k < i ? 'past' : k === i ? 'live' : k === i + 1 ? 'next' : '';
          const song = c.trackId != null ? findTrack(L.show, c.trackId) : null;
          return (
            <li key={c.id}>
              <button className={'cs-row ' + state} onClick={() => L.cues.goTo(c.id)} onContextMenu={(e) => L.openMenu(e, cueLabel(c, L.show), cueMenu(L, c))} title={`Go to ${cueLabel(c, L.show)}${c.note ? ` — note: ${c.note}` : ''}`}>
                <b>Q{c.number}</b>
                <span>{c.name || song?.name || 'Cue'}{c.name && song ? <small> · {song.name}</small> : null}</span>
                {c.note && <i className="cs-note" aria-label={`Note: ${c.note}`}>✎</i>}
                <small className="cs-time">{c.delay ? `${c.delay}+` : ''}{c.fade}s{c.follow != null ? ' ↻' : ''}</small>
                {state === 'live' && <em>LIVE</em>}{state === 'next' && <em>NEXT</em>}
              </button>
            </li>
          );
        })}
      </ol> : <p className="muted-note">Recorded cues show here.</p>}
    </div>
  );
}

/**
 * A step in the running order between pieces: a house lights change (a preset and its fade, by itself with the next
 * piece's first cue or as its own GO), an audio playback, or a video on the video wall. ▶ runs it now.
 */
/** The last running-order step copied (right-click → Copy). */
let stepClip: LxChange | null = null;

function LxRow({ lx, prod, edit, remove, choose, compact, dragging, onDragStart, onDragEnd, onNudge, dropProps, onPointerDown, progress, nextAuto, big, preload, showMode }: { showMode?: boolean; preload?: React.CSSProperties; big?: boolean; nextAuto?: boolean; progress?: number; onPointerDown?: (e: React.PointerEvent) => void; dropProps?: { onDragOver: (e: React.DragEvent) => void; onDrop: (e: React.DragEvent) => void }; lx: LxChange; prod: Production; edit: (id: number, p: Partial<LxChange>) => void; remove: (id: number) => void; choose: (x: LxChange) => void; compact?: boolean; dragging?: boolean; onDragStart?: () => void; onDragEnd?: () => void; onNudge?: (d: -1 | 1) => void }) {
  const L = useLumen();
  // Rename a step in place (double-click its name, or Rename in its menu). The name is the step's note.
  const [renaming, setRenaming] = useState(false);
  const [trimming, setTrimming] = useState(false);
  const trimItem = trimming ? mediaItems(L.show).find((i) => i.lxId === lx.id) : undefined;
  const fileName = lx.media?.name.replace(/\.[^.]+$/, '') || '';
  const nameField = (cls = '') => <input autoFocus className={'lx-rename ' + cls} defaultValue={lx.note || fileName} placeholder={fileName || 'Name'}
    onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onFocus={(e) => e.currentTarget.select()}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = lx.note || fileName; setRenaming(false); } }}
    onBlur={(e) => { const v = e.currentTarget.value.trim(); if (renaming) edit(lx.id, { note: v && v !== fileName ? v : undefined }); setRenaming(false); }} />;
  // Work out the step's waveform again from its file (and save it).
  const refreshWave = () => { const id = lx.media?.mediaId; if (!id) return; stepPeaks.delete(id); void makeWaveform(id).then((ok) => L.notify(ok ? `Waveform refreshed for ${lx.note || fileName}` : `Couldn't read the sound in ${lx.media?.name}`)); };
  // Right-click a step: run it, change it, move it, duplicate / copy / paste, delete.
  const stepMenu = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    const place = (copy: LxChange) => L.setShow((s0) => mapProduction(s0, prod.id, (p) => { const list = [...(p.lx || [])], i = list.findIndex((x) => x.id === lx.id); list.splice(i + 1, 0, { ...JSON.parse(JSON.stringify(copy)) as LxChange, id: Date.now(), actId: lx.actId, after: lx.after }); return { ...p, lx: list }; }));
    const name = stepLabel(L.show, lx);
    L.openMenu(e, name, [
      L.steps.playing === lx.id || L.steps.alongside.includes(lx.id) ? { label: 'Stop', run: () => L.steps.stop(lx.id) } : { label: 'Run now', run: () => L.steps.run(lx) },
      ...(lx.kind !== 'fade' && lx.kind !== 'spotify' ? [{ label: lx.kind === 'house' ? 'Add a note…' : 'Rename…', run: () => setRenaming(true) }] : []),
      ...(lx.kind === 'audio' || lx.kind === 'video' ? [{ label: lx.media ? 'Change the file…' : 'Choose the file…', run: () => choose?.(lx) }] : []),
      ...((lx.kind === 'audio' || lx.kind === 'video') && lx.media ? [{ label: 'Refresh the waveform', run: refreshWave }] : []),
      ...(lx.kind === 'house' ? (L.show.house?.presets || []).slice(0, 8).map((p) => ({ label: `${p.id === lx.preset ? '✓ ' : ''}Go to ${p.name}`, run: () => edit(lx.id, { preset: p.id }) })) : []),
      ...(onNudge ? ['sep' as const, { label: 'Move up', run: () => onNudge(-1) }, { label: 'Move down', run: () => onNudge(1) }] : []),
      'sep',
      { label: 'Duplicate', run: () => place(lx) },
      { label: 'Copy', run: () => { stepClip = JSON.parse(JSON.stringify(lx)) as LxChange; L.notify(`Copied ${name} — right-click another step and Paste after`); } },
      { label: stepClip ? `Paste ${stepLabel(L.show, stepClip)} after this` : 'Paste', disabled: !stepClip, run: () => stepClip && place(stepClip) },
      'sep',
      { label: 'Delete', danger: true, run: () => remove(lx.id) },
    ]);
  };
  const presets = L.show.house?.presets || [];
  const preset = presets.find((p) => p.id === lx.preset);
  const nextId = lxNextPiece(prod, lx);
  const next = nextId != null ? prod.acts.flatMap((a) => a.tracks).find((t) => t.id === nextId) : null;
  const playing = L.steps.playing === lx.id || L.steps.alongside.includes(lx.id);
  const lineNo = L.steps.lines.find((l) => l.kind === 'step' && l.lx.id === lx.id)?.n;
  const Icon = lx.kind === 'audio' ? Music : lx.kind === 'video' ? Video : lx.kind === 'wait' ? Hourglass : lx.kind === 'timer' ? AlarmClock : lx.kind === 'spotify' ? Disc3 : lx.kind === 'fade' ? TrendingDown : lx.kind === 'mixer' ? SlidersVertical : LampCeiling;
  const tag = lx.kind === 'audio' ? 'AUDIO' : lx.kind === 'video' ? 'VIDEO' : lx.kind === 'wait' ? 'WAIT' : lx.kind === 'timer' ? 'TIMER' : lx.kind === 'spotify' ? 'SPOTIFY' : lx.kind === 'fade' ? 'FADE' : lx.kind === 'mixer' ? 'MIXER' : 'HOUSE';
  const what = lx.kind === 'mixer' ? stepLabel(L.show, lx).replace(/^Mixer · /, '') : lx.kind === 'fade' ? fadeWords(L.steps.lines, L.show, lx) : lx.kind === 'spotify' ? stepLabel(L.show, lx).replace(/^Spotify · /, '') : lx.kind === 'timer' ? (lx.note || `Timer ${lx.timerUntil ? `until ${lx.timerUntil}` : mmss(lx.timer ?? 300)}`) : lx.kind === 'wait' ? (lx.note || 'Wait') : lx.kind === 'house' ? `House → ${preset?.name || 'choose…'}` : lx.media ? (lx.note || lx.media.name) : `Choose ${lx.kind === 'audio' ? 'audio' : 'a video'}…`;
  // 'auto' only when it really goes with the next piece's first cue (nothing after it that needs a GO).
  const go = lx.kind === 'house' && lx.auto && nextId != null && lxAutoHouse(prod, nextId).some((x) => x.id === lx.id) ? 'auto' : 'GO';
  const media = lx.kind === 'audio' || lx.kind === 'video';
  // A timer that's running counts down on its own row.
  const timerLeft = lx.kind === 'timer' && progress != null && progress < 1 ? (L.steps.ro?.lxId === lx.id ? L.steps.ro.len : timerSecs(lx)) * (1 - progress) : null;
  /** Follow: the next step or cue goes by itself this long after this one (empty = waits for GO). */
  const followIn = (cls: string) => lx.kind === 'wait'
    ? <label className={cls} title="Seconds to wait, then the next step or cue goes by itself" onClick={(e) => e.stopPropagation()}><input type="number" min={0} step={1} value={lx.wait ?? 10} onChange={(e) => edit(lx.id, { wait: Math.max(0, Number(e.target.value) || 0) })} aria-label="Wait seconds" />s</label>
    : <label className={cls + (lx.follow != null ? ' on' : '')} title={`Follow: the next step or cue goes by itself this many seconds ${lx.followEnd ? 'after it finishes' : 'after this one'}. Empty = waits for GO.`} onClick={(e) => e.stopPropagation()}>→<input type="number" min={0} step={0.5} placeholder="GO" value={lx.follow ?? ''} onChange={(e) => edit(lx.id, { follow: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })} aria-label="Follow seconds" /></label>;
  // A break: just a gap in the running order (nothing runs; follows go straight past it).
  if (lx.kind === 'break') return (
    <div {...dropProps} onContextMenu={stepMenu} data-dz={`step:${lx.actId}:${lx.after ?? 'null'}:${lx.id}`} onPointerDown={onPointerDown} className={'lx-break' + (compact ? ' compact' : '') + (dragging ? ' dragging' : '')} title={compact ? 'A break — drag to move it' : 'A break: a gap in the running order'}>
      <i /><small>{lx.note || 'break'}</small><i />
      {onNudge && <span className="lx-nudge"><button onClick={(e) => { e.stopPropagation(); onNudge(-1); }} aria-label="Move up"><ArrowUp size={9} /></button><button onClick={(e) => { e.stopPropagation(); onNudge(1); }} aria-label="Move down"><ArrowDown size={9} /></button></span>}
      <button className="lx-del" onClick={(e) => { e.stopPropagation(); remove(lx.id); }} title="Remove the break" aria-label="Remove the break"><Trash2 size={9} /></button>
    </div>
  );
  if (showMode && !compact) {
    const fade = lx.kind === 'house' ? lx.fade ?? preset?.fade : undefined;
    const title = lx.kind === 'mixer' ? stepLabel(L.show, lx).replace(/^Mixer · /, '') : lx.kind === 'fade' ? fadeWords(L.steps.lines, L.show, lx) : lx.kind === 'spotify' ? stepLabel(L.show, lx).replace(/^Spotify · /, '') : lx.kind === 'timer' ? (lx.note || `Timer ${lx.timerUntil ? `until ${lx.timerUntil}` : mmss(lx.timer ?? 300)}`) : lx.kind === 'house' ? `House → ${preset?.name || '—'}` : lx.kind === 'wait' ? (lx.note || 'Wait') : lx.note || lx.media?.name.replace(/\.[^.]+$/, '') || 'No file chosen';
    const len = (lx.kind === 'fade' || lx.kind === 'mixer') ? fadeSecs(lx) : lx.kind === 'spotify' ? spotifySecs(lx) : lx.kind === 'timer' ? (progress != null && L.steps.ro?.lxId === lx.id ? L.steps.ro.len : timerSecs(lx)) : lx.kind === 'wait' ? lx.wait ?? 10 : lx.kind === 'house' ? fade ?? 0 : lxLen(lx);
    const lenTxt = len ? (len >= 60 ? `${Math.floor(len / 60)}:${String(Math.round(len % 60)).padStart(2, '0')}` : `${Math.round(len * 10) / 10} s`) : '';
    return (
      <div {...dropProps} onContextMenu={stepMenu} data-big={`lx${lx.id}`} className={'lx-row show-row kind-' + lx.kind + (progress != null ? ' ro-active' : '') + (nextAuto ? ' ro-next-auto' : '') + (big ? ' ro-big' : '') + (preload ? ' ro-preload' : '')} style={{ ...(progress != null ? { '--ro-p': `${progress * 100}%` } : {}), ...(preload || {}) } as React.CSSProperties}>
        <div className="show-row-head">
          {lineNo != null && <b className="ro-n big">Q{lineNo}</b>}
          <span className="lx-tag"><Icon size={13} />{tag}</span>
          {renaming ? nameField('show') : <strong className="show-row-title" onDoubleClick={() => { if (lx.kind !== 'fade' && lx.kind !== 'spotify') setRenaming(true); }} title={lx.kind !== 'fade' && lx.kind !== 'spotify' ? 'Double-click to rename' : undefined}>{title}{lx.kind === 'house' && lx.note ? <small> — {lx.note}</small> : null}</strong>}
          {timerLeft != null ? <span className="ro-timer-left" title="Time left on the timer">{mmss(timerLeft)}<small>left</small></span> : lenTxt && <span className="ro-dur" title={lx.kind === 'house' ? 'Fade' : lx.kind === 'video' && lx.loop ? 'Length of one pass — it loops' : 'Length'}>{lx.kind === 'house' ? `${lenTxt} fade` : lx.kind === 'video' && lx.loop ? `${lenTxt} · loop` : lenTxt}</span>}
          {(lx.kind === 'audio' || lx.kind === 'video') && lx.media && <LevelCtl compact mediaId={lx.media.mediaId} />}
          <button className="ro-play-here" onClick={() => L.steps.run(lx)} title="Play from here — the show carries on from this line"><Play size={12} />Play from here</button>
        </div>
        {(lx.kind === 'audio' || lx.kind === 'video') && lx.media && <div className="step-strip-row"><StepStrip lx={lx} /><button className="mini-btn" onClick={refreshWave} title="Refresh the waveform from the file" aria-label="Refresh the waveform"><RefreshCw size={11} /></button></div>}
      </div>
    );
  }
  if (compact) return (
    <div {...dropProps} onContextMenu={stepMenu} data-dz={`step:${lx.actId}:${lx.after ?? 'null'}:${lx.id}`} onPointerDown={onPointerDown} className={'lx-row compact kind-' + lx.kind + (dragging ? ' dragging' : '')} onClick={(e) => { e.stopPropagation(); if ((lx.kind === 'audio' || lx.kind === 'video') && !lx.media) choose(lx); }}
      title="Drag it anywhere in the running order: between pieces, into Pre-show, an Interval or Post-show">
      <GripVertical size={11} className="lx-grip" />{lineNo != null && <b className="ro-n" title={`Line ${lineNo} of the running order`}>{lineNo}</b>}<Icon size={12} />{renaming ? nameField('compact') : <span onDoubleClick={(e) => { e.stopPropagation(); if (lx.kind !== 'fade' && lx.kind !== 'spotify') setRenaming(true); }} title="Double-click to rename">{what}</span>}{lx.kind !== 'wait' && <em>{go}</em>}{followIn('lx-follow')}
      {onNudge && <span className="lx-nudge"><button onClick={(e) => { e.stopPropagation(); onNudge(-1); }} title="Move up" aria-label="Move up"><ArrowUp size={9} /></button><button onClick={(e) => { e.stopPropagation(); onNudge(1); }} title="Move down" aria-label="Move down"><ArrowDown size={9} /></button></span>}
      <button className="lx-del" onClick={(e) => { e.stopPropagation(); remove(lx.id); }} title="Remove" aria-label="Remove this step"><Trash2 size={9} /></button>
      <button onClick={(e) => { e.stopPropagation(); if (playing) L.steps.stop(lx.id); else L.steps.run(lx); }} title={playing ? 'Stop' : 'Run from here — carries on through the follows as in the show'} aria-label={playing ? 'Stop' : 'Run now'}>{playing ? <Square size={9} /> : <Play size={10} />}</button>
    </div>
  );
  return (
    <div {...dropProps} onContextMenu={stepMenu} data-big={`lx${lx.id}`} data-dz={`step:${lx.actId}:${lx.after ?? 'null'}:${lx.id}`} className={'lx-row kind-' + lx.kind + (dragging ? ' dragging' : '') + (progress != null ? ' ro-active' : '') + (nextAuto ? ' ro-next-auto' : '') + (big ? ' ro-big' : '') + (preload ? ' ro-preload' : '')} style={{ ...(progress != null ? { '--ro-p': `${progress * 100}%` } : {}), ...(preload || {}) } as React.CSSProperties}>
      {lineNo != null && <b className="ro-n big" title={`Line ${lineNo} of the running order`}>{lineNo}</b>}<span className="lx-tag"><Icon size={13} />{tag}</span>{timerLeft != null && <span className="ro-timer-left">{mmss(timerLeft)}<small>left</small></span>}
      {lx.kind === 'wait' ? <>
        <label>Wait{followIn('lx-wait-in')}</label>
        <span className="lx-go">then the next step or cue goes by itself</span>
      </> : lx.kind === 'mixer' ? <MixerStepEdit lx={lx} edit={(p) => edit(lx.id, p)} /> : lx.kind === 'fade' ? <FadeEdit lx={lx} edit={(p) => edit(lx.id, p)} /> : lx.kind === 'spotify' ? <SpotifyEdit lx={lx} edit={(p) => edit(lx.id, p)} /> : lx.kind === 'timer' ? <>
        <label title="How long the timer runs">For<input className="lx-timer-in" type="number" min={0} step={1} value={lx.timerUntil ? '' : Math.floor((lx.timer ?? 300) / 60)} placeholder="min" disabled={!!lx.timerUntil} onChange={(e) => edit(lx.id, { timer: Math.max(0, Number(e.target.value) || 0) * 60 + ((lx.timer ?? 300) % 60) })} onClick={(e) => e.stopPropagation()} />min
          <input className="lx-timer-in" type="number" min={0} max={59} step={1} value={lx.timerUntil ? '' : (lx.timer ?? 300) % 60} placeholder="s" disabled={!!lx.timerUntil} onChange={(e) => edit(lx.id, { timer: Math.floor((lx.timer ?? 300) / 60) * 60 + Math.max(0, Math.min(59, Number(e.target.value) || 0)) })} onClick={(e) => e.stopPropagation()} />s</label>
        <label title="Or: run until this time of day (empty = use the length)">or until<input type="time" value={lx.timerUntil || ''} onChange={(e) => edit(lx.id, { timerUntil: e.target.value || undefined })} onClick={(e) => e.stopPropagation()} /></label>
        <span className="lx-go">starts as soon as it runs · “Timer finished” pops up at the end</span>
      </> : lx.kind === 'house' ? <>
        <label>Go to<select value={lx.preset ?? ''} onChange={(e) => edit(lx.id, { preset: e.target.value ? Number(e.target.value) : null })}>
          <option value="">{presets.length ? 'Choose a preset…' : 'No house presets yet'}</option>
          {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label title="Empty = the preset's own fade">Fade<input type="number" min={0} step={0.5} value={lx.fade ?? ''} placeholder={preset ? String(preset.fade) : '—'} onChange={(e) => edit(lx.id, { fade: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} />s</label>
      </> : <>
        <button className="lx-media" onClick={() => choose(lx)} title="Choose another file">{lx.media ? <><b className="lx-file">{lx.media.name}</b><small>{lx.media.duration ? mmss(lxLen(lx)) : ''}{lx.trimStart || lx.trimEnd ? ' · trimmed' : ''}{lx.kind === 'video' ? ' · on the video wall' : ''}{lx.kind === 'video' && lx.loop ? ' · loops' : ''}</small></> : <b>Choose {lx.kind === 'audio' ? 'the audio' : 'the video'}…</b>}</button>
        <span className="lx-go">{next ? `GO plays it before ${next.name}` : 'Run it with ▶'}</span>
        {lx.kind === 'video' && <label onClick={(e) => e.stopPropagation()} title="The level the picture starts at when this step runs: 0 to start in black and bring it up with a Fade step, 100 for full. Empty: the video wall is left as it is">Picture from<input type="number" min={0} max={100} step={5} value={lx.pictureAt ?? ''} placeholder="as is" onChange={(e) => edit(lx.id, { pictureAt: e.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />%</label>}
        {lx.kind === 'video' && <label className="check" onClick={(e) => e.stopPropagation()} title="Loop: when the video gets to its end it starts again, and keeps going round until another video or a piece takes the screen, or a Fade step stops it. Its Follow then counts from when it starts"><input type="checkbox" checked={!!lx.loop} onChange={(e) => edit(lx.id, { loop: e.target.checked || undefined })} />Loop</label>}
        {lx.media && <button className={'mini-btn' + (lx.trimStart || lx.trimEnd ? ' on' : '')} onClick={() => setTrimming(true)} title={lx.trimStart || lx.trimEnd ? 'Trimmed — change where it starts and stops' : 'Trim: choose where this file starts and stops playing'} aria-label="Trim"><Scissors size={11} /></button>}
        {lx.media && <LevelCtl mediaId={lx.media.mediaId} />}
        {trimItem && <TrimDialog item={trimItem} onClose={() => setTrimming(false)} />}
        {lx.media && <><StepStrip lx={lx} /><button className="mini-btn" onClick={refreshWave} title="Refresh the waveform from the file" aria-label="Refresh the waveform"><RefreshCw size={11} /></button></>}
      </>}

      <input className="lx-note" value={lx.note || ''} placeholder={lx.kind === 'house' ? 'Note (e.g. house to half for the speech)' : lx.kind === 'wait' ? 'Note (e.g. hold for applause)' : 'Name (e.g. Walk-in music)'} onChange={(e) => edit(lx.id, { note: e.target.value })} />
      {playing ? <Button size="sm" variant="outline" onClick={() => L.steps.stop(lx.id)}><Square size={12} />Stop</Button> : <Button size="sm" onClick={() => L.steps.run(lx)}><Play size={12} />Run now</Button>}
      <button className="mini-btn danger" onClick={() => remove(lx.id)} title="Remove this step" aria-label="Remove this step"><Trash2 size={12} /></button>
      {lx.kind !== 'wait' && <FollowCtl right value={lx.follow ?? null} mem={lx.followMem} set={(v, mem) => edit(lx.id, { follow: v, ...(mem != null ? { followMem: mem } : {}) })}
        fromLabel={followsFromStart(lx) ? 'from when it starts' : media ? 'after it ends' : lx.kind === 'timer' ? 'when the timer ends' : lx.kind === 'spotify' ? (spotifySecs(lx) ? 'after the fade' : 'after it') : 'after the fade'}
        toggleFrom={lx.kind === 'video' && lx.loop ? undefined : () => edit(lx.id, { followEnd: lx.followEnd === false })}  pop={lx.popNext} togglePop={() => edit(lx.id, { popNext: !lx.popNext })} />}
      {lx.kind === 'wait' && <PopBtn on={lx.popNext} toggle={() => edit(lx.id, { popNext: !lx.popNext })} />}
      <TimeCtl value={lx.at} set={(v) => edit(lx.id, { at: v })} />
    </div>
  );
}

/**
 * The show's timeline down the right-hand side, like a day in a calendar: every Q is a block as long as it runs, with
 * its number on it — what has run (every GO, remembered until Clear) above the red "now" line, what's coming (worked
 * out from every follow, delay, wait, fade and length; dashed) below. It's most zoomed in right at the playhead and
 * zooms out further away (never more than 10 minutes ahead); things that overlap sit side by side. Scroll over it or
 * use + / − to zoom; the mouse magnifies a little where it is.
 */
function RoClock({ prod }: { prod: Production }) {
  const L = useLumen();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  // How close-up the lens is round the playhead: seconds that get "a normal amount" of room (smaller = more zoomed in).
  const [tau, setTau] = useState(() => { try { return Math.max(4, Math.min(120, Number(localStorage.getItem('kinelight-clock-tau')) || 20)); } catch { return 20; } });
  const zoom = (f: number) => setTau((p) => { const n = Math.max(4, Math.min(120, p / f)); try { localStorage.setItem('kinelight-clock-tau', String(n)); } catch { /* ignore */ } return n; });
  const body = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(600);
  const [hoverY, setHoverY] = useState<number | null>(null);
  useLayoutEffect(() => { const el = body.current; if (!el) return; const ro = new ResizeObserver(() => setH(el.clientHeight)); ro.observe(el); setH(el.clientHeight); return () => ro.disconnect(); }, []);
  useEffect(() => {
    const el = body.current; if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.002)); };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const piece = player.track && player.track.id > 0 && player.media ? { id: player.track.id, at: now - (player.time - player.start) * 1000 } : null;
  const { rows, end } = rowTimes(L.show, prod, L.steps.lines, L.steps.pos, L.steps.ranAt, now, piece);
  // The lens: time from now → distance from the now line, on a log scale (lots of room close to now, less further
  // out), sized so 10 minutes ahead just reaches the bottom; plus a little magnifying round the mouse.
  const nowY = Math.round(h * 0.32), K = (h - nowY) / Math.log(1 + 600 / tau);
  const Y = (t: number) => { const d = (t - now) / 1000; let v = nowY + Math.sign(d) * K * Math.log(1 + Math.abs(d) / tau); if (hoverY != null) v += 0.7 * 30 * Math.tanh((v - hoverY) / 30); return v; };
  type Block = { key: string; at: number; len: number; n: number | null; color: string; est: boolean; label: string; fixed?: string };
  const blocks: Block[] = [];
  // What has run: every GO, as long as it ran.
  L.steps.goLog.forEach((g, i) => blocks.push({ key: 'g' + i, at: g.at, len: Math.max(1, g.len ?? 1), n: g.n, color: g.color || '#8fd14f', est: false, label: g.label }));
  // What's coming: the estimate for every row that hasn't run.
  for (const [key, t] of rows) {
    if (!t.est) continue;
    let color = '#8fd14f', n: number | null = null, label = '';
    if (key.startsWith('lx')) { const x = prod.lx?.find((l) => `lx${l.id}` === key); if (!x) continue; color = roColor(L.show, x.kind); n = L.steps.lines.find((l) => l.kind === 'step' && l.lx.id === x.id)?.n ?? null; label = stepLabel(L.show, x); }
    else { const id = Number(key.slice(1)); n = L.steps.lines.find((l) => (l.kind === 'cue' && l.cue.trackId === id) || (l.kind === 'piece' && l.track.id === id))?.n ?? null; label = findTrack(L.show, id)?.name || 'Piece'; }
    blocks.push({ key, at: t.at, len: Math.max(1, t.len), n, color, est: true, label, fixed: t.fixed });
  }
  // On screen; where they overlap, each later one sits a little in from the one under it (wide, overlapping, like a calendar).
  // What has finished fades away over half a minute, then it's gone.
  const fadeOf = (b: Block) => { const ended = b.at + b.len * 1000; return b.est || ended > now ? 1 : Math.max(0, 1 - (now - ended) / 30000); };
  const shown = blocks.map((b) => ({ ...b, y0: Y(b.at), y1: Y(b.at + b.len * 1000), op: fadeOf(b) })).filter((b) => b.op > 0.02 && b.y1 >= -10 && b.y0 <= h + 10).sort((a, b) => a.y0 - b.y0);
  const cols: number[] = [];
  const placed = shown.map((b) => { const top = b.y0, bot = Math.max(b.y1, b.y0 + 18); let c = cols.findIndex((e) => e <= top + 0.5); if (c < 0) { c = cols.length; cols.push(bot); } else cols[c] = bot; return { ...b, top, bot, col: c }; });
  const laid = placed.map((b) => ({ ...b, of: 1 + Math.max(b.col, ...placed.filter((o) => o !== b && o.top < b.bot && o.bot > b.top).map((o) => o.col)) }));
  const hm = (t: number, sec = false) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}) });
  return <div className="ro-clock" aria-label="Show timeline">
    <div className="ro-tl">
      <div className="ro-tl-head"><span>Now <b>{hm(now, true)}</b></span>{end != null && L.steps.lines.length > 0 && <small>Ends {L.steps.pos < L.steps.lines.length - 1 ? '~' : ''}{hm(end)}</small>}
        <span className="ro-tl-zoom"><button className="ro-tl-clear" onClick={() => L.steps.clearGoLog()} title="Clear the timeline: forget every GO recorded on it">Clear</button><button onClick={() => zoom(1 / 1.6)} title="Zoom out" aria-label="Zoom out">−</button><button onClick={() => zoom(1.6)} title="Zoom in round the playhead" aria-label="Zoom in">+</button></span></div>
      <div className="ro-tl-body" ref={body} onMouseMove={(e) => setHoverY(e.clientY - e.currentTarget.getBoundingClientRect().top)} onMouseLeave={() => setHoverY(null)}>
        {laid.map((b) => { const live = b.at <= now && b.at + b.len * 1000 > now, p = live ? (now - b.at) / (b.len * 1000) : 0; return <div key={b.key} className={'ro-tl-block' + (b.est ? ' est' : '') + (live ? ' live' : '') + (!b.est && !live ? ' done' : '')} style={{ top: b.top, height: b.bot - b.top, left: 6 + b.col * 20, right: 6, zIndex: 1 + b.col, opacity: b.op, '--c': b.color, '--p': `${Math.min(100, p * 100)}%` } as React.CSSProperties} title={`${b.n != null ? 'Q' + b.n + ' · ' : ''}${b.label} · ${b.est ? 'about ' : ''}${hm(b.at, true)}${b.len > 1 ? ` for ${mmss(b.len)}` : ''}`}>
          {live && <i className="ro-tl-fill" />}
          <b>{b.fixed && b.est ? '⏰' : ''}{b.n != null ? `Q${b.n}` : ''}</b>
        </div>; })}
        <i className="ro-tl-now" style={{ top: nowY }}><em>NOW</em></i>
      </div>
    </div>
  </div>;
}

/** A Spotify step: what it does, which playlist (a saved one, or a pasted Spotify link), and its volume / seconds. */
function SpotifyEdit({ lx, edit }: { lx: LxChange; edit: (p: Partial<LxChange>) => void }) {
  const L = useLumen();
  const sp = lx.spotify || { action: 'playUri' as const };
  const a = SPOTIFY_ACTIONS.find((x) => x.id === sp.action) || SPOTIFY_ACTIONS[0];
  const set = (p: Partial<NonNullable<LxChange['spotify']>>) => edit({ spotify: { ...sp, ...p } });
  const saved = L.show.spotifyPlaylists || [];
  const isSaved = saved.some((p) => p.uri === sp.uri);
  return <>
    <label onClick={(e) => e.stopPropagation()}>Spotify<select value={sp.action} onChange={(e) => set({ action: e.target.value as typeof sp.action })}>{SPOTIFY_ACTIONS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    {a.uri && <label onClick={(e) => e.stopPropagation()}>Playlist<select value={isSaved ? sp.uri : sp.uri ? '__link' : ''} onChange={(e) => { const v = e.target.value; if (v === '__link') set({ uri: sp.uri && !isSaved ? sp.uri : '' }); else set({ uri: v || undefined }); }}>
      <option value="">{a.id === 'fadeIn' ? 'What’s loaded in Spotify' : saved.length ? 'Choose a playlist…' : 'Paste a link →'}</option>
      {saved.map((p) => <option key={p.id} value={p.uri}>{p.name}</option>)}
      <option value="__link">A Spotify link…</option>
    </select></label>}
    {a.uri && !isSaved && <input className="sp-link" placeholder="Paste a Spotify link (Share › Copy link)" value={sp.uri || ''} onChange={(e) => set({ uri: spotifyUriOf(e.target.value) || undefined })} onClick={(e) => e.stopPropagation()} />}
    {a.volume && <label onClick={(e) => e.stopPropagation()}>to<input type="number" min={0} max={100} step={5} value={sp.volume ?? (a.id === 'fade' ? 30 : 80)} onChange={(e) => set({ volume: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />%</label>}
    {a.seconds && <label onClick={(e) => e.stopPropagation()}>over<input type="number" min={0} max={600} step={0.5} value={sp.seconds ?? 5} onChange={(e) => set({ seconds: Math.max(0, Number(e.target.value) || 0) })} />s</label>}
    {a.on && <label className="check" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!sp.on} onChange={(e) => set({ on: e.target.checked })} />On</label>}
  </>;
}

/** A Fade step in words, with the Q it fades: "Fade Q58 sound to 0% over 5 s, then stop", "Fade Q12 picture to 100% over 3 s". */
function fadeWords(lines: import('./runningOrder').RunLine[], show: import('./types').ShowState, lx: LxChange) {
  const f = lx.fadeOf; if (!f) return 'Fade';
  if (f.what === 'house') return `Fade house lights to ${f.to}% over ${f.secs} s`;
  const k = fadeTargetLine(lines, f.ref), ln = lines[k];
  const who = !ln ? 'what’s playing' : `Q${ln.n} ${ln.kind === 'step' ? stepLabel(show, ln.lx) : ln.kind === 'piece' ? ln.track.name : findTrack(show, ln.cue.trackId)?.name || ''}`;
  return `Fade ${who} ${FADE_WHAT[f.what] || 'sound'} to ${f.to}% over ${f.secs} s${f.stop && f.to === 0 ? ', then stop' : ''}`;
}
/** A Fade step: what it fades — a Q's sound, its picture, both (anything with sound: a piece, an audio / video step, Spotify; for a picture, anything with a video) or the house lights — to what level, over how long. */
function FadeEdit({ lx, edit }: { lx: LxChange; edit: (p: Partial<LxChange>) => void }) {
  const L = useLumen();
  type Fade = NonNullable<LxChange['fadeOf']>;
  const f: Fade = lx.fadeOf || { what: 'sound', to: 0, secs: 5, stop: true };
  const set = (p: Partial<Fade>) => edit({ fadeOf: { ...f, ...p } });
  const picture = (w: Fade['what']) => w === 'video' || w === 'both';
  // The Qs it can fade, by Q number: for a picture, only the ones with a video.
  const options = fadeChoices(L.steps.lines, L.show, lx.id, picture(f.what));
  // Changing what it fades keeps the Q if that Q has it (a picture can't be faded on an audio step).
  const setWhat = (what: Fade['what']) => set({ what, ...(what !== 'house' && f.ref && !fadeChoices(L.steps.lines, L.show, lx.id, picture(what)).some((o) => o.ref === f.ref) ? { ref: undefined } : {}) });
  return <>
    <label onClick={(e) => e.stopPropagation()}>Fade<select value={f.what} onChange={(e) => setWhat(e.target.value as Fade['what'])}><option value="sound">the sound of…</option><option value="video">the picture of…</option><option value="both">the sound and picture of…</option><option value="house">the house lights</option></select></label>
    {f.what !== 'house' && <label onClick={(e) => e.stopPropagation()}>Q<select value={f.ref || ''} onChange={(e) => set({ ref: e.target.value || undefined })}><option value="">What’s playing before it</option>{options.map((o) => <option key={o.ref} value={o.ref}>{o.label}</option>)}</select></label>}
    <label onClick={(e) => e.stopPropagation()}>to<input type="number" min={0} max={100} step={5} value={f.to} onChange={(e) => set({ to: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />%</label>
    <label onClick={(e) => e.stopPropagation()}>over<input type="number" min={0} max={600} step={0.5} value={f.secs} onChange={(e) => set({ secs: Math.max(0, Number(e.target.value) || 0) })} />s</label>
    {f.what !== 'house' && f.to === 0 && <label className="check" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!f.stop} onChange={(e) => set({ stop: e.target.checked })} />then stop it</label>}
  </>;
}

/**
 * Cues (in the menu, under Shows): the cue list of the piece that's loaded on Control — just the cues, to read down,
 * jump to, rename, retime and renumber. With no piece loaded it lists every cue in the show.
 */
export function CueListPage() {
  const L = useLumen();
  const piece = findTrack(L.show, L.cues.song ?? (player.track && player.track.id > 0 ? player.track.id : null));
  const cues = piece ? L.cues.list.filter((c) => c.trackId === piece.id) : L.cues.list;
  const live = L.cues.list.find((c) => c.id === L.cues.current);
  return (
    <div className="page cue-list-page">
      <PageHead eyebrow={piece ? 'CUES · THE PIECE LOADED ON CONTROL' : 'CUES · NO PIECE LOADED'} title={piece ? piece.name : 'Every cue in the show'} text={piece ? `${cues.length} cue${cues.length === 1 ? '' : 's'}${live && live.trackId === piece.id ? ` · on Q${live.number}${live.name ? ' ' + live.name : ''}` : ''}. Load another piece on Control (Load from show) and this list follows it.` : 'Load a piece on Control (Load from show) to see just its cues here.'}>
        <CueSortSwitch k="piece" />
        <RenumberButton trackId={piece?.id} />
        {piece && <Button variant="outline" onClick={() => { askForPiece(piece.id); L.go('cues'); }}>Open in Shows</Button>}
        <Button onClick={() => L.cues.go()}>GO</Button>
      </PageHead>
      <CueTable cues={cues} sort="piece" empty={piece ? 'No cues in this piece yet — set the lights and press Record cue (Q).' : 'No cues yet.'} />
    </div>
  );
}

const STEP_TAG: Record<LxChange['kind'], string> = { house: 'House', audio: 'Audio', video: 'Video', wait: 'Wait', break: 'Break', timer: 'Timer', spotify: 'Spotify', fade: 'Fade', mixer: 'Mixer' };
/** What a step does, in a few plain words, for its card ("To Show", "Addict House, up to 40%", "Video out, then stop"). */
function stepWords(show: import('./types').ShowState, lx: LxChange): string {
  if (lx.kind === 'house') { const p = show.house?.presets?.find((x) => x.id === lx.preset); return lx.note || (p ? `To ${p.name}` : 'Choose a preset'); }
  if (lx.kind === 'spotify') {
    const sp = lx.spotify; if (lx.note) return lx.note; if (!sp) return 'Choose what it does';
    const name = sp.uri ? spotifyName(show, sp.uri) : '';
    return sp.action === 'playUri' ? `Play ${name || 'a playlist'}` : sp.action === 'fadeIn' ? `${name || 'Play'}, up to ${sp.volume ?? 80}%` : sp.action === 'fade' ? `Down to ${sp.volume ?? 30}%` : sp.action === 'fadeStop' ? 'Fade out and stop' : sp.action === 'volume' ? `Volume ${sp.volume ?? 80}%` : sp.action === 'shuffle' ? `Shuffle ${sp.on ? 'on' : 'off'}` : SPOTIFY_ACTIONS.find((a) => a.id === sp.action)?.name || 'Spotify';
  }
  if (lx.kind === 'fade') { if (lx.note) return lx.note; const f = lx.fadeOf, to = f?.to ?? 0, what = FADE_WHAT[f?.what ?? 'sound']; const W = what[0].toUpperCase() + what.slice(1); return to === 0 ? `${W} out${f?.stop ? ', then stop' : ''}` : `${W} to ${to}%`; }
  if (lx.kind === 'mixer') { const n = Object.keys(lx.mixer?.levels || {}).length; return lx.note || (n ? `${n} fader${n === 1 ? '' : 's'}` : 'Set the levels'); }
  if (lx.kind === 'timer') return lx.note || (lx.timerUntil ? `Until ${lx.timerUntil}` : mmss(lx.timer ?? 300));
  if (lx.kind === 'wait') return lx.note || `Wait ${lx.wait ?? 10} s`;
  if (lx.kind === 'break') return lx.note || 'Break';
  return lx.note || lx.media?.name.replace(/\.[^.]+$/, '') || `Choose ${lx.kind === 'audio' ? 'the audio' : 'a video'}`;
}
const secsTxt = (len: number) => (len >= 60 ? `${Math.floor(len / 60)}:${String(Math.round(len % 60)).padStart(2, '0')}` : `${Math.round(len * 10) / 10} s`);

/** One step as a small coloured card: its kind, what it does in a few words, and how long. */
function StepCard({ lx, prod, len, progress, nextAuto, big, preload, dropProps, sel, pick, remove, showMode }: { lx: LxChange; prod: Production; len: number; progress?: number; nextAuto?: boolean; big?: boolean; preload?: React.CSSProperties; dropProps?: { onDragOver: (e: React.DragEvent) => void; onDrop: (e: React.DragEvent) => void }; sel?: boolean; pick?: () => void; remove: (id: number) => void; showMode?: boolean }) {
  const L = useLumen();
  const playing = L.steps.playing === lx.id || L.steps.alongside.includes(lx.id);
  const timerLeft = lx.kind === 'timer' && progress != null && progress < 1 ? (L.steps.ro?.lxId === lx.id ? L.steps.ro.len : timerSecs(lx)) * (1 - progress) : null;
  const time = timerLeft != null ? `${mmss(timerLeft)} left` : lx.kind === 'video' && lx.loop ? 'loops' : len ? secsTxt(len) : lx.kind === 'house' || lx.kind === 'fade' ? 'snap' : '';
  const menu = (e: React.MouseEvent) => L.openMenu(e, stepLabel(L.show, lx), [
    playing ? { label: 'Stop', run: () => L.steps.stop(lx.id) } : { label: 'Run now', run: () => L.steps.run(lx) },
    ...(showMode ? [] : ['sep' as const, { label: 'Delete', danger: true, run: () => remove(lx.id) }]),
  ]);
  void prod;
  const body = <><span className="sc-kind">{STEP_TAG[lx.kind]}</span><span className="sc-what">{stepWords(L.show, lx)}</span>{time && <span className="sc-time">{time}</span>}</>;
  const cls = 'lx-row step-card kind-' + lx.kind + (progress != null ? ' ro-active' : '') + (nextAuto ? ' ro-next-auto' : '') + (big ? ' ro-big' : '') + (preload ? ' ro-preload' : '') + (sel ? ' sel' : '') + (playing ? ' playing' : '');
  const style = { ...(progress != null ? { '--ro-p': `${progress * 100}%` } : {}), ...(preload || {}) } as React.CSSProperties;
  return pick
    ? <button type="button" {...dropProps} onContextMenu={menu} data-big={`lx${lx.id}`} data-dz={`step:${lx.actId}:${lx.after ?? 'null'}:${lx.id}`} className={cls} style={style} onClick={pick} title="Click to change it">{body}</button>
    : <div {...dropProps} onContextMenu={menu} data-big={`lx${lx.id}`} data-dz={`step:${lx.actId}:${lx.after ?? 'null'}:${lx.id}`} className={cls} style={style}>{body}</div>;
}

/**
 * Edit mode: the step picked in the running order, changed in a panel down the right — when it starts (with the GO
 * before it, a few seconds after, when the one before ends, or on its own GO), then everything else about it.
 */
function StepPanel({ lx, prod, n, before, api, close }: { lx: LxChange; prod: Production; n?: number; before?: LxChange; api: LxApi; close: () => void }) {
  const mode = !before || before.kind === 'break' ? null : before.follow == null ? 'own' : followsFromStart(before) ? (before.follow ? 'wait' : 'with') : 'after';
  const canFromStart = !!before && !(before.kind === 'video' && before.loop);
  const set = (m: 'with' | 'wait' | 'after' | 'own') => {
    if (!before) return;
    if (m === 'own') api.edit(before.id, { follow: null, ...(before.follow != null ? { followMem: before.follow } : {}) });
    else if (m === 'with') api.edit(before.id, { follow: 0, followEnd: false });
    else if (m === 'wait') api.edit(before.id, { follow: before.follow || before.followMem || 2, followEnd: false });
    else api.edit(before.id, { follow: 0, followEnd: undefined });
  };
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest?.('input, select, textarea')) close(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [close]);
  return (
    <aside className={'step-panel kind-' + lx.kind} aria-label="Change this step">
      <div className="sp-head"><span className="sp-kind">{STEP_TAG[lx.kind]}</span>{n != null && <small>line {n}</small>}<span style={{ flex: 1 }} /><button className="mini-btn" onClick={close} title="Close (Esc)" aria-label="Close">×</button></div>
      {mode && <div className="sp-starts">
        <span>Starts</span>
        <div className="sp-seg">
          {canFromStart && <button className={mode === 'with' ? 'on' : ''} onClick={() => set('with')} title="At the same moment as the one before it — they share a row and a GO">With GO</button>}
          {canFromStart && <button className={mode === 'wait' ? 'on' : ''} onClick={() => set('wait')} title="A few seconds after the one before starts">After a wait</button>}
          <button className={mode === 'after' ? 'on' : ''} onClick={() => set('after')} title="When the one before has finished">When it ends</button>
          <button className={mode === 'own' ? 'on' : ''} onClick={() => set('own')} title="Waits for its own GO">Own GO</button>
        </div>
        {mode === 'wait' && <label className="sp-wait">Seconds after the one before<input type="number" min={0} step={0.5} value={before!.follow ?? 0} onChange={(e) => api.edit(before!.id, { follow: Math.max(0, Number(e.target.value) || 0), followEnd: false })} /></label>}
        <small>{mode === 'with' ? 'Goes at the same moment as the one before.' : mode === 'wait' ? `Goes ${before!.follow} s after the one before starts.` : mode === 'after' ? 'Goes by itself when the one before has finished.' : 'Waits for its own GO.'}</small>
      </div>}
      <LxRow lx={lx} prod={prod} edit={api.edit} remove={(id) => { api.remove(id); close(); }} choose={api.choose} />
    </aside>
  );
}
