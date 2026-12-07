'use client';
import { CloudUpload, Gamepad2, History, Radio, Save, Smartphone, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { normaliseShow } from './store';
import { useLumen } from './context';
import { midi } from './midi';
import { ApcPanel, MidiMapper } from './MidiPanels';
import DeckPanel from './DeckPanel';
import type { NetworkForm } from './types';
import { Button } from './ui';

/** Save a few bridge settings straight away (phone remote and OSC live there). */
function useBridgeSave() {
  const L = useLumen();
  return async (patch: Partial<NetworkForm>) => {
    const next = { ...L.networkForm, ...patch };
    L.setNetworkForm(next);
    try { await fetch(`${L.bridgeBase()}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }); L.refreshStatus(); }
    catch { L.notify('The Kinelight bridge isn\'t running — restart Kinelight to change this'); }
  };
}

export function PhoneRemoteCard() {
  const L = useLumen();
  const save = useBridgeSave();
  const nf = L.networkForm;
  const on = nf.remoteEnabled !== false;
  const nets = L.status?.interfaces || [];
  // Which network the phones are on (the Mac can be on several: venue Wi-Fi, the lighting network…).
  const [net, setNet] = useState(() => { try { return localStorage.getItem('kinelight-remote-net') || ''; } catch { return ''; } });
  const pickNet = (a: string) => { setNet(a); try { localStorage.setItem('kinelight-remote-net', a); } catch { /* not kept */ } };
  const chosen = nets.find((i) => i.address === net) || nets[0];
  const ips = chosen ? [chosen.address] : [];
  return (
    <section className="settings-card">
      <div className="settings-section"><h2><Smartphone size={16} /> Phone remote</h2>
        <p className="muted-note">GO, Back, Blackout, faders, cues and looks from a phone or iPad on the same network.</p>
        <label className="toggle-row"><input type="checkbox" checked={on} onChange={(e) => save({ remoteEnabled: e.target.checked })} /><span><strong>Allow phones to connect</strong><small>Anyone on this network with the address can use it — add a PIN to keep it to your crew</small></span></label>
        {on && <>
          {nets.length > 1 && <label className="remote-net">Network<select value={chosen?.address || ''} onChange={(e) => pickNet(e.target.value)}>
            {nets.map((i) => <option key={i.address} value={i.address}>{i.name} — {i.address}</option>)}
          </select></label>}
          <div className="remote-urls">
            {ips.length ? ips.map((ip) => <div key={ip}><div className="remote-url"><span>Open on the phone</span><strong>http://{ip}:8787/remote</strong></div><div className="remote-url"><span>iPad app (Safari › Share › Add to Home Screen)</span><strong>http://{ip}:8787/ipad</strong></div></div>)
              : <p className="muted-note">Restart Kinelight to see the address.</p>}
          </div>
          <div className="field-grid two">
            <label>PIN (optional)<input inputMode="numeric" maxLength={8} placeholder="No PIN" value={nf.remotePin || ''} onChange={(e) => L.setNetworkForm({ ...nf, remotePin: e.target.value.replace(/\D/g, '') })} onBlur={() => save({ remotePin: nf.remotePin || '' })} /></label>
            <div className="remote-tip"><b>iPhone:</b> open the address in Safari, tap Share → <b>Add to Home Screen</b>. It then opens full screen like an app.</div>
          </div>
        </>}
      </div>
    </section>
  );
}

/** The device worth naming: the APC (or another real controller) rather than every port the Mac lists. */
const mainDevice = (list: string[]) => list.find((d) => /apc/i.test(d)) || list.find((d) => !/iac|bus|network|session|through/i.test(d)) || list[0];

export function MidiOscCard() {
  const L = useLumen();
  const save = useBridgeSave();
  useSyncExternalStore(midi.subscribe, () => midi.version, () => 0);
  const [oscPort, setOscPort] = useState(String(L.networkForm.oscPort || 8000));
  const osc = L.status?.remote?.osc;
  const oscOn = L.networkForm.oscEnabled !== false;
  return (
    <section className="settings-card">
      <div className="settings-section"><h2><Gamepad2 size={16} /> MIDI controller</h2>
        <p>Plug in any MIDI controller. Choose what to control, press Learn, then move the fader or press the button you want for it.</p>
        {!midi.enabled ? <div className="button-row"><Button onClick={() => void midi.enable()}>Connect MIDI</Button>{midi.error && <span className="muted-note">{midi.error}</span>}</div> : <>
          <p className="midi-status">{midi.devices.length ? <>Connected: <b title={midi.devices.join('\n')}>{mainDevice(midi.devices)}</b>{midi.devices.length > 1 && <span className="muted-note"> (+{midi.devices.length - 1} more)</span>}</> : 'No MIDI device plugged in yet'}{midi.last && <span> · last: {midi.last}</span>}</p>
          <ApcPanel />
          <MidiMapper />
        </>}
      </div>
      <div className="settings-section"><h2><Gamepad2 size={16} /> Stream Deck</h2>
        <DeckPanel />
      </div>
      <div className="settings-section"><h2><Radio size={16} /> OSC</h2>
        <p>Let QLab, TouchOSC, a sound desk or a video server fire Kinelight. Send OSC to this Mac on the port below (older <code>/lumen/…</code> addresses still work).</p>
        <div className="field-grid two">
          <label className="toggle-row"><input type="checkbox" checked={oscOn} onChange={(e) => save({ oscEnabled: e.target.checked })} /><span><strong>Listen for OSC</strong><small>{oscOn ? `On port ${osc?.port || L.networkForm.oscPort || 8000}` : 'Off — turn on to see the settings'}</small></span></label>
          {oscOn && <label>UDP port<input inputMode="numeric" value={oscPort} onChange={(e) => setOscPort(e.target.value.replace(/\D/g, ''))} onBlur={() => save({ oscPort: Math.max(1024, Math.min(65535, Number(oscPort) || 8000)) })} /></label>}
        </div>
        {oscOn && <>
        <div className="osc-table">
          {[['/kinelight/go', 'GO'], ['/kinelight/back', 'Back'], ['/kinelight/blackout 1 · 0', 'Blackout on / off (no value: toggle)'], ['/kinelight/master 0–1', 'Master fader'], ['/kinelight/group/3 0–1', 'Third group’s fader'], ['/kinelight/cue 12', 'Jump to cue 12'], ['/kinelight/look/2', 'Fire the second look'], ['/kinelight/tap', 'Tap tempo']].map(([a, d]) => <div key={a}><code>{a}</code><span>{d}</span></div>)}
        </div>
        <div className="field-grid two">
          <label>Send OSC to (IP)<input placeholder="e.g. 192.168.1.20 — QLab's Mac" defaultValue={L.networkForm.oscOutHost || ''} onBlur={(e) => save({ oscOutHost: e.target.value.trim() })} /></label>
          <label>Port<input inputMode="numeric" defaultValue={String(L.networkForm.oscOutPort || 53000)} onBlur={(e) => save({ oscOutPort: Math.max(1, Math.min(65535, Number(e.target.value) || 53000)) })} /></label>
        </div>
        <p className="midi-status">When a cue runs Kinelight sends <code>/kinelight/cue/fired number name</code>, and <code>/kinelight/blackout 1 · 0</code> when blackout changes{osc?.lastOut ? <> — last sent <code>{osc.lastOut.address} {osc.lastOut.args.join(' ')}</code></> : null}.</p>
        <p className="midi-status">{osc?.last ? <>Last message: <code>{osc.last.address} {osc.last.args.join(' ')}</code> from {osc.last.from}{osc.last.used ? '' : ' — not a Kinelight address'}</> : 'No OSC received yet.'}</p>
        </>}
      </div>
    </section>
  );
}

type Cloud = { folders: { kind: string; name: string; path: string }[]; current: string; enabled: boolean; last: { at: string; ok: boolean; error?: string; path: string } | null };
type Version = { file: string; where: 'mac' | 'cloud'; savedAt: string; bytes: number };

/** Backups: copy every save into Google Drive (or Dropbox / iCloud), save a copy now, and roll back to any saved version. */
export function BackupsCard() {
  const L = useLumen();
  const save = useBridgeSave();
  const [cloud, setCloud] = useState<Cloud | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [showAll, setShowAll] = useState(false);
  const load = async () => {
    // An older bridge (not restarted since the update) answers {"error":"Not found"} — treat that as "not available yet".
    try {
      const c = await (await fetch(`${L.bridgeBase()}/cloud`)).json() as Partial<Cloud>;
      setCloud(Array.isArray(c.folders) ? { folders: c.folders, current: c.current || '', enabled: c.enabled !== false, last: c.last ?? null } as Cloud : null);
      const v = await (await fetch(`${L.bridgeBase()}/backups`)).json() as { backups?: Version[] };
      setVersions(Array.isArray(v.backups) ? v.backups : []);
    }
    catch { setCloud(null); }
  };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = async (path: string) => { await save({ cloudDir: path, cloudEnabled: !!path }); await load(); if (path) L.notify('Backups now copy to ' + (cloud?.folders?.find((f) => f.path === path)?.name || path)); };
  const now = async () => {
    try { const r = await (await fetch(`${L.bridgeBase()}/backup-now`, { method: 'POST' })).json() as { ok?: boolean; error?: string; cloud?: Cloud['last'] }; L.notify(r.ok ? `Saved a copy${r.cloud?.ok ? ' — also in ' + (cloud?.folders?.find((f) => f.path === cloud?.current)?.kind || 'the cloud') : ''}` : r.error || 'Could not save'); void load(); }
    catch { L.notify('The Kinelight bridge isn\'t running — restart Kinelight to save copies'); }
  };
  const restore = async (v: Version) => {
    if (!window.confirm(`Go back to the show as it was at ${new Date(v.savedAt).toLocaleString()}? The show on screen is replaced (it's backed up first).`)) return;
    try {
      await fetch(`${L.bridgeBase()}/backup-now`, { method: 'POST' });
      const r = await (await fetch(`${L.bridgeBase()}/backup-file?file=${encodeURIComponent(v.file)}&where=${v.where}`)).json() as { show?: unknown };
      if (!r.show) throw new Error();
      L.setShow(() => normaliseShow(r.show)); L.notify(`Show restored from ${new Date(v.savedAt).toLocaleString()}`);
    } catch { L.notify('Could not open that version'); }
  };
  const drive = cloud?.folders?.filter((f) => f.kind === 'Google Drive') || [];
  const list = showAll ? versions : versions.slice(0, 8);
  return (
    <section className="settings-card">
      <div className="settings-section"><h2><CloudUpload size={16} /> Backups</h2>
        <p>Every change is saved in the showcontrol folder on this Mac. Pick a cloud folder and each save is copied there too — with Google Drive for desktop installed, that's your Google Drive, on every computer you use.</p>
        {!cloud ? <p className="muted-note">Restart Kinelight to set up backups.</p> : <>
          <div className="cloud-choices">
            {cloud.folders.map((f) => <button key={f.path} className={'cloud-choice' + (cloud.current === f.path ? ' on' : '')} onClick={() => pick(cloud.current === f.path ? '' : f.path)}><strong>{f.name}</strong><small>{f.path.replace(/^\/Users\/[^/]+/, '~')}/Kinelight Backups</small>{cloud.current === f.path && <em>Copying here</em>}</button>)}
            {!drive.length && <div className="cloud-choice missing"><strong>Google Drive not found</strong><small>Install Google Drive for desktop and sign in — it appears here, no password needed in Kinelight.</small><a href="https://www.google.com/drive/download/" target="_blank" rel="noreferrer">Get Google Drive for desktop</a></div>}
          </div>
          <div className="button-row">
            <Button onClick={now}><Save size={15} />Save a copy now</Button>
            <span className="muted-note">{cloud.last ? (cloud.last.ok ? `Last cloud copy ${new Date(cloud.last.at).toLocaleString()}` : `Last cloud copy failed: ${cloud.last.error}`) : cloud.current ? 'Copies on the next change' : 'No cloud folder chosen'}</span>
          </div>
        </>}
      </div>
      {versions.length > 0 && <div className="settings-section"><h2><History size={16} /> Saved versions</h2>
        <p>A version is kept every 10 minutes while you work (and whenever you press Save a copy now). Go back to any of them.</p>
        <div className="versions">
          {list.map((v) => <div key={v.where + v.file} className="version"><span><b>{new Date(v.savedAt).toLocaleString()}</b><small>{v.where === 'cloud' ? 'Cloud' : 'This Mac'} · {Math.round(v.bytes / 1024)} KB</small></span><Button size="sm" variant="outline" onClick={() => restore(v)}>Restore</Button></div>)}
        </div>
        {versions.length > 8 && <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${versions.length}`}</Button>}
      </div>}
    </section>
  );
}
