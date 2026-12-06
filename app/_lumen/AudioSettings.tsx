'use client';
import { Mic, MicOff, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { follower } from './audio';
import { useLumen } from './context';
import { outputs } from './outputs';
import { setIntensity } from './prog';
import { Button, Slider } from './ui';

/** Settings → Audio & tempo: choose the input, watch the level, tune beat detection and the BPM range. */
export default function AudioSettingsCard() {
  const L = useLumen();
  const a = L.audio.settings;
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const meter = useRef<HTMLDivElement>(null);
  const beat = useRef<HTMLSpanElement>(null);
  const refresh = () => follower.devices().then(setDevices);
  useEffect(() => { refresh(); }, [L.audio.listening]);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (meter.current) meter.current.style.width = `${Math.round(follower.level * 100)}%`;
      if (beat.current) beat.current.style.opacity = String(Math.max(0.15, 1 - (performance.now() - follower.lastBeat) / 250));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const unnamed = devices.length > 0 && devices.every((d) => !d.label);
  return (
    <section className="settings-card">
      <div className="settings-section">
        <h2>Audio & tempo</h2>
        <p>Feed music into the Mac (built-in mic, an audio interface or a line from the desk) and Kinelight follows the beat. Effects set to BPM lock to it.</p>
        <div className="audio-row">
          <label>Input<select value={a.deviceId} onChange={(e) => L.audio.setSettings({ deviceId: e.target.value })}>
            <option value="">System default</option>
            {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Input ${i + 1}`}</option>)}
          </select></label>
          <Button variant="ghost" size="sm" onClick={refresh} title="Look for inputs again"><RefreshCw size={13} /></Button>
          <Button variant={L.audio.listening ? 'danger' : 'default'} onClick={L.audio.toggle}>{L.audio.listening ? <><MicOff size={15} />Stop listening</> : <><Mic size={15} />Start listening</>}</Button>
        </div>
        {unnamed && <p className="muted-note">Input names appear after you allow microphone access once — press Start listening.</p>}
        <div className="level-meter" aria-label="Input level"><div ref={meter} /><span ref={beat} className="meter-beat">BEAT</span></div>
        <Slider label="Sensitivity" value={3.7 - a.sensitivity} min={1.2} max={2.5} step={0.05} onChange={(v) => L.audio.setSettings({ sensitivity: Math.round((3.7 - v) * 100) / 100 })} display={a.sensitivity <= 1.45 ? 'high' : a.sensitivity >= 2.1 ? 'low' : 'medium'} />
        <div className="field-grid three">
          <label>Lowest BPM<input type="number" min={40} max={a.maxBpm - 10} value={a.minBpm} onChange={(e) => L.audio.setSettings({ minBpm: Math.max(40, Number(e.target.value)) })} /></label>
          <label>Highest BPM<input type="number" min={a.minBpm + 10} max={300} value={a.maxBpm} onChange={(e) => L.audio.setSettings({ maxBpm: Math.min(300, Number(e.target.value)) })} /></label>
          <label>Now<span className="bpm-now">{Math.round(L.tempo.bpm * 10) / 10} BPM</span></label>
        </div>
        <p className="muted-note">Detected tempos outside this range are halved or doubled, so a 70 BPM half-time feel reads as 140.</p>
        <label className="toggle-row"><input type="checkbox" checked={a.lockBpm} onChange={(e) => L.audio.setSettings({ lockBpm: e.target.checked })} /><span><strong>Lock the BPM</strong><small>Keep the tempo you typed or tapped; the audio only keeps effects on the beat.</small></span></label>
        <LightsTiming />
        <label className="toggle-row"><input type="checkbox" checked={a.autoStart} onChange={(e) => L.audio.setSettings({ autoStart: e.target.checked })} /><span><strong>Listen when Kinelight opens</strong><small>Starts the audio input automatically next time.</small></span></label>
      </div>
    </section>
  );
}

/**
 * Lights timing: how much later (or earlier) the lights run than a playing track's clock. Sound takes time to leave
 * the Mac (more over Bluetooth or AirPlay) and lights take time to react, so "on the beat" in the file isn't on the
 * beat in the room until the two are lined up. Test: select some lights, press Test — a click twice a second with the
 * lights flashing on it — and slide until the flash and the click land together.
 */
function LightsTiming() {
  const L = useLumen();
  const ms = L.audio.settings.lightsLateMs || 0;
  const [testing, setTesting] = useState(false);
  const live = useRef({ ms, fixtures: L.selectedFixtures, setProg: L.setProg }); useEffect(() => { live.current = { ms, fixtures: L.selectedFixtures, setProg: L.setProg }; });
  const before = useRef(L.prog);
  useEffect(() => {
    if (!testing) return;
    before.current = L.prog;
    const ctx = new AudioContext() as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (ctx.setSinkId && outputs.sound.sinkId) ctx.setSinkId(outputs.sound.sinkId).catch(() => { /* the default output */ });
    const timers: number[] = [];
    let next = ctx.currentTime + 0.3;
    const beat = window.setInterval(() => {
      while (next < ctx.currentTime + 0.4) {
        const at = next; next += 0.5;
        const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 1400; g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.4, at + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05); o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + 0.06);
        // The flash goes out when the lights' clock reaches the click: the click's own moment, moved by the setting.
        // (The sound's way out of the Mac is part of what the setting is making up for, so it isn't added here.)
        const wait = (at - ctx.currentTime) * 1000 + live.current.ms;
        timers.push(window.setTimeout(() => { const { fixtures, setProg } = live.current; setProg((p) => setIntensity(p, fixtures, 1)); timers.push(window.setTimeout(() => live.current.setProg((p) => setIntensity(p, live.current.fixtures, 0)), 90)); }, Math.max(0, wait)));
      }
    }, 100);
    return () => { window.clearInterval(beat); timers.forEach((t) => window.clearTimeout(t)); void ctx.close(); const was = before.current; live.current.setProg(() => was); };
  }, [testing]); // eslint-disable-line react-hooks/exhaustive-deps
  const none = !L.selectedFixtures.length;
  return (
    <div className="lights-timing">
      <Slider label="Lights timing" value={ms} min={-300} max={300} step={5} onChange={(v) => L.audio.setSettings({ lightsLateMs: Math.round(v) })} display={ms === 0 ? 'as the track' : `${Math.abs(ms)} ms ${ms > 0 ? 'later' : 'earlier'}`} />
      <div className="audio-row">
        <Button variant={testing ? 'danger' : 'outline'} size="sm" disabled={none && !testing} onClick={() => setTesting(!testing)} title={none ? 'Select some lights on Control first — they flash on the click' : 'A click twice a second with the selected lights flashing on it'}>{testing ? 'Stop the test' : 'Test: click and flash'}</Button>
        {ms !== 0 && <Button variant="ghost" size="sm" onClick={() => L.audio.setSettings({ lightsLateMs: 0 })}>Back to 0</Button>}
        <span className="muted-note">{none && !testing ? 'Select some lights on Control, then test.' : 'Slide until the flash and the click land together. Lights after the beat → earlier; before it → later. Timeline cues and the beat of a playing track both move with it.'}</span>
      </div>
    </div>
  );
}
