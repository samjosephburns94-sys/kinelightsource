'use client';
import { Aperture, Bookmark, Boxes, ChevronLeft, Cloud, Crosshair, Dices, Eye, Focus, GripVertical, Lightbulb, Lock, Map as MapIcon, Minus, MoreHorizontal, Move, MoveHorizontal, MoveVertical, Palette, Plus, Power, Shuffle, SlidersHorizontal, SlidersVertical, Sparkles, Sun, Timer, Unlock, Waves, X, ZoomIn, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { COLS, ROWS, addableWins, buskActions, genLooks, buskLayout, buskPresets, buskSnapshot, fits, layerWin, masterDefault, minCells, patterns, previewDot, stagePlan, winInfo, winLayer, winTitles, type BuskWin, type BuskWinType, type FxKind, type MasterKey, type PatternKey, lookUse, lookAllowNames, lookParts } from './busk';
import Locked, { useCan } from './Locked';
import { useLumen, usePageMenu } from './context';
import { findTrack } from './acts';
import { player } from './player';
import { layerTypes } from './effects';
import { Button } from './ui';
import type { BuskLayer } from './types';

type Snap = ReturnType<typeof buskSnapshot>;
type Acts = ReturnType<typeof buskActions>;

/** Current time, redrawn every frame — only for the small parts that move on their own. */
function useNow() {
  const [now, setNow] = useState(0);
  useEffect(() => { let raf = 0; const loop = () => { setNow(performance.now()); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf); }, []);
  return now;
}

/**
 * Busk: your own page of windows on a fixed grid (12 × 8 cells that always fill the screen). Drag a window by its title
 * and it snaps to the cells; drag its corner to size it in cells. Click any empty cell to add a window there. The BUSK
 * button at the top crossfades the stage from the cues to what you busk (2 s or 5 s), and back. The iPad draws the same grid.
 */
export default function BuskPage() {
  const L = useLumen();
  useSyncExternalStore(buskLayout.subscribe, () => buskLayout.version, () => 0);
  useSyncExternalStore(buskPresets.subscribe, () => buskPresets.version, () => 0);
  const board = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState<null | { c: number; r: number } | 'menu'>(null);
  const [more, setMore] = useState(false);
  const [settings, setSettings] = useState<string | null>(null);
  const [ghost, setGhost] = useState<null | { id: string; c: number; r: number; w: number; h: number; ok: boolean }>(null);
  const D = buskLayout.data, wins = buskLayout.wins;
  const cellSize = () => { const r = board.current!.getBoundingClientRect(); return { r, cw: (r.width + GAP) / COLS, ch: (r.height + GAP) / ROWS }; };
  const drag = (e: React.PointerEvent, w: BuskWin, mode: 'move' | 'size') => {
    if (e.button !== 0 || D.locked || w.locked) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const x0 = e.clientX, y0 = e.clientY, { cw, ch } = cellSize(), [mw, mh] = minCells[w.type];
    let last: { c: number; r: number; w: number; h: number; ok: boolean } | null = null;
    const mv = (m: PointerEvent) => {
      const dc = Math.round((m.clientX - x0) / cw), dr = Math.round((m.clientY - y0) / ch);
      const spot = mode === 'move'
        ? { c: clamp(w.c + dc, 0, COLS - w.w), r: clamp(w.r + dr, 0, ROWS - w.h), w: w.w, h: w.h }
        : { c: w.c, r: w.r, w: clamp(w.w + dc, mw, COLS - w.c), h: clamp(w.h + dr, mh, ROWS - w.r) };
      last = { ...spot, ok: fits(buskLayout.wins, spot, w.id) };
      setGhost({ id: w.id, ...last });
    };
    const up = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
      if (last?.ok) buskLayout.place(w.id, last); else if (last) L.notify('That space is taken — move or shrink the other window first');
      setGhost(null);
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  const add = (type: BuskWinType) => {
    const at = adding && adding !== 'menu' ? adding : undefined;
    const id = buskLayout.add(type, at);
    if (!id) L.notify('No room for that window — shrink or close one first');
    setAdding(null);
  };
  const close = (id: string) => buskLayout.setWins((list) => list.filter((x) => x.id !== id));
  // Right-click: a window's title bar, an empty cell, or anywhere on the page.
  const winMenu = (e: React.MouseEvent, w: BuskWin) => {
    const [mw, mh] = minCells[w.type];
    const size = (dw: number, dh: number) => { const spot = { c: w.c, r: w.r, w: Math.max(mw, Math.min(COLS - w.c, w.w + dw)), h: Math.max(mh, Math.min(ROWS - w.r, w.h + dh)) }; if (!buskLayout.place(w.id, spot)) L.notify('There isn’t room — move the window next to it first'); };
    L.openMenu(e, winTitles[w.type], [
      { label: 'Window settings…', run: () => setSettings(w.id) },
      { label: 'Wider', run: () => size(1, 0) }, { label: 'Narrower', run: () => size(-1, 0) }, { label: 'Taller', run: () => size(0, 1) }, { label: 'Shorter', run: () => size(0, -1) },
      ...[0.75, 1, 1.25, 1.5].map((z) => ({ label: `${(w.scale || 1) === z ? '✓ ' : ''}Zoom ${Math.round(z * 100)}%`, run: () => buskLayout.patch(w.id, { scale: z }) })),
      'sep',
      { label: w.locked ? 'Unlock this window' : 'Lock this window', run: () => buskLayout.patch(w.id, { locked: !w.locked }) },
      { label: 'Duplicate window', run: () => { if (!buskLayout.add(w.type)) L.notify('No room for another window'); } },
      { label: 'Close window', danger: true, disabled: D.locked || !!w.locked, run: () => close(w.id) },
    ]);
  };
  const cellMenu = (e: React.MouseEvent, at: { c: number; r: number }) => L.openMenu(e, 'Add a window here', (Object.keys(winTitles) as BuskWinType[]).map((t) => ({ label: winTitles[t], run: () => { if (!buskLayout.add(t, at)) L.notify('No room for that window here'); } })));
  usePageMenu(() => [
    { label: 'Add window…', run: () => setAdding('menu') },
    { label: 'Save layout as…', run: () => { const n = window.prompt('Save this layout as', ''); if (n) buskLayout.saveAs(n); } },
    { label: D.locked ? 'Unlock the layout' : 'Lock the layout', run: () => buskLayout.setLocked(!D.locked) },
    { label: 'Reset layout', run: () => { if (window.confirm('Put this layout back to how it came?')) buskLayout.reset(); } },
    'sep',
    { label: 'Clear the busk', danger: true, run: () => buskActions(L).clear() },
  ]);
  const names = Object.keys(D.layouts);
  const ipad = !!L.status?.remote?.phoneConnected;
  const S = buskSnapshot(L), a = buskActions(L);
  const taken = new Set<string>();
  for (const w of wins) for (let c = w.c; c < w.c + w.w; c++) for (let r = w.r; r < w.r + w.h; r++) taken.add(`${c},${r}`);
  const empty: { c: number; r: number }[] = [];
  if (!D.locked) for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (!taken.has(`${c},${r}`)) empty.push({ c, r });
  const place = (x: { c: number; r: number; w: number; h: number }) => ({ gridColumn: `${x.c + 1} / span ${x.w}`, gridRow: `${x.r + 1} / span ${x.h}` });
  return (
    <div className="busk-page">
      <div className="busk-bar">
        <strong>Busk</strong>
        <select className="busk-pick" value={D.current} onChange={(e) => buskLayout.use(e.target.value)} aria-label="Layout">
          {names.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <div className="busk-add">
          <button className="icon-btn" onClick={() => setMore(!more)} aria-label="Layout options" title="Layout options"><MoreHorizontal size={15} /></button>
          {more && (
            <div className="busk-menu left" onPointerLeave={() => setMore(false)}>
              <button onClick={() => { setMore(false); const n = window.prompt('Save this layout as', D.current === 'Show' ? 'Rehearsal' : ''); if (n) buskLayout.saveAs(n); }}>Save layout as…</button>
              {names.length > 1 && <button onClick={() => { setMore(false); if (window.confirm(`Delete the “${D.current}” layout?`)) buskLayout.remove(D.current); }}>Delete “{D.current}”</button>}
              <button onClick={() => { setMore(false); if (window.confirm('Put this layout back to how it came?')) buskLayout.reset(); }}>Reset layout</button>
            </div>
          )}
        </div>
        <BuskButton S={S} a={a} />
        {S.taken && S.owned > 0 && !S.on && <span className="busk-live" title="Lights you've touched here are on stage now; the rest are still on the cues"><i />{S.owned} light{S.owned > 1 ? 's' : ''} live<button onClick={() => a.setOn(false)} title="Give them all back to the cues (your busk is kept)">Back to cues</button></span>}
        <RecordCue S={S} />
        <label className="busk-touch" title="What happens when you change something on this page">
          <span>Touching</span>
          <select value={S.touch} onChange={(e) => a.setTouch(e.target.value)} aria-label="What touching a control does">
            <option value="lights">takes those lights</option>
            <option value="stage">busks the whole stage</option>
            <option value="off">waits for BUSK</option>
          </select>
        </label>
        <span className="busk-spacer" />
        <span className={'busk-ipad' + (ipad ? ' on' : '')} title={ipad ? 'The iPad shows this page' : 'Open …/ipad on the iPad and tap Busk'}><i />{ipad ? 'iPad' : 'No iPad'}</span>
        <button className={'busk-lock' + (D.locked ? ' on' : '')} onClick={() => buskLayout.setLocked(!D.locked)} title="Lock the layout so windows can't be moved by accident">{D.locked ? <Lock size={13} /> : <Unlock size={13} />}{D.locked ? 'Locked' : 'Lock'}</button>
        <Button onClick={() => setAdding(adding ? null : 'menu')}><Plus size={14} />Add window</Button>
      </div>
      {S.selected.length > 0 && <SelBar S={S} a={a} />}
      <div className="busk-area">
        <div className={'busk-grid' + (D.locked ? ' locked' : '') + (ghost ? ' dragging' : '')} ref={board} style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${ROWS}, minmax(0, 1fr))` }}>
          {empty.map((x) => <button key={`${x.c},${x.r}`} className="busk-cell" style={{ gridColumn: x.c + 1, gridRow: x.r + 1 }} onContextMenu={(e) => cellMenu(e, x)} onClick={() => setAdding({ c: x.c, r: x.r })} aria-label="Add a window here" title="Add a window here"><Plus size={16} /></button>)}
          {wins.map((w) => {
            const s = w.scale || 1, locked = D.locked || w.locked, dragging = ghost?.id === w.id;
            return (
              <section key={w.id} className={'bw' + (locked ? ' locked' : '') + (dragging ? ' lifted' : '')} style={place(w)}>
                <div className="bw-head" onContextMenu={(e) => winMenu(e, w)} onPointerDown={(e) => drag(e, w, 'move')}>
                  {!locked && <GripVertical size={13} className="bw-grip" />}
                  <span>{winTitles[w.type]}</span>
                  <small>{winSub(S, L.selection.length, w.type)}</small>
                  <button className="bw-x" onClick={() => setSettings(settings === w.id ? null : w.id)} aria-label={`${winTitles[w.type]} window settings`}><MoreHorizontal size={14} /></button>
                  {!locked && <button className="bw-x" onClick={() => close(w.id)} aria-label={`Close ${winTitles[w.type]}`}><X size={13} /></button>}
                </div>
                <div className="bw-body">
                  <div className="bw-zoom" style={s === 1 ? undefined : { width: `${100 / s}%`, height: `${100 / s}%`, transform: `scale(${s})` }}><WinBody type={w.type} S={S} a={a} /></div>
                  {settings === w.id && <WinSettings w={w} onClose={() => setSettings(null)} />}
                </div>
                {!locked && <span className="bw-size" onPointerDown={(e) => drag(e, w, 'size')} title="Drag to size" />}
              </section>
            );
          })}
          {ghost && <div className={'busk-ghost' + (ghost.ok ? '' : ' bad')} style={place(ghost)} />}
        </div>
        {adding && <AddWindow at={adding === 'menu' ? null : adding} onPick={add} onClose={() => setAdding(null)} have={wins.map((x) => x.type)} />}
      </div>
    </div>
  );
}
/** Record what you've busked as a cue in the song (and onto its timeline at the playhead when a piece is loaded). */
function RecordCue({ S }: { S: Snap }) {
  const L = useLumen(); useNow();
  const tr = player.track, song = tr ? findTrack(L.show, tr.id) : L.cues.song != null ? findTrack(L.show, L.cues.song) : null;
  const t = player.time, mm = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const what = S.on ? 'the whole busk' : S.taken && S.owned ? `${S.owned} busked light${S.owned > 1 ? 's' : ''} (the rest as they are)` : 'the stage as it is';
  return (
    <div className="busk-rec" role="group" aria-label="Record">
      <button onClick={() => L.cues.record(undefined, tr ? tr.id : undefined)} title={`Record ${what} as a cue${song ? ` in ${song.name}` : ''}`}><i />Record cue{song ? <small>in {song.name}</small> : null}</button>
      {tr && <button className="at" onClick={() => L.cues.record(undefined, tr.id, player.time)} title={`Record ${what} onto ${tr.name}'s timeline at ${mm}`}>at {mm}</button>}
    </div>
  );
}

/** What's selected, and where it can go: a new group, an existing group, a running effect — or back to the cues. */
function SelBar({ S, a }: { S: Snap; a: Acts }) {
  const [open, setOpen] = useState(false);
  const n = S.selected.length, sel = new Set(S.selected);
  const label = S.selGroups.length ? S.selGroups.join(', ') : S.selNames.join(', ') + (n > S.selNames.length ? '…' : '');
  const anyBusked = S.effects.some((e) => e.mine) || S.selected.some((id) => S.lights.find((l) => l.id === id)?.busked);
  return (
    <div className="busk-selbar">
      <b>{n} selected</b><span className="busk-sel-names">{label}</span>
      <div className="busk-add">
        <button className="busk-sel-btn primary" onClick={() => setOpen(!open)} aria-expanded={open}><Plus size={13} />Add to…</button>
        {open && (
          <div className="busk-menu left" onPointerLeave={() => setOpen(false)}>
            <button onClick={() => { setOpen(false); const name = window.prompt(`Name the new group (${n} light${n > 1 ? 's' : ''})`, ''); if (name != null) a.newGroup(name); }}>New group from these…</button>
            {S.groups.length > 0 && <small className="busk-menu-h">Add to a group</small>}
            {S.groups.map((g) => { const all = g.ids.length > 0 && S.selected.every((id) => g.ids.includes(id)); return <button key={g.id} disabled={all} onClick={() => { setOpen(false); a.addToGroup(g.id); }}><i className="busk-sw" style={{ background: g.color }} />{g.name}{all ? ' — already in' : ` (${g.ids.length})`}</button>; })}
            {S.effects.length > 0 && <small className="busk-menu-h">Add to a running effect</small>}
            {S.effects.map((e) => <button key={e.id} onClick={() => { setOpen(false); a.addToFx(e.id); }}>{e.shapeLabel} · {e.kindLabel} <em>{e.count} lights</em></button>)}
            {S.groups.some((g) => g.ids.some((id) => sel.has(id))) && <small className="busk-menu-h">Take out of a group</small>}
            {S.groups.filter((g) => g.ids.some((id) => sel.has(id))).map((g) => <button key={'r' + g.id} onClick={() => { setOpen(false); a.removeFromGroup(g.id); }}><i className="busk-sw" style={{ background: g.color }} />{g.name}</button>)}
          </div>
        )}
      </div>
      <button className="busk-sel-btn" disabled={!anyBusked} onClick={() => a.release()} title="Give these lights back to the cues">Release</button>
      <button className="busk-sel-btn" onClick={() => a.selectNone()}>Deselect</button>
    </div>
  );
}
const GAP = 10;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The BUSK button in the top bar: tap to crossfade to the busk and back; shows the fade as it happens. */
function BuskButton({ S, a }: { S: Snap; a: Acts }) {
  const L = useLumen(); useNow();
  const lvl = L.engine.buskLevel, on = S.on;
  const text = lvl >= 0.999 ? 'BUSK ON' : lvl <= 0.001 ? 'BUSK' : `${Math.round(lvl * 100)}%`;
  return (
    <div className="busk-go" role="group" aria-label="Busk">
      <button className={'busk-btn' + (on ? ' on' : '')} onClick={() => a.setOn(!on)} title={on ? 'Fade back to the cues' : 'Fade from the cues to what you busk'}>
        <i style={{ width: `${lvl * 100}%` }} /><span>{text}</span>
      </button>
      <button className="busk-fade" onClick={() => a.setFade(S.fade === 2 ? 5 : 2)} title="Fade time — click to change">{S.fade} s</button>
      <button className="busk-clear" onClick={() => a.clear()} title="Clear the busk: colours, levels and effects">Clear</button>
    </div>
  );
}

const winIcon: Partial<Record<BuskWinType, LucideIcon>> = { effects: Waves, ideas: Sparkles, groups: Boxes, lights: Lightbulb, stage: MapIcon, colour: Palette, positions: Crosshair, beam: ZoomIn, tempo: Timer, faders: SlidersVertical, looks: Eye, presets: Bookmark, masters: SlidersHorizontal, master: SlidersVertical };
/** Pick a window to add (in the clicked cell, or the first space it fits). */
function AddWindow({ at, onPick, onClose, have }: { at: { c: number; r: number } | null; onPick: (t: BuskWinType) => void; onClose: () => void; have: BuskWinType[] }) {
  return (
    <div className="busk-addwin" onPointerDown={(e) => e.stopPropagation()}>
      <div className="baw-head"><b>Add a window</b><small>{at ? 'it goes where you clicked' : 'it goes in the first space it fits'}</small><span /><button className="bw-x" onClick={onClose} aria-label="Close"><X size={14} /></button></div>
      <div className="baw-list">
        {addableWins.map((t) => { const I = winIcon[t] || Plus; return (
          <button key={t} onClick={() => onPick(t)}>
            <span className="baw-ic"><I size={16} /></span>
            <span className="baw-t"><b>{winTitles[t]}{have.includes(t) && <em>on the page</em>}</b><small>{winInfo[t]}</small></span>
          </button>
        ); })}
      </div>
    </div>
  );
}

function winSub(S: Snap, sel: number, t: BuskWinType) {
  const ly = winLayer[t];
  if (ly) { const l = S.layers[ly]; return !l.on ? 'off' : l.fx ? `${S.fxNames[l.fx.type]} · ${l.fx.count} lights` : l.running ? `${l.running} running` : sel ? 'pick an effect' : 'select lights'; }
  if (t === 'lights' || t === 'groups' || t === 'stage') return sel ? `${sel} selected` : 'select';
  if (t === 'colour' || t === 'beam') return sel ? 'for the selection' : 'select lights first';
  if (t === 'masters' || t === 'effects') return S.fxCount ? `${S.fxCount} running` : sel ? `${sel} selected` : 'select lights';
  if (t === 'ideas') return sel ? `on ${sel} selected` : 'on every light';
  return '';
}

/** ⋯ on a window: its size in cells, zoom inside, lock. Move it by dragging its title. */
function WinSettings({ w, onClose }: { w: BuskWin; onClose: () => void }) {
  const [mw, mh] = minCells[w.type];
  const size = (dw: number, dh: number) => { const spot = { c: w.c, r: w.r, w: clamp(w.w + dw, mw, COLS - w.c), h: clamp(w.h + dh, mh, ROWS - w.r) }; if (!buskLayout.place(w.id, spot)) window.alert('There isn’t room — move the window next to it first.'); };
  return (
    <div className="bw-settings" onPointerDown={(e) => e.stopPropagation()}>
      <div className="bws-head"><strong>{winTitles[w.type]}</strong><button className="bw-x" onClick={onClose} aria-label="Close settings"><X size={13} /></button></div>
      <div className="bws-row"><span>Width</span><div className="bws-step"><button onClick={() => size(-1, 0)} disabled={w.w <= mw}><Minus size={13} /></button><b>{w.w} col{w.w === 1 ? '' : 's'}</b><button onClick={() => size(1, 0)} disabled={w.c + w.w >= COLS}><Plus size={13} /></button></div></div>
      <div className="bws-row"><span>Height</span><div className="bws-step"><button onClick={() => size(0, -1)} disabled={w.h <= mh}><Minus size={13} /></button><b>{w.h} row{w.h === 1 ? '' : 's'}</b><button onClick={() => size(0, 1)} disabled={w.r + w.h >= ROWS}><Plus size={13} /></button></div></div>
      <div className="bws-row"><span>Zoom</span><div className="busk-seg">{[0.75, 1, 1.25, 1.5].map((s) => <button key={s} className={(w.scale || 1) === s ? 'on' : ''} onClick={() => buskLayout.patch(w.id, { scale: s })}>{Math.round(s * 100)}%</button>)}</div></div>
      <label className="check bws-lock"><input type="checkbox" checked={!!w.locked} onChange={(e) => buskLayout.patch(w.id, { locked: e.target.checked })} />Lock this window</label>
      <p className="bws-note">Drag the title bar to move it; it snaps to the grid.</p>
    </div>
  );
}

/** A vertical fader you drag (0..1). Double-click puts it back to its default. */
export function VFader({ value, onChange, label, display, tone, onReset, children }: { value: number; onChange: (v: number, done: boolean) => void; label: string; display?: string; tone?: string; onReset?: () => void; children?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const at = (y: number) => { const r = ref.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, 1 - (y - r.top) / r.height)); };
  const down = (e: React.PointerEvent) => {
    e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onChange(at(e.clientY), false);
    const mv = (m: PointerEvent) => onChange(at(m.clientY), false);
    const up = (m: PointerEvent) => { onChange(at(m.clientY), true); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };
  return (
    <div className="vf">
      <span className="vf-v">{display ?? Math.round(value * 100)}</span>
      <div className="vf-track" ref={ref} onPointerDown={down} onDoubleClick={onReset} title={onReset ? 'Double-click to reset' : undefined} role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'ArrowUp') onChange(Math.min(1, value + 0.05), true); if (e.key === 'ArrowDown') onChange(Math.max(0, value - 0.05), true); }}>
        <i style={{ height: `${value * 100}%`, background: tone }} />
      </div>
      <span className="vf-l">{label}</span>
      {children}
    </div>
  );
}

