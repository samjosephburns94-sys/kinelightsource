'use client';
import { CheckSquare, Eye, Gamepad2, Play, RefreshCw, Save, Square, Trash2 } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { midi } from './midi';
import { MapLookMidi } from './MidiPanels';
import { missing3d, pending3d, request3d, useLook3dQueue } from './look3d';
import { Box } from 'lucide-react';
import { useEffect } from 'react';
import { useLumen, usePageMenu } from './context';
import { lookMenu } from './menus';
import { captureLook } from './looks';
import LookThumb from './LookThumb';
import { cameraReady, removeLookPhoto, takeLookPhoto } from './lookPhoto';
import { Camera } from 'lucide-react';
import { useState } from 'react';
import { groupColors } from './store';
import { Button, Empty, PageHead } from './ui';

export default function LooksPage() {
  const L = useLumen();
  const { show, setShow, selection } = L;
  const allLooks = show.looks.filter((l) => l.showId === show.activeShow);
  // Looks an older version saved alongside each cue ("Piece 4 Q1"): kept, but out of the way unless asked for.
  const cueLookIds = new Set((show.cues || []).map((c) => c.lookId).filter((x): x is number => x != null));
  const fromCue = (l: (typeof allLooks)[number]) => cueLookIds.has(l.id) || /\bQ\d+(\.\d+)?$/.test(l.name.trim());
  const cueMade = allLooks.filter(fromCue).length;
  const [withCue, setWithCue] = useState(false);
  const looks = withCue ? allLooks : allLooks.filter((l) => !fromCue(l));

  const snapshot = (ids: number[]) => captureLook(show, L.engine.current(), L.effects, ids);
  const record = () => {
    const ids = selection.length ? selection : show.fixtures.map((f) => f.id);
    const n = looks.length + 1;
    setShow((s) => ({ ...s, looks: [...s.looks, { id: Date.now(), showId: s.activeShow, name: `Look ${n}`, color: groupColors[n % groupColors.length], fade: 2, ...snapshot(ids) }] }));
    L.notify(`Look ${n} recorded`);
  };
  // Map MIDI: the look a controller is being mapped to (a window asks you to move a fader, tap a button or turn a dial).
  const [mapping, setMapping] = useState<number | null>(null);
  const [mapMode, setMapMode] = useState(false);
  useSyncExternalStore(midi.subscribe, () => midi.version, () => 0);
  const mappedTo = (id: number) => midi.maps.filter((m) => (m.target?.t === 'look' || m.target?.t === 'lookFader') && (m.target as { id: number }).id === id).map((m) => m.label);
  // 3D pictures: looks shown here that don't have one yet (older looks; new ones get theirs when recorded).
  const q3 = useLook3dQueue();
  const [need3d, setNeed3d] = useState<number[]>([]);
  const lookKey = looks.map((l) => l.id).join(',');
  useEffect(() => { let live = true; void missing3d(looks).then((ids) => { if (live) setNeed3d(ids); }); return () => { live = false; }; }, [lookKey, q3, show.looks]); // eslint-disable-line react-hooks/exhaustive-deps
  const making = pending3d();
  // Picking several looks to delete together.
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const shownPicked = looks.filter((l) => picked.has(l.id));
  const pick = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allPicked = looks.length > 0 && shownPicked.length === looks.length;
  const deletePicked = () => {
    const ids = new Set(shownPicked.map((l) => l.id)); if (!ids.size) return;
    if (!window.confirm(`Delete ${ids.size} look${ids.size === 1 ? '' : 's'}? (Undo brings them back.)`)) return;
    setShow((s) => ({ ...s, looks: s.looks.filter((x) => !ids.has(x.id)) }));
    setPicked(new Set()); L.notify(`${ids.size} look${ids.size === 1 ? '' : 's'} deleted — Undo brings them back`);
  };
  const update = (id: number, patch: Partial<(typeof looks)[number]>) => setShow((s) => ({ ...s, looks: s.looks.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));

  usePageMenu(() => [
    { label: 'Record a look now', run: record },
    { label: 'Record and name a look…', run: () => L.openLooks(true) },
  ]);
  return (
    <div className="page">
      <PageHead eyebrow={(show.shows.find((s) => s.id === show.activeShow)?.name || 'SHOW').toUpperCase()} title="Looks" text="A look remembers exactly how your lights are set. Fire it from the Control screen; it fades in over its own time.">
        {looks.length > 0 && <Button variant={mapMode ? 'default' : 'outline'} onClick={() => setMapMode(!mapMode)} title="Map a look to a fader, button or dial on your MIDI controller: click this, then the look"><Gamepad2 size={15} />{mapMode ? 'Click a look to map…' : 'Map MIDI'}</Button>}
        {looks.length > 0 && <Button variant="outline" onClick={() => setPicked(allPicked ? new Set() : new Set(looks.map((l) => l.id)))} title="Tick every look shown, or none">{allPicked ? <CheckSquare size={15} /> : <Square size={15} />}{allPicked ? 'Select none' : 'Select all'}</Button>}
        {shownPicked.length > 0 && <Button variant="outline" className="danger-btn" onClick={deletePicked}><Trash2 size={15} />Delete {shownPicked.length}</Button>}
        {(need3d.length > 0 || making > 0) && <Button variant="outline" disabled={making > 0} onClick={() => request3d(need3d)} title="Make a picture of each look in 3D, always from the same angle (straight on from the front). New and updated looks get theirs by themselves. Not while a piece is playing."><Box size={15} />{making > 0 ? `Making 3D pictures… ${making} left` : `3D pictures (${need3d.length})`}</Button>}
        {cueMade > 0 && <Button variant={withCue ? 'default' : 'outline'} onClick={() => setWithCue(!withCue)} title="Looks an older version saved alongside each cue. Deleting them never changes the cues.">{withCue ? `Hide the ${cueMade} from cues` : `From cues (${cueMade})`}</Button>}
        <Button onClick={record}><Save size={15} />Record {selection.length ? `${selection.length} selected` : 'all fixtures'}</Button>
      </PageHead>
      {mapping != null && <MapLookMidi lookId={mapping} onClose={() => setMapping(null)} />}
      {!looks.length ? <Empty icon={<Eye size={20} />} title="No looks yet" text="Set your lights on the Control screen, then press Record." /> :
        <div className="looks-grid">{looks.map((l) => (
          <article className={'look-card' + (picked.has(l.id) ? ' picked' : '') + (mapMode ? ' mapping' : '')} key={l.id} onClickCapture={(e) => { if (!mapMode) return; e.preventDefault(); e.stopPropagation(); setMapMode(false); setMapping(l.id); }} onContextMenu={(e) => L.openMenu(e, l.name, lookMenu(L, l))} style={{ '--g': l.color } as React.CSSProperties}>
            <div className="look-swatch"><LookThumb look={l} show={show} /><button className="look-pick" role="checkbox" aria-checked={picked.has(l.id)} aria-label={`Select ${l.name}`} title="Tick to delete several looks together" onClick={() => pick(l.id)}>{picked.has(l.id) ? <CheckSquare size={16} /> : <Square size={16} />}</button><input type="color" value={l.color} onChange={(e) => update(l.id, { color: e.target.value })} aria-label="Look colour" title="Button colour on Control" /><span>{l.levels ? `${Object.keys(l.levels).length} fixtures${l.effects?.length ? ` · ${l.effects.length} FX` : ''}` : 'Lumen 1 look'}</span></div>
            <input className="look-name" value={l.name} onChange={(e) => update(l.id, { name: e.target.value })} />
            <label className="fade-field">Fade <input type="number" min={0} max={60} step={0.5} value={l.fade} onChange={(e) => update(l.id, { fade: Math.max(0, Number(e.target.value)) })} /> s</label>
            <div className="look-actions">
              <Button onClick={() => L.fireLook(l.id)}><Play size={14} />Fire</Button>
              <Button variant="outline" title="Replace with the current state of the same fixtures" onClick={() => { update(l.id, snapshot(l.levels ? Object.keys(l.levels).map(Number) : l.fixtureIds)); L.notify(`${l.name} updated`); }}><RefreshCw size={14} />Update</Button>
              <LookPhotoButton id={l.id} name={l.name} has={!!l.photo} />
              <button className={'chip-btn look-midi-btn' + (mappedTo(l.id).length ? ' on' : '')} onClick={() => setMapping(l.id)} title={mappedTo(l.id).length ? `On ${mappedTo(l.id).join(', ')} — click to map it to another control` : 'Map this look to a fader, button or dial on your MIDI controller'}><Gamepad2 size={13} />{mappedTo(l.id)[0] || 'MIDI'}</button>
              <button className="delete-button" aria-label="Delete look" onClick={() => setShow((s) => ({ ...s, looks: s.looks.filter((x) => x.id !== l.id) }))}><Trash2 size={14} /></button>
            </div>
          </article>
        ))}</div>}
    </div>
  );
}

/** Take (or retake) the look's stage photo from the tracking camera; right-click a photo's button to remove it. */
function LookPhotoButton({ id, name, has }: { id: number; name: string; has: boolean }) {
  const L = useLumen();
  const mark = (photo: boolean) => L.setShow((s) => ({ ...s, looks: s.looks.map((x) => (x.id === id ? { ...x, photo: photo || undefined } : x)) }));
  const take = async () => {
    if (!cameraReady()) { L.notify('Turn the tracking camera on first (Tracking), then take the photo'); return; }
    const ok = await takeLookPhoto(id); if (ok) mark(true);
    L.notify(ok ? `Photo taken for ${name}` : 'Couldn\'t take the photo');
  };
  return <button className="chip-btn look-photo-btn" onClick={take} onContextMenu={(e) => { if (!has) return; e.preventDefault(); e.stopPropagation(); mark(false); void removeLookPhoto(id); L.notify('Photo removed'); }} title={has ? 'Take the stage photo again, as the lights are now. Right-click removes it.' : 'Take a photo of the stage with the tracking camera for this look'}><Camera size={13} />{has ? 'Retake' : 'Photo'}</button>;
}
