'use client';
import { AudioLines, Plus, RefreshCw, X } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { appAudio, type AppRoute } from './appAudio';
import { Button, Slider } from './ui';

const SPOTIFY = 'com.spotify.client';
const pairs = (channels: number) => (channels <= 1 ? [[0, '1']] : Array.from({ length: Math.floor(channels / 2) }, (_, i) => [i * 2, `${i * 2 + 1}–${i * 2 + 2}`])) as [number, string][];
const db = (v: number) => (v <= 0.0001 ? '−∞' : `${Math.round(20 * Math.log10(v))} dB`);

/** What a route is doing, in a few words (and what to do about it). */
function statusText(r: AppRoute): [string, string] {
  const app = r.name || 'the app';
  switch (r.status) {
    case 'playing': return ['ok', (r.meter || 0) > 0.001 ? 'Playing' : `On — waiting for ${app} to play`];
    case 'waiting': return ['wait', `Waiting for ${app} — open it and press play`];
    case 'silent': return ['bad', `${app} is playing but nothing reaches Kinelight. Allow Kinelight in System Settings › Privacy & Security › Screen & System Audio Recording, then turn this off and on.`];
    case 'no-output': return ['bad', `${r.outputName || 'That output'} isn’t connected`];
    case 'error': return ['bad', `Couldn’t start (${r.error || 'error'}) — trying again`];
    case 'starting': return ['wait', 'Starting…'];
    case 'stopped': return ['wait', 'Not running yet'];
    default: return ['off', 'Off — the app plays as normal'];
  }
}

/**
 * Settings › App audio: Spotify (or any app) out of its own output and channels, with a fader. The app goes quiet on
 * its usual speakers while Kinelight plays it, and back to normal when it's turned off.
 */
export default function AppAudioCard() {
  useSyncExternalStore(appAudio.subscribe, () => appAudio.version, () => 0);
  useEffect(() => appAudio.watch(), []);
  const { routes, apps, outputs } = appAudio;
  const save = (next: AppRoute[]) => void appAudio.setRoutes(next);
  const patch = (id: number, p: Partial<AppRoute>) => save(routes.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const add = () => {
    const app = apps.find((a) => a.bundle === SPOTIFY) || apps.find((a) => a.playing) || apps[0];
    const out = outputs[0];
    save([...routes, { id: Math.max(0, ...routes.map((r) => r.id)) + 1, bundle: app?.bundle || SPOTIFY, name: app?.name || 'Spotify', output: out?.uid || '', outputName: out?.name || '', channel: 0, level: 1, boost: 0, on: true }]);
  };
  if (!appAudio.known) return null; // an older bridge (not restarted since the update)
  return (
    <section className="settings-card">
      <div className="settings-section"><h2><AudioLines size={16} /> App audio</h2>
        <p>Play Spotify — or any app on this Mac — out of its own output and channels, with its own fader (MIDI too). While Kinelight plays it, the app goes quiet on its usual speakers; turn it off and the app plays as normal again.</p>
        {!appAudio.supported ? <p className="muted-note">{appAudio.reason}</p> : <>
          {appAudio.reason && <p className="muted-note app-audio-warn">{appAudio.reason}</p>}
          {appAudio.building && <p className="muted-note">Setting up app audio (first time only)…</p>}
          <div className="app-audio-list">
            {routes.map((r) => {
              const out = outputs.find((o) => o.uid === r.output);
              const [tone, text] = statusText(r);
              const known = apps.some((a) => a.bundle === r.bundle);
              return <div key={r.id} className={'app-audio-row' + (r.on ? '' : ' off')}>
                <div className="aa-top">
                  <label className="toggle-row aa-on" title="On: Kinelight plays it. Off: the app plays as normal."><input type="checkbox" checked={r.on} onChange={(e) => appAudio.setOn(r.id, e.target.checked)} /></label>
                  <label>App<select value={r.bundle} onChange={(e) => { const a = apps.find((x) => x.bundle === e.target.value); patch(r.id, { bundle: e.target.value, name: a?.name || e.target.value }); }}>
                    {!known && <option value={r.bundle}>{r.name || r.bundle} (not open)</option>}
                    {apps.map((a) => <option key={a.bundle} value={a.bundle}>{a.name}{a.playing ? '  ♪' : ''}</option>)}
                  </select></label>
                  <label>Output<select value={r.output} onChange={(e) => { const o = outputs.find((x) => x.uid === e.target.value); patch(r.id, { output: e.target.value, outputName: o?.name || '', channel: 0 }); }}>
                    {!out && <option value={r.output}>{r.outputName || 'Choose an output'}{r.output ? ' (not connected)' : ''}</option>}
                    {outputs.map((o) => <option key={o.uid} value={o.uid}>{o.name}</option>)}
                  </select></label>
                  <label>Channels<select value={r.channel} onChange={(e) => patch(r.id, { channel: Number(e.target.value) })}>
                    {pairs(out?.channels || 2).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                  </select></label>
                  <label title="Some apps come out quiet (more so on interfaces with many outputs): add some level here">Boost<select value={r.boost} onChange={(e) => patch(r.id, { boost: Number(e.target.value) })}>
                    {[0, 3, 6, 9, 12, 18].map((v) => <option key={v} value={v}>{v ? `+${v} dB` : 'none'}</option>)}
                  </select></label>
                  <Button size="sm" variant="ghost" onClick={() => save(routes.filter((x) => x.id !== r.id))} title="Remove — the app plays as normal again"><X size={14} /></Button>
                </div>
                <div className="aa-level">
                  <Slider label="Level" value={r.level} onChange={(v) => appAudio.setLevel(r.id, v)} display={db(r.level)} />
                  <div className="aa-meter" aria-label="Level coming through"><div style={{ width: `${Math.min(100, Math.round(Math.sqrt(r.meter || 0) * 100))}%` }} /></div>
                </div>
                <p className={'aa-status ' + tone}>{text}</p>
              </div>;
            })}
          </div>
          <div className="button-row">
            <Button onClick={add} disabled={!outputs.length}><Plus size={14} />Add an app</Button>
            <Button variant="ghost" size="sm" onClick={() => void appAudio.refresh(true)} title="Look again for apps making sound and for outputs"><RefreshCw size={13} />Look again</Button>
            {!outputs.length && <span className="muted-note">Looking for this Mac’s outputs…</span>}
          </div>
          <p className="muted-note">The first time, macOS asks to let Kinelight record this computer’s audio — that’s how it takes the app’s sound. Map a fader to it under MIDI & controllers › Sound & screen › App audio level.</p>
        </>}
      </div>
    </section>
  );
}