/** Drag across (0..1). */
function HBar({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const at = (x: number) => { const r = ref.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)); };
  return (
    <div className="hbar" ref={ref} role="slider" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}
      onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); onChange(at(e.clientX)); }}
      onPointerMove={(e) => { if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) onChange(at(e.clientX)); }}>
      <i style={{ width: `${value * 100}%` }} />
    </div>
  );
}

/** XY pad: pan across, tilt up (0..1 each). */
function XYPad({ x, y, onChange, label }: { x: number; y: number; onChange: (x: number, y: number) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const at = (e: { clientX: number; clientY: number }) => { const r = ref.current!.getBoundingClientRect(); onChange(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height))); };
  return (
    <div className="xy" ref={ref} aria-label={label} role="application"
      onPointerDown={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); at(e); }}
      onPointerMove={(e) => { if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) at(e); }}>
      <i style={{ left: `${x * 100}%`, top: `${(1 - y) * 100}%` }} />
      <span>Pan / tilt</span>
    </div>
  );
}

/** The spread strip: one dot per light, pulsing live; drag across it to set how much the effect spreads. */
function SpreadStrip({ layer, S, a }: { layer: BuskLayer; S: Snap; a: Acts }) {
  const pv = S.layers[layer].preview, box = useRef<HTMLDivElement>(null);
  const n = pv ? Math.min(32, pv.lights.length) : 0;
  useEffect(() => {
    if (!pv) return;
    let raf = 0;
    const loop = () => {
      const t = performance.now() / 1000, dots = box.current?.children;
      if (dots) for (let i = 0; i < dots.length; i++) { const k = Math.floor((i * pv.lights.length) / dots.length); (dots[i] as HTMLElement).style.opacity = String(0.12 + 0.88 * Math.max(0, Math.min(1, previewDot(pv, k, t)))); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [pv]);
  const set = (e: React.PointerEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); a.layerSpread(layer, Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); };
  return (
    <div className="spread-strip" title="Drag across to set the spread" onPointerDown={(e) => { if (!pv) return; e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); set(e); }} onPointerMove={(e) => { if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) set(e); }}>
      {pv ? <div className="ss-dots" ref={box}>{Array.from({ length: n }, (_, i) => <i key={i} />)}</div> : <span>Spread preview — start an effect</span>}
      {pv && <small>{S.layers[layer].params.spread[1]}</small>}
    </div>
  );
}

