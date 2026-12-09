'use client';
/**
 * Video mapping: the screen output (moved here from Settings), second screens, and lights coloured by the video.
 * Drag a light or a group from the list onto the picture (or right-click the picture to place the selected lights);
 * each light takes the colour from where it sits. The Video fader on Control fades it in over the cues.
 */
import { FxHost } from './VideoFxPanel';
import VideoInfo from './VideoInfo';
import { MonitorUp, Palette, Trash2, Users } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLumen, usePageMenu } from './context';
import Locked from './Locked';
import OutputsCard from './OutputsCard';
import { player } from './player';
import { usePlayerTime, useVideoSync } from './TrackTimeline';
import { Button, PageHead, Slider } from './ui';
import { canMap, videoMapper } from './videoMap';
import type { Fixture, VideoMap, VideoMapPoint } from './types';

const DEFAULT: VideoMap = { points: [], amount: 0, smooth: 0.5, boost: 0.3, black: 0.06 };
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export default function VideoMapPage() {
  const L = useLumen();
  const map = L.show.videoMap || DEFAULT;
  const setMap = (fn: (m: VideoMap) => VideoMap) => L.setShow((s) => ({ ...s, videoMap: fn(s.videoMap || DEFAULT) }));
  const mappable = L.show.fixtures.filter((f) => f.kind !== 'sfx' && canMap(f)).sort((a, b) => a.fid - b.fid);
  const placed = new Set(map.points.map((p) => p.fixtureId));
  /** Put lights on the picture: one at the spot, several spread along a line through it. */
  const place = (ids: number[], x: number, y: number) => {
    const list = ids.filter((id) => mappable.some((f) => f.id === id));
    if (!list.length) { L.notify('Those lights can’t take a colour from the video (no RGB / CMY)'); return; }
    const n = list.length, span = Math.min(0.8, 0.08 * (n - 1));
    setMap((m) => ({ ...m, points: [...m.points.filter((p) => !list.includes(p.fixtureId)), ...list.map((fixtureId, i) => ({ id: Date.now() * 1000 + i, fixtureId, x: clamp01(n > 1 ? x - span / 2 + (span * i) / (n - 1) : x), y: clamp01(y), size: m.points.find((p) => p.fixtureId === fixtureId)?.size ?? 0.08 }))] }));
    L.notify(`${n} light${n > 1 ? 's' : ''} on the video — bring up the Video fader on Control`);
  };
  usePageMenu(() => [
    { label: L.selection.length ? `Put the ${L.selection.length} selected lights on the video` : 'Put the selected lights on the video', disabled: !L.selection.length, run: () => place(L.selection, 0.5, 0.5) },
    { label: 'Video fader full', run: () => setMap((m) => ({ ...m, amount: 1 })) },
    { label: 'Video fader out', run: () => setMap((m) => ({ ...m, amount: 0 })) },
  ]);
  return (
    <div className="page videomap-page">
      <PageHead eyebrow="VIDEO" title="Video mapping" text="The video output, second screens, and lights that take their colour from the video. Drag a light onto the picture; the Video fader on Control fades it in." />
      <Locked feature="video_wall" inline>
        <WallHidden />
        <section className="settings-card vm-card">
          <div className="settings-section">
            <h2><Palette size={16} /> Lights coloured by the video</h2>
            <p>Drag a light or a group from the list onto the picture — each light follows the colour of the video where it sits. Right-click the picture to put the selected lights there; drag a dot to move it, right-click it to resize or remove it.</p>
            <div className="vm-layout">
              <Tray mappable={mappable} placed={placed} />
              <MapCanvas map={map} setMap={setMap} place={place} />
            </div>
            <div className="vm-controls">
              <Slider label="Video fader" value={map.amount} onChange={(v) => setMap((m) => ({ ...m, amount: v }))} display={`${Math.round(map.amount * 100)}%`} />
              <Slider label="Smoothing" value={map.smooth ?? 0.5} max={0.95} onChange={(v) => setMap((m) => ({ ...m, smooth: v }))} display={`${Math.round((map.smooth ?? 0.5) * 100)}`} />
              <Slider label="Colour boost" value={map.boost ?? 0.3} onChange={(v) => setMap((m) => ({ ...m, boost: v }))} display={`${Math.round((map.boost ?? 0.3) * 100)}`} />
              <Slider label="Black level" value={map.black ?? 0.06} max={0.5} onChange={(v) => setMap((m) => ({ ...m, black: v }))} display={`${Math.round((map.black ?? 0.06) * 100)}`} />
              <label className="toggle-row"><input type="checkbox" checked={!!map.brightness} onChange={(e) => setMap((m) => ({ ...m, brightness: e.target.checked }))} /><span><strong>Follow brightness too</strong><small>Dark parts of the video dim the light (otherwise only the colour changes)</small></span></label>
              {map.points.length > 0 && <Button size="sm" variant="ghost" onClick={() => { if (window.confirm(`Take all ${map.points.length} lights off the video?`)) setMap((m) => ({ ...m, points: [] })); }}><Trash2 size={13} />Clear all</Button>}
            </div>
          </div>
        </section>
        <OutputsCard part="screen" />
      </Locked>
      <section className="settings-card"><div className="settings-section"><h2><MonitorUp size={16} /> Second screen</h2><p>Open a window to drag onto another monitor or a TV in the wings. It follows this window live and never sends to the lights.</p>
        <div className="button-row">
          <Button variant="outline" onClick={() => { if (!window.open('/?screen=stage', 'lumen-screen-stage', 'popup,width=1280,height=760')) L.notify('Allow pop-ups for Kinelight'); }}>Stage and lights</Button>
          <Button variant="outline" onClick={() => { if (!window.open('/?screen=cues', 'lumen-screen-cues', 'popup,width=900,height=900')) L.notify('Allow pop-ups for Kinelight'); }}>Cue list (for the stage manager)</Button>
        </div></div></section>
    </div>
  );
}

