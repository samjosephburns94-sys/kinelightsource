'use client';
/** The video effects editor (on a video in Media) and the layer that lays the effects over a video preview. */
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, Layers, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { activeProduction, mapProduction, mapTracks } from './acts';
import { useLumen } from './context';
import type { FxLayer, ShowState } from './types';
import { amountText, applyFxDom, BLENDS, FX_KINDS, fxName, fxNow, newLayer, ownLayers, setFxPreview } from './videoFx';

/** Lays the effects over the video before it (put it straight after the <video>, in a box that is position: relative). */
export function FxHost({ video, layers, opacity }: { video: React.RefObject<HTMLVideoElement | null>; /** Missing: whatever is loaded in the player now. */ layers?: FxLayer[]; opacity?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const want = useRef(layers);
  useEffect(() => { want.current = layers; });
  useEffect(() => {
    const go = () => applyFxDom(host.current, video.current, want.current ?? fxNow());
    go(); const t = setInterval(go, 150); return () => clearInterval(t);
  }, [video]);
  useEffect(() => { applyFxDom(host.current, video.current, layers ?? fxNow()); }, [layers, video]);
  return <div ref={host} className="fx-host" aria-hidden style={opacity != null ? { opacity } : undefined} />;
}

const PRESETS: { name: string; layers: () => FxLayer[] }[] = [
  { name: 'Black & white', layers: () => [newLayer('mono'), { ...newLayer('contrast'), amount: 0.6 }] },
  { name: 'B&W + colour', layers: () => [newLayer('mono'), newLayer('colour'), { ...newLayer('contrast'), amount: 0.6 }] },
  { name: 'Old film', layers: () => [newLayer('sepia'), { ...newLayer('contrast'), amount: 0.6 }, newLayer('vignette')] },
  { name: 'Cold night', layers: () => [{ ...newLayer('saturate'), amount: 0.3 }, { ...newLayer('colour'), color: '#1e40af', blend: 'multiply', amount: 0.55 }, { ...newLayer('brightness'), amount: 0.4 }] },
  { name: 'Warm glow', layers: () => [{ ...newLayer('colour'), color: '#f59e0b', blend: 'soft-light', amount: 0.7 }, newLayer('vignette')] },
];

/**
 * Effects for a video: layers in order, top to bottom (each one works on what the ones above it made). On a piece's
 * or a running-order step's video they can be the file's own (the same everywhere it is used) or just for that one.
 */
export function FxEditor({ mediaId, trackId, place, preview }: { mediaId: string; /** The piece (> 0) or running-order step (< 0) this video is on, if any. */ trackId?: number | null; place?: string; /** The layers being edited, for the panel's own preview. */ preview?: (layers: FxLayer[]) => void }) {
  const L = useLumen();
  const show = L.show;
  const own = trackId ? ownLayers(show, trackId) : undefined;
  const scope: 'file' | 'own' = trackId && own !== undefined ? 'own' : 'file';
  const saved = scope === 'own' ? own! : show.videoFx?.[mediaId] || [];
  const [draft, setDraft] = useState<FxLayer[]>(saved);
  const savedSig = JSON.stringify(saved);
  const lastSaved = useRef(savedSig);
  // Saved changed from outside (undo, another scope chosen): take it.
  useEffect(() => { if (savedSig !== lastSaved.current) { lastSaved.current = savedSig; setDraft(JSON.parse(savedSig) as FxLayer[]); } }, [savedSig]);
  const prevRef = useRef(preview);
  useEffect(() => { prevRef.current = preview; });
  useEffect(() => { prevRef.current?.(draft); setFxPreview({ mediaId, trackId: scope === 'own' ? trackId! : null, layers: draft }); }, [draft, mediaId, scope, trackId]);
  useEffect(() => () => setFxPreview(null), []);
  const write = (s: ShowState, layers: FxLayer[] | undefined, sc: 'file' | 'own'): ShowState => {
    if (sc === 'file') { const all = { ...(s.videoFx || {}) }; if (layers && layers.length) all[mediaId] = layers; else delete all[mediaId]; return { ...s, videoFx: Object.keys(all).length ? all : undefined }; }
    if (trackId! > 0) return mapTracks(s, (t) => (t.id === trackId ? { ...t, videoFx: layers } : t));
    const p = activeProduction(s); if (!p) return s;
    return mapProduction(s, p.id, (pp) => ({ ...pp, lx: (pp.lx || []).map((x) => (x.id === -trackId! ? { ...x, videoFx: layers } : x)) }));
  };
  // Changes go on screen at once (the outputs show the draft) and into the show a moment after the last one.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const change = (next: FxLayer[]) => {
    setDraft(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { lastSaved.current = JSON.stringify(next); L.setShow((s) => write(s, next, scope)); }, 250);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const setScope = (sc: 'file' | 'own') => {
    if (sc === scope || !trackId) return;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    // Just for this one: starts as a copy of the file's. Back to the file's: this one's own are dropped.
    L.setShow((s) => write(s, sc === 'own' ? JSON.parse(JSON.stringify(s.videoFx?.[mediaId] || [])) as FxLayer[] : undefined, 'own'));
  };
  const upd = (id: number, p: Partial<FxLayer>) => change(draft.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= draft.length) return; const n = [...draft]; [n[i], n[j]] = [n[j], n[i]]; change(n); };
  const add = (e: React.MouseEvent) => L.openMenu(e, 'Add a layer', FX_KINDS.map((k) => ({ label: `${k.name} — ${k.hint.toLowerCase()}`, run: () => change([...draft, newLayer(k.kind)]) })));
  const [dragI, setDragI] = useState<number | null>(null);
  const onDrop = (to: number) => { if (dragI == null || dragI === to) { setDragI(null); return; } const n = [...draft]; const [m] = n.splice(dragI, 1); n.splice(to, 0, m); setDragI(null); change(n); };
  const fileCount = show.videoFx?.[mediaId]?.length || 0;
  return (
    <section className="fx-ed" aria-label="Video effects">
      <div className="fx-ed-head">
        <Layers size={15} /><b>Effects</b>
        {trackId ? <span className="fx-scope" role="group" aria-label="Whose effects">
          <button className={scope === 'file' ? 'on' : ''} onClick={() => setScope('file')} title="The video file's effects: the same everywhere this file is used">Same as the file{fileCount && scope !== 'file' ? ` (${fileCount})` : ''}</button>
          <button className={scope === 'own' ? 'on' : ''} onClick={() => setScope('own')} title={`Effects just for ${place || 'this one'}: the file looks different here than elsewhere`}>Just for {place || 'this'}</button>
        </span> : <small className="muted-note">The same everywhere this video is used</small>}
        <span className="mp-spacer" />
        <button className="fx-add" onClick={add}><Plus size={13} />Add a layer</button>
      </div>
      {!draft.length ? <div className="fx-empty">
        <span>No effects — the video plays as it is. Add a layer, or start from one of these:</span>
        <span className="fx-presets">{PRESETS.map((p) => <button key={p.name} className="mp-chip" onClick={() => change(p.layers())}>{p.name}</button>)}</span>
      </div> : <ol className="fx-layers">
        {draft.map((l, i) => <li key={l.id} className={'fx-layer' + (l.off ? ' off' : '') + (dragI === i ? ' dragging' : '')} draggable onDragStart={(e) => { setDragI(i); e.dataTransfer.effectAllowed = 'move'; }} onDragOver={(e) => { if (dragI != null) e.preventDefault(); }} onDrop={() => onDrop(i)} onDragEnd={() => setDragI(null)}>
          <GripVertical size={14} className="fx-grip" aria-hidden />
          <span className="fx-n">{i + 1}</span>
          <button className="fx-eye" onClick={() => upd(l.id, { off: l.off ? undefined : true })} title={l.off ? 'Turn this layer on' : 'Turn this layer off'} aria-label={l.off ? `Turn ${fxName(l.kind)} on` : `Turn ${fxName(l.kind)} off`}>{l.off ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          <b className="fx-name">{fxName(l.kind)}</b>
          {l.kind === 'colour' && <>
            <input type="color" value={l.color || '#3b82f6'} onChange={(e) => upd(l.id, { color: e.target.value })} aria-label="Colour" title="The colour" />
            <select value={l.blend || 'color'} onChange={(e) => upd(l.id, { blend: e.target.value as FxLayer['blend'] })} aria-label="How it mixes" title="How the colour mixes with the picture">{BLENDS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          </>}
          {l.kind !== 'mirror' ? <label className="fx-amt"><input type="range" min={0} max={1} step={0.01} value={l.amount} onChange={(e) => upd(l.id, { amount: Number(e.target.value) })} onDoubleClick={() => upd(l.id, { amount: FX_KINDS.find((k) => k.kind === l.kind)?.amount ?? 1 })} aria-label={`${fxName(l.kind)} amount`} title="Double-click to put it back" /><span>{amountText(l)}</span></label> : <span className="fx-amt muted-note">left ↔ right</span>}
          <span className="fx-btns">
            <button className="mini-btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" title="Move up"><ArrowUp size={12} /></button>
            <button className="mini-btn" onClick={() => move(i, 1)} disabled={i === draft.length - 1} aria-label="Move down" title="Move down"><ArrowDown size={12} /></button>
            <button className="mini-btn danger" onClick={() => change(draft.filter((x) => x.id !== l.id))} aria-label={`Remove ${fxName(l.kind)}`} title="Remove this layer"><Trash2 size={12} /></button>
          </span>
        </li>)}
      </ol>}
      {draft.length > 0 && <div className="fx-foot"><small className="muted-note">Top to bottom: each layer works on the picture the ones above it made. Drag to reorder. Shown live on the wall and the screen output.</small><span className="mp-spacer" /><button className="link-btn" onClick={() => change([])}>Clear all</button></div>}
    </section>
  );
}