function LayerBody({ layer, S, a }: { layer: BuskLayer; S: Snap; a: Acts }) {
  const l = S.layers[layer], fx = l.fx, [slot, setSlot] = useState<0 | 1>(0);
  return (
    <div className="bk-layer">
      <div className="bk-tiles fx">{layerTypes[layer].map((t) => <button key={t} className={'bk-tile' + (fx?.type === t ? ' on' : '')} onClick={() => a.layerType(layer, t)}><b>{S.fxNames[t]}</b></button>)}</div>
      <div className="bk-row">
        <button className={'bk-chip' + (l.on ? ' on' : '')} onClick={() => a.layerOn(layer, !l.on)}>{l.on ? 'On' : 'Off'}</button>
        <button className={'bk-chip' + (fx?.beats != null ? ' on' : '')} disabled={!fx} onClick={() => a.layerBeats(layer, fx?.beats != null ? null : 1)}>Sync</button>
        {S.beats.map((b) => <button key={b} className={'bk-chip sm' + (fx?.beats === b ? ' on' : '')} disabled={!fx} onClick={() => a.layerBeats(layer, b)}>{b === 0.25 ? '¼' : b === 0.5 ? '½' : b}</button>)}
        <button className="bk-chip" disabled={!l.running} onClick={() => a.layerStop(layer)}>Stop</button>
      </div>
      <div className="bk-pats" role="group" aria-label="Spread pattern">{patterns.map(([k, t]) => <button key={k} className={'bk-chip sm' + (fx?.pattern === k ? ' on' : '')} disabled={!fx} onClick={() => a.layerPattern(layer, k)}>{k === 'random' ? <><Dices size={12} />{t}</> : t}</button>)}</div>
      <SpreadStrip layer={layer} S={S} a={a} />
      {layer === 'colour' && (
        <div className="bk-ab">
          {[0, 1].map((k) => <button key={k} className={'bk-abs' + (slot === k ? ' on' : '')} style={{ background: fx?.colors[k] || '#333' }} disabled={!fx} onClick={() => setSlot(k as 0 | 1)}>{k ? 'B' : 'A'}</button>)}
          <div className="bk-minis">{S.colours.map(([n, c]) => <button key={n} style={{ background: c }} disabled={!fx} aria-label={`Colour ${slot ? 'B' : 'A'}: ${n}`} title={n} onClick={() => a.layerColor('colour', slot, c)} />)}</div>
        </div>
      )}
      <div className="bk-faders">
        {S.layerParams.map((p) => <VFader key={p.key} label={p.label} value={l.params[p.key][0]} display={l.params[p.key][1]} onChange={(v) => a.layerParam(layer, p.key, v)} onReset={p.key === 'level' ? () => a.layerParam(layer, 'level', 1) : undefined} />)}
        {layer === 'pan' && <XYPad x={S.panTilt?.pan ?? 0.5} y={S.panTilt?.tilt ?? 0.5} onChange={(x, y) => a.panTilt(x, y)} label="Pan and tilt of the selected movers" />}
      </div>
    </div>
  );
}

