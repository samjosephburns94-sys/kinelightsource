'use client';
import { Disc3, ExternalLink, Pause, Play, Plus, SkipBack, SkipForward, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLumen } from './context';
import { spotifyUriOf } from './runningOrder';
import { Button } from './ui';

type SpState = { running: boolean; state?: string; volume?: number; position?: number; track?: { name: string; artist: string; duration: number; url: string }; shuffling?: boolean; error?: string };
type Script = { id: string; name: string; what: string; args: string[]; script: string };

/**
 * Settings › Spotify AppleScript: Spotify on this Mac, driven through its AppleScript dictionary by the Kinelight bridge.
 * Open it, see what it's playing, try each script, and keep the playlists the running order picks from.
 */
export default function SpotifySettings() {
  const L = useLumen();
  const [st, setSt] = useState<SpState | null>(null);
  const [scripts, setScripts] = useState<Script[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [name, setName] = useState(''), [link, setLink] = useState('');
  const base = L.bridgeBase();
  const app = L.show.spotifyApp || 'Spotify';
  const [apps, setApps] = useState<string[]>([]);
  const [custom, setCustom] = useState(false);
  const run = async (action: string, args: Record<string, unknown> = {}) => {
    try { const r = await fetch(`${base}/spotify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, app, ...args }) }); const j = await r.json() as { ok?: boolean; error?: string }; if (!j.ok) L.notify(j.error || 'Spotify didn’t respond'); setTimeout(poll, 500); }
    catch { L.notify('Spotify needs the Kinelight bridge on this Mac — restart Kinelight'); }
  };
  const pollRef = useRef<() => void>(() => {});
  async function poll() { pollRef.current(); }
  useEffect(() => {
    let live = true;
    pollRef.current = async () => { try { const j = await (await fetch(`${base}/spotify/state?app=${encodeURIComponent(app)}`)).json() as SpState; if (live) { setSt(j); setOffline(false); } } catch { if (live) setOffline(true); } };
    void pollRef.current();
    fetch(`${base}/spotify/apps`).then((r) => r.json() as Promise<{ apps?: string[] }>).then((j) => { if (live) setApps(j.apps || []); }).catch(() => {});
    fetch(`${base}/spotify/scripts?app=${encodeURIComponent(app)}`).then((r) => r.json() as Promise<{ scripts?: Script[] }>).then((j) => { if (live) setScripts(j.scripts || []); }).catch(() => { if (live) setOffline(true); });
    const t = setInterval(() => void pollRef.current(), 2000);
    return () => { live = false; clearInterval(t); };
  }, [base, app]);
  const vol = useRef(0);
  const setVolume = (v: number) => { setSt((s) => (s ? { ...s, volume: v } : s)); window.clearTimeout(vol.current); vol.current = window.setTimeout(() => void run('volume', { volume: v }), 150); };
  const saved = L.show.spotifyPlaylists || [];
  const add = () => {
    const uri = spotifyUriOf(link);
    if (!/^spotify:(?:user:[^:]+:)?(playlist|album|track|artist|episode|show):[A-Za-z0-9]+$/.test(uri)) { L.notify('Paste a Spotify link — in Spotify: ··· › Share › Copy link'); return; }
    L.setShow((s) => ({ ...s, spotifyPlaylists: [...(s.spotifyPlaylists || []), { id: Date.now(), name: name.trim() || 'Playlist', uri }] }));
    setName(''); setLink('');
  };
  return <div className="settings-section spotify-settings"><h2><Disc3 size={18} /> Spotify AppleScript</h2>
    <p>Kinelight drives the Spotify app on this Mac through its AppleScript, so the running order can play a playlist, fade, pause or set the volume as part of the show (Shows › Add Spotify). The first time, macOS asks to let Kinelight control Spotify — say OK. Spotify plays through its own output, not Kinelight’s.</p>
    {offline && <p className="muted-note">The Kinelight bridge isn’t reachable — restart Kinelight (Start Kinelight.command) on this Mac.</p>}
    <div className="sp-app">
      <label>Spotify app<select value={custom || (apps.length && !apps.includes(app) && app !== 'Spotify') ? '__other' : app} onChange={(e) => { if (e.target.value === '__other') { setCustom(true); return; } setCustom(false); L.setShow((s) => ({ ...s, spotifyApp: e.target.value === 'Spotify' ? undefined : e.target.value })); }}>
        {[...new Set(['Spotify', ...apps])].map((a) => <option key={a} value={a}>{a}</option>)}
        <option value="__other">Another name…</option>
      </select></label>
      {(custom || (apps.length > 0 && !apps.includes(app) && app !== 'Spotify')) && <input placeholder="The app’s name, as in Applications (e.g. Spotify Old)" value={app} onChange={(e) => L.setShow((s) => ({ ...s, spotifyApp: e.target.value.replace(/[^A-Za-z0-9 ._()-]/g, '') || undefined }))} />}
      <small className="muted-note">The Spotify apps found on this Mac are listed; pick the one the show uses.</small>
    </div>
    <div className="sp-now">
      <Button onClick={() => void run('open')}><ExternalLink size={14} />Open Spotify</Button>
      <div className="sp-status">{!st ? 'Checking…' : !st.running ? 'Spotify isn’t open' : <><b>{st.state === 'playing' ? '▶ Playing' : st.state === 'paused' ? '❚❚ Paused' : '■ Stopped'}</b> {st.track?.name ? <>{st.track.name}<small> — {st.track.artist}</small></> : null}</>}</div>
      <div className="button-row">
        <Button size="sm" variant="outline" onClick={() => void run('previous')} aria-label="Previous track"><SkipBack size={13} /></Button>
        <Button size="sm" variant="outline" onClick={() => void run('playpause')} aria-label="Play or pause">{st?.state === 'playing' ? <Pause size={13} /> : <Play size={13} />}</Button>
        <Button size="sm" variant="outline" onClick={() => void run('next')} aria-label="Next track"><SkipForward size={13} /></Button>
      </div>
      <label className="sp-vol">Volume<input type="range" min={0} max={100} value={st?.volume ?? 0} disabled={!st?.running} onChange={(e) => setVolume(Number(e.target.value))} /><b>{st?.running ? `${st.volume}%` : '—'}</b></label>
    </div>
    <h3>Playlists</h3>
    <p className="muted-note">Save the playlists (or albums, tracks) your show uses, then pick them on a Spotify step. In Spotify: ··· › Share › Copy link.</p>
    <div className="sp-lists">
      {saved.map((p) => <div key={p.id} className="sp-list-row">
        <input value={p.name} onChange={(e) => L.setShow((s) => ({ ...s, spotifyPlaylists: (s.spotifyPlaylists || []).map((x) => (x.id === p.id ? { ...x, name: e.target.value } : x)) }))} aria-label="Playlist name" />
        <code>{p.uri}</code>
        <Button size="sm" variant="outline" onClick={() => void run('playUri', { uri: p.uri })}><Play size={12} />Play</Button>
        <button className="mini-btn danger" onClick={() => L.setShow((s) => ({ ...s, spotifyPlaylists: (s.spotifyPlaylists || []).filter((x) => x.id !== p.id) }))} aria-label="Remove"><Trash2 size={12} /></button>
      </div>)}
      <div className="sp-list-row add">
        <input placeholder="Name (e.g. Walk-in music)" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="Spotify link" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} />
        <Button size="sm" onClick={add}><Plus size={12} />Add</Button>
      </div>
    </div>
    <h3>The scripts</h3>
    <p className="muted-note">Every Spotify step runs one of these, with your playlist, volume and seconds put in. Nothing else is ever run.</p>
    <div className="sp-scripts">{(scripts || []).map((x) => <details key={x.id} className="sp-script">
      <summary><b>{x.name}</b><span>{x.what}</span>{x.args.length === 0 && <Button size="sm" variant="ghost" onClick={(e) => { e.preventDefault(); void run(x.id); }}><Play size={12} />Run</Button>}</summary>
      <pre>{x.script}</pre>
    </details>)}{scripts && !scripts.length && <p className="muted-note">No scripts — update Kinelight.</p>}</div>
  </div>;
}
