'use client';
import { Mic, Plus, RefreshCw, Trash2, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { appAudio, KINELIGHT, type AppInput, type MixFeed, type Mixer, type MixSource } from './appAudio';
import { useLumen } from './context';
import { outputs } from './outputs';
import { Button, PageHead } from './ui';

const SPOTIFY = 'com.spotify.client';
const pairs = (channels: number) => (channels <= 1 ? [[0, '1']] : Array.from({ length: Math.floor(channels / 2) }, (_, i) => [i * 2, `${i * 2 + 1}–${i * 2 + 2}`])) as [number, string][];
const db = (v: number) => (v <= 0.0001 ? 'off' : `${Math.round(20 * Math.log10(v))} dB`);
const meterPct = (p = 0) => Math.min(100, Math.round(Math.sqrt(p) * 100));

/** One upright fader with its meter. */
function Strip({ label, sub, value, onChange, meter, tone, title, muted, onMute }: { label: string; sub?: string; value: number; onChange: (v: number) => void; meter?: number; tone?: string; title?: string; /** A source's mute (in every feed). */ muted?: boolean; onMute?: () => void }) {
  return <div className={'mx-strip' + (tone ? ' ' + tone : '') + (muted ? ' src-muted' : '')} title={title}>
    <div className="mx-name"><b>{label}</b>{sub && <small>{sub}</small>}</div>
    <div className="mx-fader">
      <div className="mx-meter"><div style={{ height: `${meterPct(meter)}%` }} /></div>
      <input type="range" min={0} max={1} step={0.005} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={`${label} level`} />
    </div>
    <em>{db(value)}</em>
    {onMute && <button type="button" className={'mx-smute' + (muted ? ' on' : '')} onClick={onMute} aria-pressed={!!muted} title={muted ? `Unmute ${label} (everywhere)` : `Mute ${label} in every feed`} aria-label={`${muted ? 'Unmute' : 'Mute'} ${label}`}>M</button>}
  </div>;
}

/** Channel choices for an input: each one on its own, then each pair. */
const inputChoices = (channels: number) => [
  ...Array.from({ length: channels }, (_, i) => ({ key: `m${i}`, channel: i, stereo: false, label: `Input ${i + 1}` })),
  ...Array.from({ length: Math.floor(channels / 2) }, (_, i) => ({ key: `s${i * 2}`, channel: i * 2, stereo: true, label: `Inputs ${i * 2 + 1}–${i * 2 + 2} (stereo)` })),
];
const inName = (dev: AppInput | undefined, channel: number, stereo: boolean) => `${(dev?.name || 'Input').replace(/ (Microphone|Input)$/i, '')}${(dev?.channels || 1) > 1 ? ` ${stereo ? `${channel + 1}–${channel + 2}` : channel + 1}` : ''}`;
const srcSub = (s: MixSource, st: string | undefined, v: number) => {
  if (s.kind === 'input') return st === 'no-input' ? 'not connected' : st === 'no-mic' ? 'no mic access' : st === 'rate' ? 'wrong rate' : v > 0 ? (s.stereo ? 'stereo in' : 'input') : 'off';
  return v > 0 ? (st === 'silent' ? 'no sound!' : st === 'waiting' ? 'waiting' : '') : 'off';
};
const srcTip = (s: MixSource, st: string | undefined, v: number) => {
  if (s.kind === 'input') return st === 'no-input' ? `${s.inputName || 'Its input device'} isn’t connected` : st === 'no-mic' ? 'Kinelight isn’t allowed to use the microphone: System Settings › Privacy & Security › Microphone' : st === 'rate' ? `${s.inputName || 'The input'} can’t run at the same sample rate as this output` : `${s.name} (${s.inputName}): up from 0 and it plays here. Careful with a mic in a room it can hear — it can howl.`;
  return st === 'silent' ? `${s.name} is playing but nothing reaches Kinelight: allow Kinelight in System Settings › Privacy & Security › Screen & System Audio Recording` : v > 0 && st === 'waiting' ? `Waiting for ${s.name} to play` : `${s.name}: up from 0 and it plays here (and goes quiet on its own speakers)`;
};

/**
 * The sound mixer: a column for each feed (FOH, the foyer…) with a fader for each source in it — Kinelight's show
 * sound and any apps — and the feed's master and mute. FOH is where Kinelight's own sound already plays.
 */
export default function MixerPage() {
  const L = useLumen();
  useSyncExternalStore(appAudio.subscribe, () => appAudio.version, () => 0);
  useSyncExternalStore(outputs.subscribe, () => outputs.version, () => 0);
  useEffect(() => appAudio.watch(), []);
  const [browserOuts, setBrowserOuts] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => { void outputs.soundOutputs().then(setBrowserOuts); }, []);
  const m = appAudio.mixer, { apps } = appAudio, outs = appAudio.outputs;
  const save = (next: Mixer) => void appAudio.set(next);
  const patchFeed = (id: number, p: Partial<MixFeed>) => save({ ...m, feeds: m.feeds.map((f) => (f.id === id ? { ...f, ...p } : f)) });
  const nextId = (list: { id: number }[]) => Math.max(0, ...list.map((x) => x.id)) + 1;
  /** Kinelight's own sound is on the main feed's output: picking one there sets Settings › Sound output too. */
  const mainOutput = (uid: string, name: string) => {
    const b = browserOuts.find((d) => d.label && (d.label === name || d.label.includes(name) || name.includes(d.label.replace(/\s*\(.*\)$/, ''))));
    if (b) outputs.setSound({ sinkId: b.deviceId });
    else L.notify(`Choose ${name} in Settings › Sound output too, so Kinelight’s own sound plays there`);
    return uid;
  };
  const soundOutName = browserOuts.find((d) => d.deviceId === outputs.sound.sinkId)?.label || 'the Mac’s default output';
  const startMixer = () => {
    const match = outs.find((o) => soundOutName.includes(o.name) || o.name.includes(soundOutName.replace(/\s*\(.*\)$/, ''))) || outs[0];
    save({ feeds: [{ id: 1, name: 'FOH', output: match?.uid || '', outputName: match?.name || '', channel: 0, level: 1, mute: false, main: true }], sources: m.sources, sends: m.sends });
  };
  const addFeed = () => {
    const id = nextId(m.feeds), o = outs.find((x) => !m.feeds.some((f) => f.output === x.uid)) || outs[0];
    save({ ...m, feeds: [...m.feeds, { id, name: m.feeds.length === 1 ? 'Foyer' : `Feed ${id}`, output: o?.uid || '', outputName: o?.name || '', channel: 0, level: 1, mute: false, main: false }], sends: { ...m.sends, [`${id}:${KINELIGHT}`]: 0.8 } });
  };
  const addApp = (bundle: string) => {
    const a = apps.find((x) => x.bundle === bundle); if (!a || m.sources.some((s) => s.bundle === bundle)) return;
    save({ ...m, sources: [...m.sources, { id: nextId(m.sources), bundle, name: a.name, boost: 0 }] });
  };
  const notAdded = apps.filter((a) => !m.sources.some((s) => s.bundle === a.bundle));
  const ins = appAudio.inputs;
  const [addIn, setAddIn] = useState<{ uid: string; pick: string } | null>(null);
  const addInput = () => {
    if (!addIn) return;
    const dev = ins.find((d) => d.uid === addIn.uid), c = inputChoices(dev?.channels || 1).find((x) => x.key === addIn.pick) || { channel: 0, stereo: false };
    save({ ...m, sources: [...m.sources, { id: nextId(m.sources), kind: 'input', bundle: '', input: addIn.uid, inputName: dev?.name || '', channel: c.channel, stereo: c.stereo, name: inName(dev, c.channel, c.stereo), boost: 0 }] });
    setAddIn(null);
  };
  const patchSource = (id: number, p: Partial<MixSource>) => save({ ...m, sources: m.sources.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const inputs = m.sources.filter((s) => s.kind === 'input');
  return (
    <div className="page mixer-page">
      <PageHead eyebrow="SOUND" title="Sound mixer" text="Send the show, apps like Spotify and microphones to more than one place — FOH and the foyer, say — each at its own level. Every fader and mute can go on MIDI." />
      {!appAudio.known ? <p className="muted-note">Restart Kinelight to use the sound mixer.</p>
        : !appAudio.supported ? <p className="muted-note">{appAudio.reason}</p> : <>
          {appAudio.reason && <p className="muted-note mx-warn">{appAudio.reason}</p>}
          {appAudio.building && <p className="muted-note">Setting up the sound mixer (first time only)…</p>}
          {!m.feeds.length ? <section className="settings-card"><div className="settings-section">
            <h2>Start the mixer</h2>
            <p>FOH is where Kinelight’s sound plays now ({soundOutName}). It keeps playing exactly as it does; the mixer adds the foyer (or any other output) and apps on top.</p>
            <div className="button-row"><Button onClick={startMixer} disabled={!outs.length}><Plus size={14} />Start with FOH</Button>{!outs.length && <span className="muted-note">Looking for this Mac’s outputs…</span>}</div>
          </div></section> : <>
            <div className="mx-bar">
              <Button size="sm" onClick={addFeed} disabled={m.feeds.length >= 8}><Plus size={14} />Add a feed</Button>
              <label className="mx-add">Add an app<select value="" onChange={(e) => addApp(e.target.value)}>
                <option value="">{notAdded.length ? 'Choose…' : 'No other apps making sound'}</option>
                {[...notAdded].sort((a, b) => (b.bundle === SPOTIFY ? 1 : 0) - (a.bundle === SPOTIFY ? 1 : 0)).map((a) => <option key={a.bundle} value={a.bundle}>{a.name}{a.playing ? '  ♪' : ''}</option>)}
              </select></label>
              <Button size="sm" onClick={() => setAddIn(addIn ? null : { uid: ins[0]?.uid || '', pick: 'm0' })} disabled={m.sources.length >= 15} title="A microphone or line in — one channel, or a stereo pair"><Mic size={14} />Add an input</Button>
              <Button size="sm" variant="ghost" onClick={() => void appAudio.refresh(true)} title="Look again for apps, outputs and inputs"><RefreshCw size={13} />Look again</Button>
            </div>
            {addIn && <div className="mx-addin" role="group" aria-label="Add an input">
              {!ins.length ? <span className="muted-note">No inputs found on this Mac — plug one in and press Look again.</span> : <>
                <label>Device<select value={addIn.uid} onChange={(e) => setAddIn({ uid: e.target.value, pick: 'm0' })}>{ins.map((d) => <option key={d.uid} value={d.uid}>{d.name}</option>)}</select></label>
                <label>Channel<select value={addIn.pick} onChange={(e) => setAddIn({ ...addIn, pick: e.target.value })}>{inputChoices(ins.find((d) => d.uid === addIn.uid)?.channels || 1).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
                <Button size="sm" onClick={addInput}><Plus size={13} />Add</Button>
              </>}
              <Button size="sm" variant="ghost" onClick={() => setAddIn(null)}>Cancel</Button>
            </div>}
            {inputs.length > 0 && appAudio.mic === 'denied' && <p className="muted-note mx-warn">Kinelight isn’t allowed to use the microphone, so inputs are silent: System Settings › Privacy &amp; Security › Microphone › Kinelight.</p>}
            <div className="mx-feeds">
              {m.feeds.map((f) => {
                const out = outs.find((o) => o.uid === f.output), st = appAudio.status[String(f.id)], lv = appAudio.levels[String(f.id)];
                const srcStatus = (sid: number) => st?.sources?.[String(sid)];
                const muted = appAudio.mutedOf(f);
                const note = f.main ? 'Kinelight’s show sound plays here as it always has' : st?.status === 'no-output' ? `${f.outputName || 'Its output'} isn’t connected` : st?.status === 'error' ? `Couldn’t start (${st.error || 'error'}) — trying again` : st?.status === 'waiting' ? 'Waiting for something to play' : '';
                return <section key={f.id} className={'mx-feed' + (f.main ? ' main' : '') + (muted ? ' muted' : '')}>
                  <header>
                    <input className="mx-title" value={f.name} maxLength={40} onChange={(e) => patchFeed(f.id, { name: e.target.value })} aria-label="Feed name" />
                    {f.main && <span className="mx-badge" title="Kinelight's own sound (Settings › Sound output) plays on this feed">MAIN</span>}
                    {!f.main && <Button size="sm" variant="ghost" title="Remove this feed" onClick={() => { if (window.confirm(`Remove ${f.name}?`)) save({ ...m, feeds: m.feeds.filter((x) => x.id !== f.id) }); }}><Trash2 size={13} /></Button>}
                  </header>
                  <div className="mx-where">
                    <select value={f.output} onChange={(e) => { const o = outs.find((x) => x.uid === e.target.value); patchFeed(f.id, { output: f.main ? mainOutput(e.target.value, o?.name || '') : e.target.value, outputName: o?.name || '', channel: 0 }); }} aria-label="Output">
                      {!out && <option value={f.output}>{f.outputName || 'Choose an output'}{f.output ? ' (not connected)' : ''}</option>}
                      {outs.map((o) => <option key={o.uid} value={o.uid}>{o.name}</option>)}
                    </select>
                    <select value={f.channel} onChange={(e) => patchFeed(f.id, { channel: Number(e.target.value) })} aria-label="Channels" title={f.main ? 'Channels for the apps (Kinelight itself plays on 1–2)' : 'Output channels'}>
                      {pairs(out?.channels || 2).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
                    </select>
                  </div>
                  {note && <p className="mx-note">{note}</p>}
                  <div className="mx-strips">
                    {!f.main && <Strip label="Show" sub="Kinelight" value={appAudio.send(f.id, KINELIGHT)} onChange={(v) => appAudio.setSend(f.id, KINELIGHT, v)} meter={lv?.src?.[String(KINELIGHT)]} tone={srcStatus(KINELIGHT) === 'no-self' ? 'warn' : ''} title={srcStatus(KINELIGHT) === 'no-self' ? 'A copy of Kinelight’s sound needs the Kinelight Mac app (not the browser version)' : 'Pieces, sound clips and the soundboard — follows their fades'} />}
                    {m.sources.map((s) => {
                      const ss = srcStatus(s.id), v = appAudio.send(f.id, s.id);
                      const bad = ss === 'silent' || (s.kind === 'input' && (ss === 'no-input' || ss === 'no-mic' || ss === 'rate'));
                      return <Strip key={s.id} label={s.name} sub={srcSub(s, ss, v)} value={v} onChange={(x) => appAudio.setSend(f.id, s.id, x)} meter={lv?.src?.[String(s.id)]} tone={(bad ? 'warn' : '') + (s.kind === 'input' ? ' input' : '')} title={srcTip(s, ss, v)} muted={!!s.mute} onMute={() => appAudio.setSourceMute(s.id, !s.mute)} />;
                    })}
                    <div className="mx-master">
                      <Strip label={f.main ? 'FOH level' : 'Master'} sub={f.main ? 'show + apps' : ''} value={appAudio.masterOf(f)} onChange={(v) => appAudio.setMaster(f.id, v)} meter={lv?.out} />
                      <button type="button" className={'mx-mute' + (muted ? ' on' : '')} onClick={() => appAudio.setMute(f.id, !muted)} aria-pressed={muted}>{muted ? <><VolumeX size={13} />Muted</> : <><Volume2 size={13} />Mute</>}</button>
                    </div>
                  </div>
                </section>;
              })}
            </div>
            {inputs.length > 0 && <section className="settings-card mx-sources"><div className="settings-section">
              <h2>Inputs</h2>
              <p>A microphone or line in plays into each feed its fader is up in. M mutes it everywhere (on MIDI too). Keep a live mic out of a feed whose speakers it can hear, or it will howl.</p>
              {inputs.map((s) => {
                const dev = ins.find((d) => d.uid === s.input), here = !!dev;
                return <div key={s.id} className="mx-source">
                  <input className="mx-src-name" value={s.name} maxLength={40} onChange={(e) => patchSource(s.id, { name: e.target.value })} aria-label="Input name" />
                  <label>From<select value={s.input} onChange={(e) => { const d = ins.find((x) => x.uid === e.target.value); patchSource(s.id, { input: e.target.value, inputName: d?.name || '', channel: 0, stereo: false }); }}>
                    {!here && <option value={s.input}>{s.inputName || 'Its device'} (not connected)</option>}
                    {ins.map((d) => <option key={d.uid} value={d.uid}>{d.name}</option>)}
                  </select></label>
                  <label>Channel<select value={`${s.stereo ? 's' : 'm'}${s.channel || 0}`} onChange={(e) => { const c = inputChoices(dev?.channels || Math.max(2, (s.channel || 0) + 2)).find((x) => x.key === e.target.value); if (c) patchSource(s.id, { channel: c.channel, stereo: c.stereo }); }}>
                    {inputChoices(dev?.channels || Math.max(2, (s.channel || 0) + 2)).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </select></label>
                  <label title="Turn a quiet mic up">Gain<select value={s.boost} onChange={(e) => patchSource(s.id, { boost: Number(e.target.value) })}>
                    {[0, 3, 6, 9, 12, 18, 24].map((v) => <option key={v} value={v}>{v ? `+${v} dB` : 'none'}</option>)}
                  </select></label>
                  <button type="button" className={'mx-mute' + (s.mute ? ' on' : '')} onClick={() => appAudio.setSourceMute(s.id, !s.mute)} aria-pressed={!!s.mute}>{s.mute ? <><VolumeX size={13} />Muted</> : <><Volume2 size={13} />Mute</>}</button>
                  <Button size="sm" variant="ghost" onClick={() => save({ ...m, sources: m.sources.filter((x) => x.id !== s.id) })}><Trash2 size={13} />Remove</Button>
                </div>;
              })}
            </div></section>}
            {m.sources.some((s) => s.kind !== 'input') && <section className="settings-card mx-sources"><div className="settings-section">
              <h2>Apps</h2>
              <p>An app plays through the mixer wherever its fader is up — and goes quiet on its own speakers while it does. With all its faders down, it plays as normal.</p>
              {m.sources.filter((s) => s.kind !== 'input').map((s) => <div key={s.id} className="mx-source">
                <b>{s.name}</b>
                <button type="button" className={'mx-mute' + (s.mute ? ' on' : '')} onClick={() => appAudio.setSourceMute(s.id, !s.mute)} aria-pressed={!!s.mute}>{s.mute ? <><VolumeX size={13} />Muted</> : <><Volume2 size={13} />Mute</>}</button>
                <label title="Some apps come in quiet (more so with interfaces that have many outputs)">Boost<select value={s.boost} onChange={(e) => save({ ...m, sources: m.sources.map((x) => (x.id === s.id ? { ...x, boost: Number(e.target.value) } : x)) })}>
                  {[0, 3, 6, 9, 12, 18].map((v) => <option key={v} value={v}>{v ? `+${v} dB` : 'none'}</option>)}
                </select></label>
                <Button size="sm" variant="ghost" onClick={() => save({ ...m, sources: m.sources.filter((x) => x.id !== s.id) })}><Trash2 size={13} />Remove</Button>
              </div>)}
            </div></section>}
            <p className="muted-note">The first time an app (or a copy of the show) is played through here, macOS asks to let Kinelight record this computer’s audio — allow it. An input needs Kinelight to be allowed the microphone. Copies of the show’s sound follow its fades and the soundboard; muting FOH silences the copies too. MIDI: MIDI &amp; controllers › Sound &amp; screen.</p>
          </>}
        </>}
    </div>
  );
}