function MasterBody({ S, a }: { S: Snap; a: Acts }) {
  const L = useLumen(); useNow();
  const lvl = L.engine.buskLevel;
  return (
    <div className="bk-master">
      <strong>{lvl >= 0.999 ? 'ON' : lvl <= 0.001 ? 'OFF' : `${Math.round(lvl * 100)}%`}</strong>
      <div className="bk-fader"><VFader value={lvl} onChange={(v, d) => a.setLevel(v, d)} label="Busk" display="" tone="var(--lime)" /></div>
      <div className="bk-seg" role="group" aria-label="Fade time">{[2, 5].map((s) => <button key={s} className={S.fade === s ? 'on' : ''} onClick={() => a.setFade(s)}>{s} s</button>)}</div>
      <button className={'bk-toggle' + (S.on ? ' on' : '')} onClick={() => a.setOn(!S.on)}>{S.on ? 'Back to cues' : 'Busk'}</button>
      <p>{lvl <= 0.001 ? (S.taken && S.owned ? `${S.owned} light${S.owned > 1 ? 's' : ''} live · the rest on cues` : 'Cues on stage') : lvl >= 0.999 ? 'Cues faded out — held underneath' : S.on ? 'Fading to busk…' : 'Fading back to cues…'}</p>
      <button className="bk-clear" onClick={() => a.clear()}>Clear busk</button>
    </div>
  );
}

function TempoBody({ a }: { a: Acts }) {
  const L = useLumen(), now = useNow();
  const beat = ((((now - L.tempo.anchor) / 60000) * L.tempo.bpm) % 4 + 4) % 4;
  return (
    <div className="bk-tempo">
      <div className="bk-beats">{[0, 1, 2, 3].map((i) => <i key={i} className={Math.floor(beat) === i && beat % 1 < 0.25 ? 'on' : ''} />)}</div>
      <div className="bk-bpm"><button onClick={() => a.bpm(Math.round(L.tempo.bpm) - 1)} aria-label="Slower"><Minus size={18} /></button><strong>{Math.round(L.tempo.bpm)}</strong><button onClick={() => a.bpm(Math.round(L.tempo.bpm) + 1)} aria-label="Faster"><Plus size={18} /></button></div>
      <button className="bk-tap" onClick={() => a.tap()}>TAP</button>
      <div className="bk-row"><button className="bk-chip" onClick={() => a.bpm(L.tempo.bpm / 2)}>½×</button><button className="bk-chip" onClick={() => a.bpm(L.tempo.bpm * 2)}>2×</button><button className={'bk-chip' + (L.audio.listening ? ' on' : '')} onClick={() => L.audio.toggle()}>{L.audio.listening ? 'Following audio' : 'Follow audio'}</button></div>
    </div>
  );
}

