'use client';
import { Camera, Play, SlidersVertical, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { appAudio, captureScene, faderNow, runScene, sceneFaders, type MixScene } from './appAudio';
import { useLumen } from './context';
import type { LxChange } from './types';
import { Button } from './ui';

const db = (v: number) => (v <= 0.0001 ? 'off' : `${Math.round(20 * Math.log10(v))} dB`);

/** A Mixer step in the running order: its fade time, and Edit (the mixer's faders, as this step sets them). */
export function MixerStepEdit({ lx, edit }: { lx: LxChange; edit: (p: Partial<LxChange>) => void }) {
  const [open, setOpen] = useState(false);
  const sc = lx.mixer || { levels: {}, secs: 3 };
  const n = Object.keys(sc.levels).length;
  return <>
    <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); setOpen(true); }} title="Set the mixer levels this step goes to"><SlidersVertical size={13} />Edit levels{n ? ` (${n})` : ''}</Button>
    <label onClick={(e) => e.stopPropagation()} title="How long the faders take to get there">Fade<input type="number" min={0} max={600} step={0.5} value={sc.secs} onChange={(e) => edit({ mixer: { ...sc, secs: Math.max(0, Math.min(600, Number(e.target.value) || 0)) } })} />s</label>
    {open && <MixerStepDialog lx={lx} scene={sc} save={(s) => edit({ mixer: s })} close={() => setOpen(false)} />}
  </>;
}

/**
 * The mixer as this step sets it: a column per feed, a fader for the show, each app and the master. A fader with its
 * name lit is in the step; click the name to leave it out (it's then left as it is when the step runs). Nothing here
 * changes the sound until Try it.
 */
function MixerStepDialog({ lx, scene, save, close }: { lx: LxChange; scene: MixScene; save: (s: MixScene) => void; close: () => void }) {
  const L = useLumen();
  useSyncExternalStore(appAudio.subscribe, () => appAudio.version, () => 0);
  useEffect(() => appAudio.watch(), []);
  const [s, setS] = useState<MixScene>(() => ({ levels: { ...scene.levels }, mutes: { ...(scene.mutes || {}) }, secs: scene.secs }));
  const faders = sceneFaders();
  const feeds = appAudio.mixer.feeds;
  const put = (k: string, v: number | null) => setS((x) => { const levels = { ...x.levels }; if (v == null) delete levels[k]; else levels[k] = v; return { ...x, levels }; });
  const missing = Object.keys(s.levels).filter((k) => !faders.some((f) => f.key === k));
  return <div className="modal-backdrop" onClick={close} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
    <div className="mx-step" role="dialog" aria-label="Mixer step" onClick={(e) => e.stopPropagation()}>
      <header><h2><SlidersVertical size={16} /> Mixer step{lx.note ? ` — ${lx.note}` : ''}</h2><button className="mini-btn" onClick={close} aria-label="Close"><X size={14} /></button></header>
      {!feeds.length ? <p className="muted-note">The Sound mixer has no feeds yet. Set it up first (Mixer in the side bar), then come back.</p> : <>
        <p className="muted-note">Set where each fader goes. A fader whose name is lit is part of this step — click the name to leave it out (it stays as it is). Nothing changes the sound until <b>Try it</b> or the step runs.</p>
        <div className="mx-feeds">
          {feeds.map((f) => {
            const mine = faders.filter((x) => x.feed.id === f.id), mute = s.mutes?.[f.name];
            return <section key={f.id} className={'mx-feed' + (f.main ? ' main' : '')}>
              <header><b className="mx-title">{f.name}</b>{f.main && <span className="mx-badge">MAIN</span>}</header>
              <div className="mx-strips">
                {mine.map((x) => {
                  const inStep = x.key in s.levels, v = inStep ? s.levels[x.key] : faderNow(x);
                  return <div key={x.key} className={'mx-strip' + (inStep ? '' : ' out') + (x.what === 'master' ? ' mx-master-strip' : '')}>
                    <button type="button" className="mx-name mx-pick" onClick={() => put(x.key, inStep ? null : Math.round(v * 1000) / 1000)} title={inStep ? 'In this step — click to leave it out' : 'Left as it is — click to put it in this step'}><b>{x.label}</b><small>{inStep ? 'in step' : 'left alone'}</small></button>
                    <div className="mx-fader"><input type="range" min={0} max={1} step={0.005} value={v} onChange={(e) => put(x.key, Number(e.target.value))} aria-label={`${f.name} ${x.label}`} /></div>
                    <em>{db(v)}</em>
                  </div>;
                })}
              </div>
              <label className="mx-mute-pick">Mute<select value={mute == null ? '' : mute ? 'mute' : 'on'} onChange={(e) => setS((x) => { const mutes = { ...(x.mutes || {}) }; if (!e.target.value) delete mutes[f.name]; else mutes[f.name] = e.target.value === 'mute'; return { ...x, mutes }; })}>
                <option value="">Leave as it is</option><option value="on">Unmute</option><option value="mute">Mute (at the end)</option>
              </select></label>
            </section>;
          })}
        </div>
        {missing.length > 0 && <p className="muted-note mx-warn">Also in this step, but not on this Mac’s mixer: {missing.map((k) => k.replace('::', ' · ')).join(', ')} (kept).</p>}
      </>}
      <footer className="button-row">
        <label title="How long the faders take to get there">Fade<input type="number" min={0} max={600} step={0.5} value={s.secs} onChange={(e) => setS((x) => ({ ...x, secs: Math.max(0, Math.min(600, Number(e.target.value) || 0)) }))} />s</label>
        <Button variant="outline" onClick={() => { const c = captureScene(s.secs); setS({ ...c, levels: { ...Object.fromEntries(Object.entries(s.levels).filter(([k]) => missing.includes(k))), ...c.levels } }); L.notify('Every fader taken from the mixer as it is now'); }} disabled={!feeds.length} title="Every fader as the mixer has it right now"><Camera size={14} />Take from the mixer now</Button>
        <Button variant="outline" onClick={() => { const r = runScene(s); L.notify(`Trying it: ${r.count} fader${r.count === 1 ? '' : 's'} over ${s.secs} s`); }} disabled={!Object.keys(s.levels).length}><Play size={14} />Try it</Button>
        <span style={{ flex: 1 }} />
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button onClick={() => { save(s); close(); }}>Save</Button>
      </footer>
    </div>
  </div>;
}
