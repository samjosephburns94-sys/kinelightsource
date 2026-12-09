'use client';
import { FxHost } from './VideoFxPanel';
import { MonitorPlay, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePlayerTime, useVideoSync } from './TrackTimeline';
import { useLumen } from './context';
import { outputs, type DisplayInfo } from './outputs';
import { player } from './player';
import { Button, Slider } from './ui';

/** Settings: where the picture (the back-wall video) and the sound go. */
export default function OutputsCard({ part = 'both' }: { part?: 'screen' | 'sound' | 'both' }) {
  const L = useLumen();
  useSyncExternalStore(outputs.subscribe, () => outputs.version, () => 0);
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [sinks, setSinks] = useState<MediaDeviceInfo[]>([]);
  const findDisplays = () => outputs.displays().then(setDisplays).catch(() => setDisplays([]));
  const findSinks = (ask = false) => outputs.soundOutputs(ask).then(setSinks).catch(() => setSinks([]));
  useEffect(() => { void findDisplays(); void findSinks(); }, []);
  const s = outputs.screen, a = outputs.sound;
  const chosen = displays.find((d) => d.id === s.displayId) || displays.find((d) => !d.primary) || displays[0];
  const wallBlack = L.show.videoWall?.mode === 'black';
  const hasVideo = !!player.track?.video;
  const canPickSink = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
  return (
    <section className="settings-card">
      {part !== 'sound' && <div className="settings-section"><h2><MonitorPlay size={16} /> Screen output</h2>
        <p>The loaded piece&apos;s back-wall video, full screen on a projector, TV or LED wall — kept in time with the track.</p>
        <div className="out-row">
          <label className="out-field"><span>Display</span>
            <select value={chosen?.id ?? ''} onChange={(e) => outputs.setScreen({ displayId: e.target.value })}>
              {displays.map((d) => <option key={d.id} value={d.id}>{d.label}{d.primary && d.id ? ' (this screen)' : ''} · {d.width}×{d.height}</option>)}
            </select>
          </label>
          <button className="icon-btn" onClick={() => void findDisplays()} title="Look for screens again" aria-label="Look for screens again"><RefreshCw size={13} /></button>
          {outputs.screenOpen
            ? <><Button variant="outline" onClick={() => chosen && outputs.openScreen(chosen)}>Move to this display</Button><Button variant="danger" onClick={() => outputs.closeScreen()}>Stop output</Button></>
            : <Button onClick={() => { if (!outputs.openScreen(chosen)) L.notify('Allow pop-ups for Kinelight to open the video output'); }}>Start output</Button>}
        </div>
        <div className="out-status"><i className={'dot ' + (outputs.screenOpen ? (s.black || wallBlack ? 'warn' : 'ok') : 'off')} />
          {outputs.screenOpen ? <>Showing on <b>{chosen?.label || 'a window'}</b>{s.black || wallBlack ? ' — BLACK' : ''}{hasVideo ? '' : ' · the loaded piece has no video, so it’s black'}</> : 'Off'}</div>
        <div className="out-controls">
          <Slider label="Brightness" value={s.brightness} onChange={(v) => outputs.setScreen({ brightness: v })} display={`${Math.round(s.brightness * 100)}%`} />
          <label className="toggle-row"><input type="checkbox" checked={s.black} onChange={(e) => outputs.setScreen({ black: e.target.checked })} /><span><strong>Black</strong><small>Fade the screen to black (the video keeps running)</small></span></label>
        </div>
        {wallBlack && <p className="muted-note">The video wall is set to Black on Control too.</p>}
        <VideoCanvas width={chosen?.width || 1920} height={chosen?.height || 1080} />
      </div>}
      {part !== 'screen' && <div className="settings-section"><h2>{a.muted ? <VolumeX size={16} /> : <Volume2 size={16} />} Sound output</h2>
        <p>Where the music plays from — the Mac&apos;s speakers, an audio interface, HDMI — and how loud.</p>
        <div className="out-row">
          <label className="out-field"><span>Output</span>
            <select value={a.sinkId} onChange={(e) => outputs.setSound({ sinkId: e.target.value })} disabled={!canPickSink}>
              <option value="">System default</option>
              {sinks.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Output ${i + 1}`}</option>)}
            </select>
          </label>
          <button className="icon-btn" onClick={() => void findSinks(true)} title="Look for outputs again (and show their names)" aria-label="Look for outputs again"><RefreshCw size={13} /></button>
          <Button variant="outline" onClick={() => void outputs.testSound()}>Test sound</Button>
        </div>
        {!!outputs.badSink && a.sinkId === outputs.badSink && <p className="sfx-warn">This output isn&apos;t playing sound right now, so tracks are using the Mac&apos;s default output. Check it is plugged in and switched on, then choose it again here.</p>}
        {!canPickSink && <p className="muted-note">This browser can&apos;t choose an output — use the Kinelight app, or set it in the Mac&apos;s Sound settings.</p>}
        {canPickSink && sinks.some((d) => !d.label) && <p className="muted-note">Press <RefreshCw size={11} /> to show the outputs&apos; names.</p>}
        <div className="out-controls">
          <Slider label="Level" value={a.volume} onChange={(v) => outputs.setSound({ volume: v })} display={`${Math.round(a.volume * 100)}%`} />
          <label className="toggle-row"><input type="checkbox" checked={a.muted} onChange={(e) => outputs.setSound({ muted: e.target.checked })} /><span><strong>Mute</strong><small>The track keeps playing and cues still run</small></span></label>
        </div>
      </div>}
    </section>
  );
}

type Box = { x: number; y: number; w: number; h: number };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * The video view: exactly what's on the output, live — at the output's shape — with a box you drag to choose where
 * the video plays on it (drag the corners to size it; hold Shift to keep its shape). Changes go straight to the output.
 */
function VideoCanvas({ width, height }: { width: number; height: number }) {
  usePlayerTime();
  useSyncExternalStore(outputs.subscribe, () => outputs.version, () => 0);
  const area = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const track = player.track;
  const src = useVideoSync(vid, track || { id: 0, name: '', events: [], duration: 0, fps: 25 } as never);
  const b = outputs.screen.box, fit = outputs.screen.fit;
  const set = (box: Box) => outputs.setScreen({ box });
  const px = (f: number, total: number) => Math.round(f * total);
  const drag = (e: React.PointerEvent, mode: 'move' | 'nw' | 'ne' | 'sw' | 'se') => {
    e.preventDefault(); e.stopPropagation();
    const r = area.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, start = { ...b }, ratio = start.w / start.h;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      const dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height;
      const snap = (v: number) => (m.altKey ? v : Math.round(v * 200) / 200);
      if (mode === 'move') { set({ ...start, x: snap(clamp(start.x + dx, -start.w + 0.02, 0.98)), y: snap(clamp(start.y + dy, -start.h + 0.02, 0.98)) }); return; }
      let { x, y, w, h } = start;
      if (mode.includes('e')) w = start.w + dx; if (mode.includes('s')) h = start.h + dy;
      if (mode.includes('w')) { w = start.w - dx; x = start.x + dx; } if (mode.includes('n')) { h = start.h - dy; y = start.y + dy; }
      if (m.shiftKey) { h = w / ratio; if (mode.includes('n')) y = start.y + start.h - h; }
      w = Math.max(0.03, w); h = Math.max(0.03, h);
      set({ x: snap(x), y: snap(y), w: snap(w), h: snap(h) });
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const nudge = (e: React.KeyboardEvent) => {
    const d = (e.shiftKey ? 10 : 1) / 1000, k = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) return;
    e.preventDefault(); set({ ...b, x: b.x + (k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0), y: b.y + (k === 'ArrowUp' ? -d : k === 'ArrowDown' ? d : 0) });
  };
  const videoShape = () => { const v = vid.current; if (!v || !v.videoWidth) return; const r = (v.videoWidth / v.videoHeight) / (width / height); set(r > 1 ? { x: 0, y: (1 - 1 / r) / 2, w: 1, h: 1 / r } : { x: (1 - r) / 2, y: 0, w: r, h: 1 }); };
  const field = (label: string, key: keyof Box, total: number) => (
    <label className="vc-num">{label}<input type="number" value={px(b[key], total)} onChange={(e) => set({ ...b, [key]: Number(e.target.value) / total })} /></label>
  );
  return (
    <div className="video-canvas">
      <div className="vc-head"><strong>Video view</strong><small>{width} × {height} · what&apos;s on the output now{track?.video ? '' : ' (no video in the loaded piece)'}</small></div>
      <div className="vc-area" ref={area} style={{ aspectRatio: `${width} / ${height}` }}>
        <div className="vc-box" style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }} onPointerDown={(e) => drag(e, 'move')} tabIndex={0} onKeyDown={nudge} title="Drag to move · corners to size (Shift keeps the shape) · arrow keys nudge">
          {src && track?.video ? <><video ref={vid} src={src} muted playsInline style={{ objectFit: fit }} /><FxHost video={vid} /></> : <div className="vc-empty">Video</div>}
          <i className="vc-veil" style={{ opacity: 1 - outputs.level }} />
          {(['nw', 'ne', 'sw', 'se'] as const).map((c) => <span key={c} className={'vc-handle ' + c} onPointerDown={(e) => drag(e, c)} />)}
        </div>
      </div>
      <div className="vc-tools">
        {field('X', 'x', width)}{field('Y', 'y', height)}{field('W', 'w', width)}{field('H', 'h', height)}
        <label className="vc-num">Fit<select value={fit} onChange={(e) => outputs.setScreen({ fit: e.target.value as 'contain' | 'cover' | 'fill' })}><option value="contain">Fit inside</option><option value="cover">Fill (crop)</option><option value="fill">Stretch</option></select></label>
        <Button size="sm" variant="outline" onClick={() => set({ x: 0, y: 0, w: 1, h: 1 })}>Full screen</Button>
        <Button size="sm" variant="outline" onClick={() => set({ ...b, x: (1 - b.w) / 2, y: (1 - b.h) / 2 })}>Centre</Button>
        <Button size="sm" variant="ghost" onClick={videoShape} disabled={!track?.video}>Match the video&apos;s shape</Button>
      </div>
    </div>
  );
}