/** Lights: tap to select one, drag across tiles to select a run. */
function LightsBody({ S, a }: { S: Snap; a: Acts }) {
  const sel = new Set(S.selected), drag = useRef<{ start: number; moved: boolean; add: boolean } | null>(null);
  const idAt = (x: number, y: number) => { const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('[data-l]') as HTMLElement | null; return el ? Number(el.dataset.l) : null; };
  const range = (a0: number, b0: number) => { const ids = S.lights.map((f) => f.id), i = ids.indexOf(a0), j = ids.indexOf(b0); return i < 0 || j < 0 ? [] : ids.slice(Math.min(i, j), Math.max(i, j) + 1); };
  return (
    <div className="bk-lights">
      <div className="bk-row"><button className="bk-chip" onClick={() => a.selectAll()}>All</button><button className="bk-chip" onClick={() => a.selectNone()}>None</button><span className="bk-hint">drag across to select a run</span></div>
      <div className="bk-tiles small"
        onPointerDown={(e) => { const id = idAt(e.clientX, e.clientY); if (id == null) return; e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { start: id, moved: false, add: e.shiftKey || e.metaKey }; }}
        onPointerMove={(e) => { const d = drag.current; if (!d) return; const id = idAt(e.clientX, e.clientY); if (id == null || (id === d.start && !d.moved)) return; d.moved = true; a.selectLights(range(d.start, id), d.add); }}
        onPointerUp={() => { const d = drag.current; drag.current = null; if (d && !d.moved) a.toggleLight(d.start); }}>
        {S.lights.map((f) => <button key={f.id} data-l={f.id} className={'bk-tile' + (sel.has(f.id) ? ' on' : '')} title={f.name}><b><i className="bk-dot" style={{ background: f.col }} />{f.fid}</b></button>)}
      </div>
    </div>
  );
}

/** The stage from above (as the audience sees it): select lights, see where the movers can reach, tap to aim. */
export function StageBody({ a }: { a: Acts }) {
  const L = useLumen(), P = stagePlan(L), box = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'select' | 'aim'>('select');
  const [band, setBand] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const sx = (x: number) => ((x - P.x0) / (P.x1 - P.x0)) * 100, sy = (z: number) => ((z - P.z0) / (P.z1 - P.z0)) * 100;
  const sel = new Set(P.selected);
  const local = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); return { u: (e.clientX - r.left) / r.width, v: (e.clientY - r.top) / r.height }; };
  return (
    <div className="bk-stage">
      <div className="bk-row">
        <div className="bk-seg inline" role="group" aria-label="Stage mode"><button className={mode === 'select' ? 'on' : ''} onClick={() => setMode('select')}>Select</button><button className={mode === 'aim' ? 'on' : ''} onClick={() => setMode('aim')}>Aim</button></div>
        <span className="bk-hint">{mode === 'select' ? 'tap lights, or drag a box round them' : P.movers ? `tap the floor to point ${P.movers} mover${P.movers > 1 ? 's' : ''}` : 'select moving lights first'}</span>
      </div>
      <div className={'stage-plan' + (mode === 'aim' ? ' aiming' : '')} ref={box} style={{ aspectRatio: `${P.x1 - P.x0} / ${P.z1 - P.z0}` }}
        onPointerDown={(e) => {
          const p = local(e);
          if (mode === 'aim') { e.preventDefault(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); a.aim(P.x0 + p.u * (P.x1 - P.x0), P.z0 + p.v * (P.z1 - P.z0)); return; }
          if ((e.target as HTMLElement).closest('[data-f]')) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setBand({ x0: p.u, y0: p.v, x1: p.u, y1: p.v });
        }}
        onPointerMove={(e) => {
          if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return;
          const p = local(e);
          if (mode === 'aim') { a.aim(P.x0 + p.u * (P.x1 - P.x0), P.z0 + p.v * (P.z1 - P.z0)); return; }
          setBand((b) => (b ? { ...b, x1: p.u, y1: p.v } : b));
        }}
        onPointerUp={(e) => {
          if (!band) return;
          const [u0, u1] = [Math.min(band.x0, band.x1), Math.max(band.x0, band.x1)], [v0, v1] = [Math.min(band.y0, band.y1), Math.max(band.y0, band.y1)];
          setBand(null);
          if (u1 - u0 < 0.01 && v1 - v0 < 0.01) { if (!e.shiftKey) a.selectNone(); return; }
          const ids = P.lights.filter((f) => { const u = sx(f.x) / 100, v = sy(f.z) / 100; return u >= u0 && u <= u1 && v >= v0 && v <= v1; }).map((f) => f.id);
          a.selectLights(ids, e.shiftKey || e.metaKey);
        }}>
        {P.reach && <div className="reach" style={{ gridTemplateColumns: `repeat(${P.cols}, 1fr)` }}>{Array.from(P.reach, (c, i) => <i key={i} className={'r' + c} />)}</div>}
        <div className="stage-deck" style={{ left: `${sx(-P.W / 2)}%`, width: `${sx(P.W / 2) - sx(-P.W / 2)}%`, top: `${sy(-P.D)}%`, height: `${sy(P.apron || 0) - sy(-P.D)}%` }}><span>UPSTAGE</span><span>DOWNSTAGE · audience</span></div>
        {P.aim && <span className="aim-mark" style={{ left: `${sx(P.aim.x)}%`, top: `${sy(P.aim.z)}%` }} />}
        {P.aim && <svg className="stage-lines" viewBox="0 0 100 100" preserveAspectRatio="none">{P.lights.filter((f) => f.mover && sel.has(f.id)).map((f) => <line key={f.id} x1={sx(f.x)} y1={sy(f.z)} x2={sx(P.aim!.x)} y2={sy(P.aim!.z)} />)}</svg>}
        {P.lights.map((f) => (
          <button key={f.id} data-f={f.id} className={'pl' + (sel.has(f.id) ? ' on' : '') + (f.mover ? ' mover' : '')} style={{ left: `${sx(f.x)}%`, top: `${sy(f.z)}%`, '--c': f.col } as React.CSSProperties} title={f.name}
            onPointerDown={(e) => { if (mode === 'aim') return; e.stopPropagation(); }} onClick={(e) => { if (mode === 'aim') return; if (e.shiftKey || e.metaKey) a.toggleLight(f.id); else a.selectLights([f.id]); }}>
            <i />{f.fid}
          </button>
        ))}
        {band && <span className="band" style={{ left: `${Math.min(band.x0, band.x1) * 100}%`, top: `${Math.min(band.y0, band.y1) * 100}%`, width: `${Math.abs(band.x1 - band.x0) * 100}%`, height: `${Math.abs(band.y1 - band.y0) * 100}%` }} />}
      </div>
      {P.reach && <div className="reach-key"><span><i className="r2" />all selected reach</span><span><i className="r1" />some reach</span><span><i className="r0" />out of reach</span></div>}
    </div>
  );
}