/** Groups and lights to drag onto the picture. */
function Tray({ mappable, placed }: { mappable: Fixture[]; placed: Set<number> }) {
  const L = useLumen();
  const drag = (e: React.DragEvent, ids: number[]) => { e.dataTransfer.setData('text/kinelight-vm', JSON.stringify(ids)); e.dataTransfer.effectAllowed = 'copy'; };
  const groups = L.show.groups.filter((g) => g.fixtureIds.some((id) => mappable.some((f) => f.id === id)));
  return (
    <aside className="vm-tray" aria-label="Lights to drag onto the video">
      {groups.length > 0 && <><h4><Users size={12} />Groups</h4>
        {groups.map((g) => <div key={g.id} className="vm-chip" draggable onDragStart={(e) => drag(e, g.fixtureIds)} style={{ '--g': g.color } as React.CSSProperties} title="Drag onto the picture — its lights spread out in a row"><i />{g.name}<small>{g.fixtureIds.filter((id) => mappable.some((f) => f.id === id)).length}</small></div>)}</>}
      <h4>Lights</h4>
      {mappable.map((f) => <div key={f.id} className={'vm-chip' + (placed.has(f.id) ? ' on' : '')} draggable onDragStart={(e) => drag(e, L.selection.includes(f.id) && L.selection.length > 1 ? L.selection : [f.id])} title={placed.has(f.id) ? 'On the video — drag again to move it' : 'Drag onto the picture'}><b>{f.fid}</b>{f.name}</div>)}
      {!mappable.length && <p className="muted-note">No colour-mixing lights in the rig (RGB, RGBW or CMY). Colour-wheel lights can&rsquo;t follow the video.</p>}
    </aside>
  );
}

