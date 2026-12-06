'use client';
import { ChevronDown, Mic, MicOff } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { tempoSources, type TempoSource } from './audio';
import { player } from './player';
import { useLumen } from './context';

/** Top-bar tempo: tap or type the BPM, or follow the beat from the audio input. Press T to tap. */
export default function TempoWidget() {
  const L = useLumen();
  const dot = useRef<HTMLSpanElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  // Flash the beat light on every beat, straight from the engine's clock.
  useEffect(() => {
    let raf = 0, last = -1;
    const tick = () => {
      const t = L.engine.tempo;
      const beat = ((performance.now() - t.anchor) / 60000) * t.bpm;
      const n = Math.floor(beat);
      if (dot.current) {
        dot.current.style.opacity = String(1 - Math.min(1, (beat - n) * 2.5) * 0.85);
        if (n !== last) { last = n; dot.current.dataset.downbeat = String(((n % 4) + 4) % 4 === 0); }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [L.engine]);

  const bpm = Math.round(L.tempo.bpm * 10) / 10;
  // Who is setting the tempo right now.
  const trackDriving = useSyncExternalStore((fn) => player.subscribe(fn), () => player.drivingTempo, () => false);
  const src = L.audio.settings.source;
  const usesMic = src === 'auto' || src === 'mic';
  const driver = (src === 'auto' || src === 'track') && trackDriving ? 'Track' : usesMic && L.audio.listening ? 'Mic' : usesMic ? 'Mic off' : 'Manual';
  return (
    <div className="tempo">
      <span className="beat-dot" ref={dot} aria-hidden="true" />
      <input className="bpm-input" aria-label="Tempo in BPM" value={draft ?? String(bpm)} onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { const n = Number(draft); if (draft != null && n >= 30 && n <= 300) L.setBpm(n); setDraft(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      <small>BPM</small>
      <button className="tap-btn" onClick={L.tap} title="Tap the beat (T)">TAP</button>
      <button className={'tempo-btn tempo-more' + (more ? ' on' : '')} onClick={() => setMore((m) => !m)} aria-expanded={more} aria-label="More tempo options" title="Half / double time, where the beat comes from"><ChevronDown size={13} /></button>
      {more && <>
      <button className="tempo-btn" onClick={() => L.setBpm(L.tempo.bpm / 2)} title="Half time">½</button>
      <button className="tempo-btn" onClick={() => L.setBpm(L.tempo.bpm * 2)} title="Double time">×2</button>
      <label className="tempo-src" title={tempoSources.find((x) => x[0] === src)?.[2]}>
        <select value={src} onChange={(e) => L.audio.setSettings({ source: e.target.value as TempoSource })} aria-label="BPM source">
          {tempoSources.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <em className={'drv-' + driver.toLowerCase().replace(' ', '-')} title="What is setting the BPM right now">{driver}</em>
      </label>
      <button className={'tempo-btn mic' + (L.audio.listening ? ' on' : '')} onClick={L.audio.toggle} title={L.audio.listening ? 'Stop following the music' : 'Follow the beat from the audio input (set it up in Settings)'}>{L.audio.listening ? <Mic size={13} /> : <MicOff size={13} />}</button>
      </>}
    </div>
  );
}