function WinBody({ type, S, a }: { type: BuskWinType; S: Snap; a: Acts }) {
  const L = useLumen();
  const sel = new Set(S.selected);
  const ly = winLayer[type];
  if (ly) return <LayerBody layer={ly} S={S} a={a} />;
  switch (type) {
    case 'master': return <MasterBody S={S} a={a} />;
    case 'effects': return <EffectsBody S={S} a={a} />;
    case 'ideas': return <IdeasBody S={S} a={a} />;
    case 'masters': return (
      <div className="bk-faders masters">
        {S.masterFaders.map((m) => {
          const [v, t] = S.masters[m.key as MasterKey], isL = m.key in layerWin;
          return (
            <VFader key={m.key} label={m.label} value={v} display={t} onChange={(x) => a.master(m.key as MasterKey, x)} onReset={() => a.master(m.key as MasterKey, masterDefault(m.key as MasterKey))} tone={isL && !S.layerOn[m.key as BuskLayer] ? 'var(--faint)' : undefined}>
              {isL ? <button className={'vf-on' + (S.layerOn[m.key as BuskLayer] ? ' on' : '')} onClick={() => a.layerOn(m.key as BuskLayer, !S.layerOn[m.key as BuskLayer])}>{S.layerOn[m.key as BuskLayer] ? 'On' : 'Off'}</button> : <button className="vf-on" onClick={() => a.masterReset(m.key as MasterKey)}>Reset</button>}
            </VFader>
          );
        })}
      </div>
    );
    case 'faders': {
      const left = S.groups.filter((g) => !S.faders.some((f) => f.id === g.id));
      const pick = (e: React.MouseEvent) => L.openMenu(e, 'Add a fader for', left.length ? left.map((g) => ({ label: g.name, run: () => a.faderAdd(g.id) })) : [{ label: S.groups.length ? 'Every group already has a fader' : 'Make a group first (Groups screen)', run: () => {} }]);
      return (
        <div className="bk-faders masters grp-faders">
          {S.faders.map((f) => (
            <div key={f.id} className="gf" onContextMenu={(e) => L.openMenu(e, f.name, [{ label: 'Full', run: () => a.groupMaster(f.id, 1) }, { label: 'Half', run: () => a.groupMaster(f.id, 0.5) }, { label: 'Out', run: () => a.groupMaster(f.id, 0) }, 'sep', { label: 'Take this fader off', run: () => a.faderRemove(f.id) }])}>
              <VFader label={f.name} value={f.master} display={`${Math.round(f.master * 100)}%`} tone={f.color} onChange={(v) => a.groupMaster(f.id, v)} onReset={() => a.groupMaster(f.id, 1)} />
            </div>
          ))}
          <button className="gf-add" onClick={pick} onContextMenu={pick} title="Add a master fader for a group" aria-label="Add a fader"><Plus size={18} /><span>Add</span></button>
        </div>
      );
    }
    case 'groups': return (
      <div className="bk-tiles">
        {S.groups.map((g) => { const on = g.ids.length > 0 && g.ids.every((id) => sel.has(id)); return (
          <div key={g.id} className={'bk-tile grp' + (on ? ' on' : '')} style={{ '--c': g.color } as React.CSSProperties}>
            <button onContextMenu={(e) => L.openMenu(e, g.name, [{ label: 'Add / take out', run: () => a.selectGroup(g.id) }, { label: 'Just this group', run: () => a.selectGroup(g.id, true) }, 'sep', { label: 'Level full', run: () => a.groupLevel(g.id, 1) }, { label: 'Level half', run: () => a.groupLevel(g.id, 0.5) }, { label: 'Level out', run: () => a.groupLevel(g.id, 0) }])} onClick={() => a.selectGroup(g.id)} onDoubleClick={() => a.selectGroup(g.id, true)} title="Tap to add or take out · double-click for just this group"><b>{g.name}</b></button>
            <HBar value={g.level} onChange={(v) => a.groupLevel(g.id, v)} label={`${g.name} level`} />
          </div>
        ); })}
        {!S.groups.length && <p className="muted-note">No groups yet — make them on the Groups screen.</p>}
      </div>
    );
    case 'positions': return <div className="bk-tiles squares">{S.positions.map((p) => <button key={p.id} className="bk-tile" onClick={() => a.position(p.id)}><b>{p.name}</b></button>)}</div>;
    case 'lights': return <LightsBody S={S} a={a} />;
    case 'colour': return (
      <div className="bk-tiles swatches">
        {S.colours.map(([n, c]) => <button key={n} className="bk-swatch" style={{ background: c }} onClick={() => a.colour(c)} aria-label={n} title={n}><span>{n}</span></button>)}
        <label className="bk-swatch wheel" title="Any colour"><input type="color" onChange={(e) => a.colour(e.target.value)} aria-label="Any colour" /><span>Any…</span></label>
      </div>
    );
    case 'beam': return <div className="bk-faders">{S.beamList.map((b) => <VFader key={b.attr} label={b.label} value={S.beam[b.attr] ?? 0} onChange={(v) => a.beam(b.attr, v)} />)}</div>;
    case 'tempo': return <TempoBody a={a} />;
    case 'looks': {
      const looks = L.show.looks.filter((l) => l.showId === L.show.activeShow);
      return <div className="bk-tiles">{looks.map((l) => <button key={l.id} className="bk-tile" style={{ '--c': l.color } as React.CSSProperties} onClick={() => a.look(l.id)}><b>{l.name}</b></button>)}{!looks.length && <p className="muted-note">No looks yet.</p>}</div>;
    }
    case 'presets': return (
      <div className="bk-tiles">
        {S.presets.map((p) => <div key={p.id} className="bk-tile grp"><button onContextMenu={(e) => L.openMenu(e, p.name, [{ label: 'Recall', run: () => a.presetRecall(p.id) }, { label: 'Update with the busk as it is now', run: () => { a.presetDelete(p.id); a.presetSave(p.name); } }, 'sep', { label: `Delete ${p.name}`, danger: true, run: () => { if (window.confirm(`Delete the busk preset “${p.name}”?`)) a.presetDelete(p.id); } }])} onClick={() => a.presetRecall(p.id)}><b>{p.name}</b><small>tap to recall</small></button><button className="bk-del" onClick={() => { if (window.confirm(`Delete “${p.name}”?`)) a.presetDelete(p.id); }} aria-label={`Delete ${p.name}`}><X size={12} /></button></div>)}
        <button className="bk-tile add" onClick={() => { const n = window.prompt('Name this busk preset', `Preset ${S.presets.length + 1}`); if (n != null) a.presetSave(n); }}><b>+ Save</b></button>
      </div>
    );
    case 'stage': return <StageBody a={a} />;
    default: return null;
  }
}

