'use client';
import { useLumen } from './context';
import { SPOTIFY_ACTIONS, spotifyUriOf } from './runningOrder';
import type { LxChange } from './types';

/** A Spotify step: what it does, which playlist (a saved one, or a pasted Spotify link), and its volume / seconds. */
export function SpotifyEdit({ lx, edit }: { lx: LxChange; edit: (p: Partial<LxChange>) => void }) {
  const L = useLumen();
  const sp = lx.spotify || { action: 'playUri' as const };
  const a = SPOTIFY_ACTIONS.find((x) => x.id === sp.action) || SPOTIFY_ACTIONS[0];
  const set = (p: Partial<NonNullable<LxChange['spotify']>>) => edit({ spotify: { ...sp, ...p } });
  const saved = L.show.spotifyPlaylists || [];
  const isSaved = saved.some((p) => p.uri === sp.uri);
  return <>
    <label onClick={(e) => e.stopPropagation()}>Spotify<select value={sp.action} onChange={(e) => set({ action: e.target.value as typeof sp.action })}>{SPOTIFY_ACTIONS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    {a.uri && <label onClick={(e) => e.stopPropagation()}>Playlist<select value={isSaved ? sp.uri : sp.uri ? '__link' : ''} onChange={(e) => { const v = e.target.value; if (v === '__link') set({ uri: sp.uri && !isSaved ? sp.uri : '' }); else set({ uri: v || undefined }); }}>
      <option value="">{a.id === 'fadeIn' ? 'What’s loaded in Spotify' : saved.length ? 'Choose a playlist…' : 'Paste a link →'}</option>
      {saved.map((p) => <option key={p.id} value={p.uri}>{p.name}</option>)}
      <option value="__link">A Spotify link…</option>
    </select></label>}
    {a.uri && !isSaved && <input className="sp-link" placeholder="Paste a Spotify link (Share › Copy link)" value={sp.uri || ''} onChange={(e) => set({ uri: spotifyUriOf(e.target.value) || undefined })} onClick={(e) => e.stopPropagation()} />}
    {a.volume && <label onClick={(e) => e.stopPropagation()}>to<input type="number" min={0} max={100} step={5} value={sp.volume ?? (a.id === 'fade' ? 30 : 80)} onChange={(e) => set({ volume: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />%</label>}
    {a.seconds && <label onClick={(e) => e.stopPropagation()}>over<input type="number" min={0} max={600} step={0.5} value={sp.seconds ?? 5} onChange={(e) => set({ seconds: Math.max(0, Number(e.target.value) || 0) })} />s</label>}
    {a.on && <label className="check" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!sp.on} onChange={(e) => set({ on: e.target.checked })} />On</label>}
  </>;
}