/** The picture with the lights on it. */
function MapCanvas({ map, setMap, place }: { map: VideoMap; setMap: (fn: (m: VideoMap) => VideoMap) => void; place: (ids: number[], x: number, y: number) => void }) {
  const L = useLumen();
  usePlayerTime();
  const area = useRef<HTMLDivElement>(null), vid = useRef<HTMLVideoElement>(null);
  const track = player.track;
  const src = useVideoSync(vid, track || ({ id: 0, name: '', events: [], duration: 0, fps: 25 } as never));
  const [aspect, setAspect] = useState(16 / 9);
  const at = (e: { clientX: number; clientY: number }) => { const r = area.current!.getBoundingClientRect(); return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) }; };
  const edit = (id: number, p: Partial<VideoMapPoint>) => setMap((m) => ({ ...m, points: m.points.map((q) => (q.id === id ? { ...q, ...p } : q)) }));
  const moveDot = (e: React.PointerEvent, pt: VideoMapPoint) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const move = (m: PointerEvent) => { const p = at(m); edit(pt.id, p); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const dotMenu = (e: React.MouseEvent, pt: VideoMapPoint, f?: Fixture) => L.openMenu(e, f?.name || 'Light', [
    { label: 'Small spot', run: () => edit(pt.id, { size: 0.04 }) },
    { label: 'Medium spot', run: () => edit(pt.id, { size: 0.08 }) },
    { label: 'Large area', run: () => edit(pt.id, { size: 0.2 }) },
    { label: 'Whole picture (average)', run: () => edit(pt.id, { x: 0.5, y: 0.5, size: 1.2 }) },
    'sep',
    { label: 'Select this light', run: () => f && L.select([f.id]) },
    { label: 'Take off the video', danger: true, run: () => setMap((m) => ({ ...m, points: m.points.filter((q) => q.id !== pt.id) })) },
  ]);
  const pictureMenu = (e: React.MouseEvent) => {
    const p = at(e), sel = L.selection;
    L.openMenu(e, 'Video', [
      { label: sel.length ? `Put the ${sel.length} selected light${sel.length > 1 ? 's' : ''} here` : 'Put the selected lights here', disabled: !sel.length, run: () => place(sel, p.x, p.y) },
      ...L.show.groups.slice(0, 8).map((g) => ({ label: `Put ${g.name} here`, run: () => place(g.fixtureIds, p.x, p.y) })),
    ]);
  };
  return (
    <div className="vm-canvas-wrap">
      <div ref={area} className="vm-canvas" style={{ aspectRatio: String(aspect) }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('text/kinelight-vm')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
        onDrop={(e) => { const raw = e.dataTransfer.getData('text/kinelight-vm'); if (!raw) return; e.preventDefault(); const p = at(e); place(JSON.parse(raw) as number[], p.x, p.y); }}
        onContextMenu={pictureMenu}>
        {src && track?.video ? <><video ref={vid} src={src} muted playsInline onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoWidth) setAspect(v.videoWidth / v.videoHeight); }} /><FxHost video={vid} /></>
          : <div className="vm-empty"><strong>No video loaded</strong><span>Load a piece with a back-wall video (Shows, or Load from show on Control) to see it here. You can still place lights now.</span></div>}
        <Dots map={map} onDown={moveDot} onMenu={dotMenu} />
      </div>
      {track?.video && <VideoInfo mediaId={track.video.mediaId} compact />}
      <small className="vm-hint">{track?.video ? `${track.name} · press play on Control to see the colours move` : 'Lights placed here are kept with the show.'}</small>
    </div>
  );
}

/** The lights on the picture, each filled with the colour it's taking right now. */
function Dots({ map, onDown, onMenu }: { map: VideoMap; onDown: (e: React.PointerEvent, p: VideoMapPoint) => void; onMenu: (e: React.MouseEvent, p: VideoMapPoint, f?: Fixture) => void }) {
  const L = useLumen();
  useSyncExternalStore(videoMapper.subscribe, () => videoMapper.version, () => 0);
  const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((n) => n + 1), 250); return () => clearInterval(t); }, []);
  return <>{map.points.map((p) => {
    const f = L.show.fixtures.find((x) => x.id === p.fixtureId);
    const c = videoMapper.colours.get(p.fixtureId);
    const fill = c ? `rgb(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)})` : 'transparent';
    return <button key={p.id} className={'vm-dot' + (L.selection.includes(p.fixtureId) ? ' sel' : '')} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${Math.min(100, p.size * 100)}%`, '--fill': fill } as React.CSSProperties}
      onPointerDown={(e) => onDown(e, p)} onContextMenu={(e) => { e.stopPropagation(); onMenu(e, p, f); }} title={`${f?.name || 'Light'} — drag to move, right-click for size`}>
      <span>{f?.fid ?? '?'}</span>
    </button>;
  })}</>;
}

/** The picture shows here whatever the wall is set to — so say when the stage and the screen output are hidden. */
function WallHidden() {
  const L = useLumen(), w = L.show.videoWall;
  if (!w) return <div className="vm-warn"><span><b>No video wall on the stage.</b> The video plays here and on a screen output, but the 3D stage has nowhere to show it.</span><Button size="sm" variant="outline" onClick={() => L.go('stage')}>Add one on Stage</Button></div>;
  const black = w.mode === 'black', dark = (w.brightness ?? 1) < 0.02;
  if (!black && !dark) return null;
  return (
    <div className="vm-warn">
      <span><b>The video wall is {black ? 'set to Black' : 'at 0% brightness'}</b> on Control, so the video won&rsquo;t show on the stage or the screen output — only here.</span>
      <Button size="sm" onClick={() => L.setShow((s) => (s.videoWall ? { ...s, videoWall: { ...s.videoWall, mode: 'video', brightness: dark ? 1 : s.videoWall.brightness } } : s))}>Show the video</Button>
    </div>
  );
}