// ---------------------------------------------------------------- Effects window: a list, and Add effect at the bottom
const kindIcon: Record<FxKind, LucideIcon> = { intensity: Sun, colour: Palette, panTilt: Move, pan: MoveHorizontal, tilt: MoveVertical, zoom: ZoomIn, focus: Focus, iris: Aperture, frost: Cloud, goboRotation: Waves, channel: SlidersHorizontal };
const beatList: [number, string][] = [[0.25, '¼'], [0.5, '½'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16']];
type FxRowData = Snap['effects'][number];

/** A labelled drag-across slider (0..1). */
function Slide({ label, value, text, onChange }: { label: string; value: number; text: string; onChange: (v: number) => void }) {
  return <div className="fx-slide"><span>{label}</span><HBar value={value} onChange={onChange} label={label} /><b>{text}</b></div>;
}

/** A tiny drawing of a shape (two cycles). */
function ShapeIcon({ path, live }: { path: string; live?: boolean }) {
  return <svg className={'fx-shape' + (live ? ' live' : '')} viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden><path d={path} /></svg>;
}

/** Dots, one a light, showing the effect running across them. */
function FxDots({ e }: { e: FxRowData }) {
  const box = useRef<HTMLDivElement>(null), pv = e.preview, n = pv ? Math.min(24, pv.lights.length) : 0;
  useEffect(() => {
    if (!pv) return;
    let raf = 0;
    const loop = () => {
      const t = performance.now() / 1000, dots = box.current?.children;
      if (dots) for (let i = 0; i < dots.length; i++) { const k = Math.floor((i * pv.lights.length) / dots.length); (dots[i] as HTMLElement).style.opacity = e.off ? '0.15' : String(0.12 + 0.88 * Math.max(0, Math.min(1, previewDot(pv, k, t)))); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [pv, e.off]);
  return <div className="fx-dots" ref={box}>{Array.from({ length: n }, (_, i) => <i key={i} style={e.kind === 'colour' ? { background: i % 2 ? e.colors[1] : e.colors[0] } : undefined} />)}</div>;
}

function FxRow({ e, open, onOpen, S, a }: { e: FxRowData; open: boolean; onOpen: () => void; S: Snap; a: Acts }) {
  const Icon = kindIcon[e.kind] || Waves, [slot, setSlot] = useState<0 | 1>(0);
  const shapes = S.kinds.find((k) => k.key === e.kind)?.shapes || [];
  const speed = e.beats != null ? `${beatList.find((b) => b[0] === e.beats)?.[1] ?? e.beats} beat${e.beats === 1 || (e.beats ?? 0) < 1 ? '' : 's'}` : `${e.speed.toFixed(2)} Hz`;
  return (
    <div className={'fx-row' + (open ? ' open' : '') + (e.off ? ' off' : '') + (e.mine ? ' mine' : '')}>
      <div className="fx-top" onClick={onOpen}>
        <span className="fx-ic"><Icon size={15} /></span>
        <span className="fx-name"><b>{e.kindLabel}<em>{e.shapeLabel}</em></b><small>{e.count} light{e.count === 1 ? '' : 's'} · {speed}</small></span>
        <FxDots e={e} />
        <button className={'fx-pow' + (e.off ? '' : ' on')} onClick={(ev) => { ev.stopPropagation(); a.fxOff(e.id, !e.off); }} aria-label={e.off ? 'Turn on' : 'Turn off'} title={e.off ? 'Turn on' : 'Turn off'}><Power size={13} /></button>
        <button className="fx-del" onClick={(ev) => { ev.stopPropagation(); a.fxRemove(e.id); }} aria-label="Remove effect" title="Remove"><X size={14} /></button>
      </div>
      {open && (
        <div className="fx-more">
          <div className="fx-chips">{shapes.map(([k, t, path]) => <button key={k} className={e.shape === k ? 'on' : ''} onClick={() => a.fxShape(e.id, k)}><ShapeIcon path={path} />{t}</button>)}</div>
          <div className="fx-speed"><span>Speed</span><div className="fx-seg">{beatList.map(([b, t]) => <button key={b} className={e.beats === b ? 'on' : ''} onClick={() => a.fxBeats(e.id, b)}>{t}</button>)}</div><small>beats</small></div>
          <Slide label="Size" value={e.size} text={`${Math.round(e.size * 100)}%`} onChange={(v) => a.fxSize(e.id, v)} />
          <Slide label="Spread" value={e.spread} text={e.spread < 0.01 ? 'together' : `${Math.round(e.spread * 100)}%`} onChange={(v) => a.fxSpread(e.id, v)} />
          <label className="fx-pat"><span>Pattern</span>
            <select value={e.pattern} onChange={(ev) => a.fxPattern(e.id, ev.target.value as PatternKey)}>{S.patterns.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
          </label>
          {e.kind === 'colour' && e.shape !== 'rainbow' && (
            <div className="bk-ab">
              {[0, 1].map((k) => <button key={k} className={'bk-abs' + (slot === k ? ' on' : '')} style={{ background: e.colors[k] }} onClick={() => setSlot(k as 0 | 1)}>{k ? 'B' : 'A'}</button>)}
              <div className="bk-minis">{S.colours.map(([n, c]) => <button key={n} style={{ background: c }} aria-label={`Colour ${slot ? 'B' : 'A'}: ${n}`} title={n} onClick={() => a.fxColor(e.id, slot, c)} />)}</div>
            </div>
          )}
          <div className="fx-foot">
            <button disabled={!S.selected.length} onClick={() => a.fxRetarget(e.id)} title="Put this effect on the lights selected now"><Crosshair size={13} />Use the selected lights</button>
            <span />
            <button className="danger" onClick={() => a.fxRemove(e.id)}>Remove</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Add effect: pick what moves, then the shape. */
function AddFx({ S, a, onDone }: { S: Snap; a: Acts; onDone: (id: number | null) => void }) {
  const [kind, setKind] = useState<FxKind | null>(null);
  const sel = S.selected.length, k = S.kinds.find((x) => x.key === kind);
  return (
    <div className="fx-add-panel">
      <div className="fx-add-head">
        {kind ? <button className="fx-back" onClick={() => setKind(null)}><ChevronLeft size={15} />{k?.label}</button> : <b>{sel ? `Add an effect to ${sel} light${sel === 1 ? '' : 's'}` : 'Select some lights first'}</b>}
        <span />
        <button className="bw-x" onClick={() => onDone(null)} aria-label="Cancel"><X size={14} /></button>
      </div>
      {!kind ? (
        <div className="fx-kinds">
          {S.kinds.map((x) => { const I = kindIcon[x.key] || Waves; return (
            <button key={x.key} disabled={!x.can} onClick={() => setKind(x.key)} title={x.can ? `${x.can} of the selected lights can` : 'None of the selected lights can'}>
              <I size={18} /><b>{x.label}</b><small>{x.can ? x.hint : sel ? 'not on these lights' : x.hint}</small>
            </button>
          ); })}
        </div>
      ) : (
        <div className="fx-shapes">
          {k?.shapes.map(([key, t, path]) => <button key={key} onClick={() => onDone(a.fxAdd(kind, key))}><ShapeIcon path={path} live /><b>{t}</b></button>)}
        </div>
      )}
    </div>
  );
}

/** One-tap effects: label, what moves, shape, beats per cycle. */
const QUICK: [string, FxKind, string, number | undefined][] = [['Pulse', 'intensity', 'wave:pulse', 1], ['Breathe', 'intensity', 'wave:sine', 4], ['Chase', 'intensity', 'chase', 1], ['Strobe', 'intensity', 'wave:square', 0.25], ['Rainbow', 'colour', 'rainbow', 8], ['Colour chase', 'colour', 'colorChase', 1], ['Circle', 'panTilt', 'circle', 4], ['Figure 8', 'panTilt', 'figure8', 8], ['Ballyhoo', 'panTilt', 'ballyhoo', 4], ['Zoom', 'zoom', 'wave:sine', 4]];
function EffectsBody({ S, a }: { S: Snap; a: Acts }) {
  const [open, setOpen] = useState<number | null>(null), [adding, setAdding] = useState(false);
  const sel = S.selected.length;
  return (
    <div className="fxl">
      <div className="fxq" role="group" aria-label="Quick effects">
        {QUICK.map(([label, kind, shape, beats]) => { const on = S.effects.some((e) => e.kind === kind && e.shape === shape); return <button key={label} className={on ? 'on' : ''} onClick={() => a.fxQuick(kind, shape, beats)} title={`${label} on ${sel ? 'the selection' : 'every light'} — tap again to stop`}>{label}</button>; })}
      </div>
      <div className="fxl-list">
        {!S.effects.length && !adding && <div className="fxl-empty"><Waves size={22} /><b>No effects yet</b><span>Select some lights, then <em>Add effect</em> — or tap an Instant look.</span></div>}
        {S.effects.map((e) => <FxRow key={e.id} e={e} S={S} a={a} open={open === e.id} onOpen={() => setOpen(open === e.id ? null : e.id)} />)}
      </div>
      {adding
        ? <AddFx S={S} a={a} onDone={(id) => { setAdding(false); if (id != null) setOpen(id); }} />
        : (
          <div className="fxl-bottom">
            <button className="fxl-add" onClick={() => setAdding(true)}><Plus size={16} />Add effect<small>{sel ? `${sel} selected` : 'select lights first'}</small></button>
            <button className="fxl-add fxl-ai" disabled={S.gen.busy} onClick={() => a.fxAi()} title="A fresh set of effects for the selected lights (or every light). Colours, levels and where the lights point are left alone."><Sparkles size={16} />{S.gen.busy ? 'Making…' : 'AI effects'}<small>{genLooks.ai ? 'from Claude' : 'built-in generator · turn on AI in Looks'}</small></button>
            {S.fxCount > 0 && <button className="fxl-stop" onClick={() => a.fxStop()}>Stop all</button>}
          </div>
        )}
    </div>
  );
}

/** Looks: describe one in a few words and get four (from Claude with a key, otherwise made offline); tap one to put it on. */
function IdeasBody({ S, a }: { S: Snap; a: Acts }) {
  const ai = useCan('ai_help');
  useSyncExternalStore(genLooks.subscribe, () => genLooks.version, () => 0);
  useSyncExternalStore(lookUse.subscribe, () => lookUse.version, () => 0);
  useSyncExternalStore(lookParts.subscribe, () => lookParts.version, () => 0);
  const [text, setText] = useState(''), [keyOpen, setKeyOpen] = useState(false), [key, setKey] = useState(''), [moreQuick, setMoreQuick] = useState(false);
  const G = S.gen, busy = genLooks.busy;
  const go = (t = text) => { if (!busy) a.generate(t); };
  if (!ai) return <div className="gen"><Locked feature="ai_help" inline><span /></Locked></div>;
  return (
    <div className="gen">
      <form className="gen-ask" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Describe a look — “moody blue ballad”, “neon drop”…" aria-label="Describe a look" />
        <button type="submit" disabled={busy}>{busy ? <span className="gen-spin" /> : <Sparkles size={14} />}{busy ? 'Making…' : 'Generate'}</button>
      </form>
      {/* One tap asks for a set of looks in that mood (from Claude when AI is on). */}
      <div className="gen-moods" role="group" aria-label="Ask for looks in a mood">
        {['Moody blue ballad', 'Neon drop', 'Warm sunrise', 'Big rock chorus', 'Cold and still', 'Club strobes', 'Soft and romantic', 'Dark and tense'].map((m) => <button key={m} disabled={busy} onClick={() => { setText(m); go(m); }}>{m}</button>)}
      </div>
      {!genLooks.ai && <button className="gen-turnon" onClick={() => setKeyOpen(true)}><Sparkles size={14} /><span><b>Turn on AI looks</b><small>Looks are being made by the built-in generator. With AI on, Claude designs them for your rig from what you type.</small></span></button>}
      <div className="gen-status">
        {genLooks.ai ? <span className="gen-ai on"><Sparkles size={11} />AI on — Claude</span> : <span className="gen-ai">Offline generator</span>}
        <button onClick={() => setKeyOpen(!keyOpen)}>{genLooks.ai ? 'AI key' : 'Turn on AI'}</button>
        {G.list.length > 0 && <button onClick={() => { if (window.confirm('Clear all generated looks?')) genLooks.set({ list: [] }); }}>Clear</button>}
      </div>
      {keyOpen && (
        <form className="gen-key" onSubmit={async (e) => { e.preventDefault(); const ok = await genLooks.setKey(key); setKey(''); if (ok || !key) setKeyOpen(false); }}>
          <p>Paste an Anthropic API key (console.anthropic.com). It’s saved on this Mac only and used for generating looks. Leave it empty and save to turn AI off.</p>
          <div><input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" autoComplete="off" aria-label="Anthropic API key" /><button type="submit">Save</button></div>
        </form>
      )}
      <div className="gen-use" role="group" aria-label="Which lights the looks use">
        <span>Use</span>
        <button className={S.lookUse.includes('wash') ? 'on' : ''} disabled={!S.rigKinds.wash} onClick={() => a.lookUse('wash')} title="Colour and brightness go on the wash lights">Washes<small>{S.rigKinds.wash}</small></button>
        <button className={S.lookUse.includes('gobo') ? 'on' : ''} disabled={!S.rigKinds.gobo} onClick={() => a.lookUse('gobo')} title="Gobos, movement and beam go on the lights with gobos">Gobos<small>{S.rigKinds.gobo}</small></button>
        <em>{!S.lookUse.length ? 'every light' : S.lookUse.length === 2 ? 'washes colour it, gobo lights move and texture it' : S.lookUse.includes('wash') ? 'only the washes' : 'only the gobo lights'}{S.selected.length ? ' — in the selection' : ''}</em>
      </div>
      <div className="gen-use" role="group" aria-label="What a look is allowed to change">
        <span>Changes</span>
        {lookAllowNames.map(([k, name, what]) => <button key={k} className={S.lookParts.includes(k) ? 'on' : ''} onClick={() => a.lookPart(k)} title={what}>{name}</button>)}
        <em>{S.lookParts.includes('position') ? '' : 'where the lights point stays as it is'}{!S.lookParts.includes('position') && !S.lookParts.includes('effects') ? ' · ' : ''}{S.lookParts.includes('effects') ? '' : 'running effects carry on'}</em>
      </div>
      {G.error && <p className="gen-err">{G.error}</p>}
      <div className="gen-list">
        {G.list.map((g) => (
          <div key={g.id} className="gen-look" onClick={() => a.genApply(g.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') a.genApply(g.id); }} title={`Put “${g.name}” on — from “${g.prompt}”`}>
            <span className="gen-sw" style={{ background: g.colors.length > 1 ? `linear-gradient(135deg, ${g.colors.join(', ')})` : g.colors[0] }} />
            <span className="gen-t"><b>{g.name}{g.by === 'ai' && <em>AI</em>}</b></span>
            <button onClick={(e) => { e.stopPropagation(); a.genSave(g.id); }} title="Save to Busk presets" aria-label={`Save ${g.name}`}><Bookmark size={13} /></button>
            <button onClick={(e) => { e.stopPropagation(); a.genRemove(g.id); }} title="Remove" aria-label={`Remove ${g.name}`}><X size={13} /></button>
          </div>
        ))}
      </div>
      <p className="gen-h">Quick looks{S.ideas.length > 4 && <button className="link-btn" onClick={() => setMoreQuick(!moreQuick)}>{moreQuick ? 'Fewer' : `All ${S.ideas.length}`}</button>}</p>
      <div className="ideas">
        {(moreQuick ? S.ideas : [...S.ideas.filter((x) => x.id === 'surprise'), ...S.ideas.filter((x) => x.id !== 'surprise')].slice(0, 4)).map((x) => (
          <button key={x.id} className={'idea' + (x.id === 'surprise' ? ' surprise' : '')} onClick={() => a.idea(x.id)}>
            <span className="idea-sw" style={{ background: x.colors.length > 2 ? `linear-gradient(135deg, ${x.colors.join(', ')})` : `linear-gradient(135deg, ${x.colors[0]}, ${x.colors[1]})` }}>{x.id === 'surprise' ? <Shuffle size={15} /> : <Sparkles size={13} />}</span>
            <b>{x.name}</b>
          </button>
        ))}
      </div>
    </div>
  );
}
