'use client';
import { Eye, Play, RefreshCw, Save, Trash2 } from 'lucide-react';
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
  const update = (id: number, patch: Partial<(typeof looks)[number]>) => setShow((s) => ({ ...s, looks: s.looks.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));

  usePageMenu(() => [
    { label: 'Record a look now', run: record },
    { label: 'Record and name a look…', run: () => L.openLooks(true) },
  ]);
  return (
    <div className="page">
      <PageHead eyebrow={(show.shows.find((s) => s.id === show.activeShow)?.name || 'SHOW').toUpperCase()} title="Looks" text="A look remembers exactly how your lights are set. Fire it from the Control screen; it fades in over its own time.">
        {cueMade > 0 && <Button variant={withCue ? 'default' : 'outline'} onClick={() => setWithCue(!withCue)} title="Looks an older version saved alongside each cue. Deleting them never changes the cues.">{withCue ? `Hide the ${cueMade} from cues` : `From cues (${cueMade})`}</Button>}
        <Button onClick={record}><Save size={15} />Record {selection.length ? `${selection.length} selected` : 'all fixtures'}</Button>
      </PageHead>
      {!looks.length ? <Empty icon={<Eye size={20} />} title="No looks yet" text="Set your lights on the Control screen, then press Record." /> :
        <div className="looks-grid">{looks.map((l) => (
          <article className="look-card" key={l.id} onContextMenu={(e) => L.openMenu(e, l.name, lookMenu(L, l))} style={{ '--g': l.color } as React.CSSProperties}>
            <div className="look-swatch"><LookThumb look={l} show={show} /><input type="color" value={l.color} onChange={(e) => update(l.id, { color: e.target.value })} aria-label="Look colour" title="Button colour on Control" /><span>{l.levels ? `${Object.keys(l.levels).length} fixtures${l.effects?.length ? ` · ${l.effects.length} FX` : ''}` : 'Lumen 1 look'}</span></div>
            <input className="look-name" value={l.name} onChange={(e) => update(l.id, { name: e.target.value })} />
            <label className="fade-field">Fade <input type="number" min={0} max={60} step={0.5} value={l.fade} onChange={(e) => update(l.id, { fade: Math.max(0, Number(e.target.value)) })} /> s</label>
            <div className="look-actions">
              <Button onClick={() => L.fireLook(l.id)}><Play size={14} />Fire</Button>
              <Button variant="outline" title="Replace with the current state of the same fixtures" onClick={() => { update(l.id, snapshot(l.levels ? Object.keys(l.levels).map(Number) : l.fixtureIds)); L.notify(`${l.name} updated`); }}><RefreshCw size={14} />Update</Button>
              <LookPhotoButton id={l.id} name={l.name} has={!!l.photo} />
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
