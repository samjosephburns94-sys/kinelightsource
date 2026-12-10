'use client';
/**
 * Bottle shows (side bar): password first, then the Schedule — today's shows (red when one is due), pre-booked ones
 * and completed ones. Create a show (a bottle show from Shows, or a custom one: the client, what they're celebrating,
 * four interests, favourite colour, a Spotify song, a message and a time), open one to Standby, GO and Complete.
 * Bottle shows › Settings: the password, the fades, which pieces are bottle shows and Spotify search.
 * The bottle girls do all of this on their phones too, at /bottle on this Mac.
 */
import { Check, ChevronLeft, Lock, MonitorUp, Plus, Search, Settings2, Smartphone, Trash2, Wine } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLumen } from './context';
import { allTracks } from './acts';
import { Button } from './ui';
import { BOTTLE_EVENT, CELEBRATE, COLOURS, INTERESTS, LIVE, bottleApi, celebrating, isDue, lengthOf, mmss, useBottleState, type Booking, type BottleBase, type BottleState, type BottleTrack } from './bottle';

type Tab = 'schedule' | 'create' | 'settings';
const UNLOCK = 'kinelight-bottle-unlocked';
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
const sameDay = (a: string | number, b: string | number) => new Date(a).toDateString() === new Date(b).toDateString();

export function openBottleScreen(notify: (m: string) => void) {
  if (!window.open('/?screen=bottle', 'kinelight-bottle-screen', 'popup,width=1280,height=720')) notify('Allow pop-ups for Kinelight to open the bottle screen');
}

export default function BottleShowsPage() {
  const L = useLumen();
  const { st, offline, refresh } = useBottleState(1000);
  const [unlocked, setUnlocked] = useState(() => { try { return sessionStorage.getItem(UNLOCK) === '1'; } catch { return false; } });
  const [tab, setTab] = useState<Tab>('schedule');
  const [open, setOpen] = useState<number | null>(null);
  const [edit, setEdit] = useState<Booking | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  // The Bottle Shows menu (menu bar): a tab, or lock.
  useEffect(() => {
    const on = (e: Event) => { const w = (e as CustomEvent<string>).detail; setOpen(null); if (w === 'lock') { try { sessionStorage.removeItem(UNLOCK); } catch { /* ignore */ } setUnlocked(false); } else if (w === 'schedule' || w === 'create' || w === 'settings') { setTab(w); if (w === 'create') setEdit(null); } };
    window.addEventListener(BOTTLE_EVENT, on); return () => window.removeEventListener(BOTTLE_EVENT, on);
  }, []);

  if (offline && !st) return <div className="bottle-page"><div className="bottle-empty">The Kinelight bridge isn’t answering — restart Kinelight on this Mac.</div></div>;
  if (!st) return <div className="bottle-page"><div className="bottle-empty">Loading bottle shows…</div></div>;
  if (!st.passwordSet) return <SetPassword first onDone={() => { try { sessionStorage.setItem(UNLOCK, '1'); } catch { /* ignore */ } setUnlocked(true); void refresh(); }} />;
  if (!unlocked) return <Unlock onDone={() => { try { sessionStorage.setItem(UNLOCK, '1'); } catch { /* ignore */ } setUnlocked(true); }} />;

  const booking = open != null ? st.bookings.find((b) => b.id === open) : null;
  return <div className="bottle-page">
    <header className="bottle-head">
      <div><small>{day(new Date(now).toISOString())}</small><h1><Wine size={20} /> Bottle shows</h1></div>
      <nav className="bottle-tabs" aria-label="Bottle shows">
        {(['schedule', 'create', 'settings'] as Tab[]).map((t) => <button key={t} className={tab === t && !booking ? 'on' : ''} onClick={() => { setTab(t); setOpen(null); if (t === 'create') setEdit(null); }}>{t === 'schedule' ? 'Schedule' : t === 'create' ? 'Create show' : <><Settings2 size={14} />Settings</>}</button>)}
      </nav>
      <div className="bottle-head-btns">
        <Button variant="outline" size="sm" onClick={() => openBottleScreen(L.notify)} title="The graphics for the bottle shows: put this window on the video output (full screen)"><MonitorUp size={13} />Bottle screen</Button>
        <Button variant="ghost" size="sm" onClick={() => { try { sessionStorage.removeItem(UNLOCK); } catch { /* ignore */ } setUnlocked(false); }} title="Lock Bottle shows"><Lock size={13} />Lock</Button>
      </div>
    </header>
    {offline && <div className="bottle-warn">Can’t reach the bridge — trying again…</div>}
    {booking ? <Detail b={booking} st={st} now={now} onBack={() => setOpen(null)} onEdit={() => { setEdit(booking); setTab('create'); setOpen(null); }} refresh={refresh} />
      : tab === 'schedule' ? <Schedule st={st} now={now} onOpen={setOpen} onCreate={() => { setEdit(null); setTab('create'); }} />
      : tab === 'create' ? <Create key={edit?.id ?? 'new'} st={st} edit={edit} onSaved={() => { setEdit(null); setTab('schedule'); void refresh(); }} />
      : <BottleSettings st={st} refresh={refresh} />}
  </div>;
}

/** The app's Button is type="button"; a form needs one that submits (click or Enter). */
const Submit = ({ children }: { children: React.ReactNode }) => <button type="submit" className="button button-default">{children}</button>;

function Unlock({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState(''), [err, setErr] = useState('');
  const go = async () => { try { const r = await bottleApi<{ ok: boolean }>('/bottle/check', { password: pw }); if (r.ok) onDone(); else { setErr('Wrong password'); setPw(''); } } catch (e) { setErr((e as Error).message); } };
  return <div className="bottle-page bottle-lock"><form onSubmit={(e) => { e.preventDefault(); void go(); }}>
    <small>Bottle shows</small><h1>Enter password</h1><p>Set in Bottle shows › Settings</p>
    <input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void go(); } }} aria-label="Password" />
    <div className="bottle-err">{err}</div>
    <Submit>Unlock</Submit>
  </form></div>;
}

function SetPassword({ first, onDone }: { first?: boolean; onDone: () => void }) {
  const [old, setOld] = useState(''), [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [err, setErr] = useState(''), [ok, setOk] = useState(false);
  const save = async () => {
    if (pw.length < 4) return setErr('Use at least 4 characters');
    if (pw !== pw2) return setErr('The two don’t match');
    try { await bottleApi('/bottle/settings', { password: pw, oldPassword: old }); setErr(''); setOk(true); setOld(''); setPw(''); setPw2(''); onDone(); } catch (e) { setErr((e as Error).message); }
  };
  // Enter in any box saves (the app's own key handling can swallow a form's Enter).
  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); void save(); } };
  const form = <form onSubmit={(e) => { e.preventDefault(); void save(); }} onKeyDown={enter} className="bottle-pw">
    {!first && <input type="password" placeholder="Current password" value={old} onChange={(e) => setOld(e.target.value)} aria-label="Current password" />}
    <input type="password" placeholder={first ? 'Password' : 'New password'} value={pw} onChange={(e) => setPw(e.target.value)} aria-label="New password" />
    <input type="password" placeholder="Same again" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-label="Password again" />
    <div className="bottle-err">{err}{ok && !err ? 'Password changed — phones sign in again' : ''}</div>
    <Submit>{first ? 'Set password' : 'Change password'}</Submit>
  </form>;
  return first ? <div className="bottle-page bottle-lock"><div><small>Bottle shows</small><h1>Set a password</h1><p>The bottle girls use it to sign in on their phones, and it opens this page.</p>{form}</div></div> : form;
}

function Row({ b, st, now, onOpen }: { b: Booking; st: BottleState; now: number; onOpen: (id: number) => void }) {
  const due = isDue(b, st, now), mins = Math.round((Date.parse(b.at) - now) / 60000), on = LIVE.includes(b.status), len = lengthOf(b, st);
  const status = b.status === 'complete' ? `Completed ${b.times.complete ? hhmm(b.times.complete) : ''}` : b.status === 'standby' ? 'STANDING BY' : b.status === 'ended' ? 'Finished — waiting for Complete' : on ? 'ON NOW' : due ? (mins > 0 ? `Due in ${mins} min` : 'Due now') : 'Scheduled';
  return <button className={'bottle-row' + (due ? ' due' : '') + (on ? ' on' : '') + (b.status === 'complete' ? ' done' : '')} onClick={() => onOpen(b.id)}>
    <span className="t">{sameDay(b.at, now) ? hhmm(b.at) : <>{day(b.at)}<small>{hhmm(b.at)}</small></>}</span>
    <span className="w"><b>{b.title}</b><small>{b.kind === 'custom' ? 'Custom' : 'Bottle show'}{len ? ` · ${mmss(len)}` : ''}</small></span>
    <span className="c">{b.client}{b.where ? <small>{b.where}</small> : null}</span>
    <span className="s">{status}{b.status === 'complete' && <Check size={14} />}</span>
  </button>;
}

function Schedule({ st, now, onOpen, onCreate }: { st: BottleState; now: number; onOpen: (id: number) => void; onCreate: () => void }) {
  const list = st.bookings.filter((b) => b.status !== 'cancelled').sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const openOnes = list.filter((b) => b.status !== 'complete');
  const today = openOnes.filter((b) => sameDay(b.at, now) || Date.parse(b.at) < now), later = openOnes.filter((b) => !today.includes(b));
  const done = list.filter((b) => b.status === 'complete').reverse().slice(0, 20);
  return <div className="bottle-body">
    <div className="bottle-sched-head"><div><h2>Schedule</h2><small>All views · {today.length} today · {later.length} pre-booked</small></div><Button onClick={onCreate}><Plus size={14} />Create show</Button></div>
    <div className="bottle-cols"><span>Time</span><span>Show</span><span>Client</span><span>Status</span></div>
    {today.length ? today.map((b) => <Row key={b.id} b={b} st={st} now={now} onOpen={onOpen} />) : <div className="bottle-empty">No bottle shows today. <Button size="sm" onClick={onCreate}><Plus size={12} />Create a show</Button></div>}
    <h3>Pre-booked bottle shows</h3>
    {later.length ? later.map((b) => <Row key={b.id} b={b} st={st} now={now} onOpen={onOpen} />) : <div className="bottle-empty">Nothing pre-booked</div>}
    {done.length > 0 && <><h3>Completed</h3>{done.map((b) => <Row key={b.id} b={b} st={st} now={now} onOpen={onOpen} />)}</>}
    <PhoneLink />
    <div className="bottle-foot"><Button onClick={onCreate}><Plus size={14} />Create show</Button></div>
  </div>;
}

/** Where the bottle girls open the app: this Mac's address on the network the phones use (as on Settings › Phone remote). */
function PhoneLink() {
  const L = useLumen();
  const nets = L.status?.interfaces || [];
  let net = ''; try { net = localStorage.getItem('kinelight-remote-net') || ''; } catch { /* ignore */ }
  const ip = (nets.find((i) => i.address === net) || nets[0])?.address;
  return <p className="bottle-phone"><Smartphone size={13} /> Bottle girls: on a phone on the same Wi-Fi, open {ip ? <code>http://{ip}:8787/bottle</code> : <>this Mac’s address with <code>:8787/bottle</code></>} and sign in with the password. Add it to the home screen to keep it like an app.</p>;
}

function Detail({ b, st, now, onBack, onEdit, refresh }: { b: Booking; st: BottleState; now: number; onBack: () => void; onEdit: () => void; refresh: () => Promise<void> }) {
  const L = useLumen();
  const [err, setErr] = useState('');
  const act = async (action: string) => {
    if (action === 'abort' && !window.confirm('Stop this bottle show? The lights go back to the operator.')) return;
    try { setErr(''); await bottleApi('/bottle/action', { id: b.id, action }); await refresh(); if (action === 'complete') onBack(); } catch (e) { setErr((e as Error).message); }
  };
  const del = async () => { if (!window.confirm(`Remove ${b.title} from the schedule?`)) return; try { await bottleApi('/bottle/delete', { id: b.id }); await refresh(); onBack(); } catch (e) { setErr((e as Error).message); } };
  const base = st.bases.find((x) => x.id === b.baseId), other = st.bookings.find((x) => x.id !== b.id && LIVE.includes(x.status));
  const run = st.run?.bookingId === b.id ? st.run : null, left = run?.endsAt ? Math.max(0, (run.endsAt - now) / 1000) : null;
  const due = isDue(b, st, now), mins = Math.round((Date.parse(b.at) - now) / 60000);
  const look = (id: number | null) => (id ? L.show.looks.find((x) => x.id === id)?.name : null);
  return <div className="bottle-body bottle-detail">
    <div className="bottle-detail-top"><button className="link-btn" onClick={onBack}><ChevronLeft size={14} />Schedule</button>
      <span className={'bottle-pill' + (due || b.status === 'standby' ? ' hot' : LIVE.includes(b.status) ? ' lime' : '')}>{b.status === 'standby' ? 'STANDING BY' : b.status === 'ended' ? 'FINISHED' : LIVE.includes(b.status) ? 'ON NOW' : b.status === 'complete' ? 'COMPLETED' : due ? (mins > 0 ? `Due in ${mins} min` : 'Due now') : `${day(b.at)} ${hhmm(b.at)}`}</span></div>
    <h2>{b.title}</h2>
    <p className="muted-note">{hhmm(b.at)}{b.where ? ` · ${b.where}` : ''}{lengthOf(b, st) ? ` · ${mmss(lengthOf(b, st))} show` : ''}{b.by ? ` · booked on ${b.by === 'phone' ? 'a phone' : 'the Mac'}` : ''}</p>
    <div className="bottle-cards">
      <div><small>Client</small><b>{b.client}</b>{celebrating(b) && <span>{celebrating(b)}</span>}</div>
      {b.kind === 'custom' ? <>
        <div><small>Interests</small><span className="bottle-chips">{b.interests.map((x) => <i key={x}>{x}</i>)}</span></div>
        <div><small>Favourite colour</small><span className="bottle-colour"><i style={{ background: b.color }} />{b.color}</span></div>
        <div><small>Track</small><b>{b.track?.name || '—'}</b><span>{b.track?.artist}{b.track?.url ? <> · <a href={b.track.url} target="_blank" rel="noreferrer">Spotify link</a></> : null}</span></div>
        <div><small>Lights</small><b>{look(b.lookId ?? st.settings.customLookId) || 'Graphics only (no look chosen)'}</b></div>
      </> : <div><small>Bottle show</small><b>{base?.name || 'Missing — it isn’t a bottle show any more'}</b>{base?.duration ? <span>{mmss(base.duration)}</span> : null}</div>}
      {b.message && <div><small>Personal message</small><b>{b.message}</b></div>}
    </div>
    {LIVE.includes(b.status) && b.status !== 'standby' ? <div className="bottle-running">
      <div className="big">{b.status === 'ended' ? '✓' : left != null && run?.phase === 'playing' ? mmss(left) : '…'}</div>
      <p>{b.status === 'ended' ? 'Lights faded to black — back to the operator within 30 seconds' : run?.phase === 'fadeout' ? 'Lights fading to off…' : run?.phase === 'playing' ? 'Playing' : 'Starting…'}</p>
      {run?.error && <p className="bottle-err">{run.error}</p>}
      <div className="bottle-btns"><Button onClick={() => void act('complete')}>Complete</Button>{b.status !== 'ended' && <Button variant="danger" onClick={() => void act('abort')}>Stop the show</Button>}</div>
      <p className="muted-note">Complete moves this show to Completed on the schedule.</p>
    </div> : b.status === 'complete' ? <p className="muted-note">Completed {b.times.complete ? hhmm(b.times.complete) : ''}.</p> : <>
      <p className="bottle-note">{b.status === 'standby' ? 'The operator has been warned and the club is fading down. GO fades the lights to off, then the show starts.' : 'Standby warns the busking operator and fades the club down. Then GO.'}</p>
      {other && <p className="bottle-err">{other.title} is on — complete it first.</p>}
      <div className="bottle-btns">
        {b.status === 'standby' ? <Button variant="danger" onClick={() => void act('abort')}>Stand down</Button> : <Button variant="outline" disabled={!!other} onClick={() => void act('standby')}>Standby</Button>}
        <Button className="bottle-go" disabled={b.status !== 'standby' || !!other} onClick={() => void act('go')}>GO</Button>
      </div>
      {b.status === 'scheduled' && <div className="bottle-btns small"><Button variant="ghost" size="sm" onClick={onEdit}>Edit</Button><Button variant="ghost" size="sm" onClick={() => void del()}><Trash2 size={12} />Remove</Button></div>}
    </>}
    {err && <p className="bottle-err">{err}</p>}
  </div>;
}

function Create({ st, edit, onSaved }: { st: BottleState; edit: Booking | null; onSaved: () => void }) {
  const L = useLumen();
  const [start] = useState(() => { const t = edit ? new Date(edit.at) : new Date(Date.now() + 3600000); if (!edit) t.setMinutes(Math.ceil(t.getMinutes() / 15) * 15, 0, 0); return t; });
  const pad = (n: number) => String(n).padStart(2, '0');
  const [kind, setKind] = useState<'custom' | 'base'>(edit?.kind || 'custom');
  const [f, setF] = useState({ client: edit?.client || '', where: edit?.where || '', celebrating: edit?.celebrating || '', celebratingOther: edit?.celebratingOther || '', message: edit?.message || '', baseId: edit?.baseId ?? st.bases[0]?.id ?? null, lookId: edit?.lookId ?? null as number | null, color: edit?.color || COLOURS[0], date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`, time: `${pad(start.getHours())}:${pad(start.getMinutes())}`, mins: 3 });
  const [interests, setInterests] = useState<string[]>(edit?.interests || []);
  const [track, setTrack] = useState<BottleTrack | null>(edit?.track || null);
  const [q, setQ] = useState(''), [results, setResults] = useState<BottleTrack[]>([]), [searching, setSearching] = useState(false), [err, setErr] = useState('');
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const looks = L.show.looks.filter((l) => l.showId === L.show.activeShow);
  const search = async () => {
    const s = q.trim(); if (!s) return;
    setSearching(true); setErr('');
    try {
      if (/open\.spotify\.com|^spotify:/.test(s)) { const j = await bottleApi<{ track: BottleTrack }>(`/bottle/spotify/link?url=${encodeURIComponent(s)}`); setTrack(j.track); setResults([]); }
      else { const j = await bottleApi<{ tracks: BottleTrack[] }>(`/bottle/spotify/search?q=${encodeURIComponent(s)}`); setResults(j.tracks); if (!j.tracks.length) setErr('Nothing found on Spotify'); }
    } catch (e) { setErr((e as Error).message); }
    setSearching(false);
  };
  const save = async () => {
    const at = new Date(`${f.date}T${f.time}`);
    if (!f.client.trim()) return setErr('Add the client’s name');
    if (kind === 'custom' && interests.length !== 4) return setErr('Pick 4 interests — they shape the graphics');
    if (kind === 'custom' && !track) return setErr('Find the song on Spotify');
    if (f.celebrating === 'Other' && !f.celebratingOther.trim()) return setErr('Type what they’re celebrating');
    if (Number.isNaN(at.getTime())) return setErr('Pick a date and time');
    try {
      await bottleApi('/bottle/booking', { id: edit?.id, kind, baseId: f.baseId, client: f.client, where: f.where, celebrating: f.celebrating, celebratingOther: f.celebratingOther, interests, color: f.color, track: track ? { ...track, durationMs: track.durationMs || Math.round(f.mins * 60000) } : null, message: f.message, lookId: f.lookId, at: at.toISOString(), by: 'mac' });
      L.notify(`${f.client}’s bottle show is on the schedule for ${hhmm(at.toISOString())}`);
      onSaved();
    } catch (e) { setErr((e as Error).message); }
  };
  return <div className="bottle-body bottle-create">
    <h2>{edit ? 'Edit show' : 'Create show'}</h2>
    <div className="bottle-seg"><button className={kind === 'custom' ? 'on' : ''} onClick={() => setKind('custom')}>Custom show</button><button className={kind === 'base' ? 'on' : ''} onClick={() => setKind('base')}>Bottle show</button></div>
    <div className="bottle-form">
      <label>Client name<input value={f.client} onChange={(e) => set({ client: e.target.value })} placeholder="e.g. Priya & Tom" maxLength={80} /></label>
      <label>Table or booth<input value={f.where} onChange={(e) => set({ where: e.target.value })} placeholder="e.g. Booth 3" maxLength={40} /></label>
      <div className="wide"><span>What are they celebrating?</span><div className="bottle-chips pick">{CELEBRATE.map((c) => <button key={c} className={f.celebrating === c ? 'on' : ''} onClick={() => set({ celebrating: f.celebrating === c ? '' : c })}>{c}</button>)}</div>
        {f.celebrating === 'Other' && <input value={f.celebratingOther} onChange={(e) => set({ celebratingOther: e.target.value })} placeholder="Type what they’re celebrating" maxLength={80} autoFocus />}</div>
      {kind === 'base' ? <label className="wide">Bottle show{st.bases.length ? <select value={f.baseId ?? ''} onChange={(e) => set({ baseId: Number(e.target.value) })}>{st.bases.map((x) => <option key={x.id} value={x.id}>{x.name}{x.duration ? ` · ${mmss(x.duration)}` : ''}</option>)}</select> : <span className="bottle-empty">No bottle shows yet — pick pieces in Settings › Bottle shows</span>}</label> : <>
        <div className="wide"><span>Interests — pick 4 (they change the graphics) <b className={interests.length === 4 ? 'ok' : ''}>{interests.length} of 4</b></span><div className="bottle-chips pick">{INTERESTS.map((x) => <button key={x} className={interests.includes(x) ? 'on' : ''} onClick={() => setInterests((l) => (l.includes(x) ? l.filter((y) => y !== x) : l.length < 4 ? [...l, x] : l))}>{x}</button>)}</div></div>
        <div className="wide"><span>Favourite colour</span><div className="bottle-swatches">{COLOURS.map((c) => <button key={c} className={f.color === c ? 'on' : ''} style={{ background: c }} onClick={() => set({ color: c })} aria-label={`Colour ${c}`} />)}<input type="color" value={f.color} onChange={(e) => set({ color: e.target.value })} aria-label="Any colour" /></div></div>
        <div className="wide"><span>Track (Spotify)</span>
          <div className="bottle-search"><input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} placeholder={st.settings.spotifySearch ? 'Search Spotify, or paste a song link' : 'Paste a Spotify song link (search needs the keys in Settings)'} /><Button size="sm" onClick={() => void search()} disabled={searching}><Search size={12} />{searching ? '…' : 'Find'}</Button></div>
          {/* eslint-disable-next-line @next/next/no-img-element -- Spotify album art, a remote picture */}
          {track && <div className="bottle-track on">{track.image ? <img src={track.image} alt="" /> : <i />}<span><b>{track.name}</b><small>{track.artist}{track.durationMs ? ` · ${mmss(track.durationMs / 1000)}` : ''} · {track.url.replace('https://', '')}</small></span><Check size={16} /></div>}
          {/* eslint-disable-next-line @next/next/no-img-element -- Spotify album art */}
          {results.filter((t) => t.uri !== track?.uri).map((t) => <button key={t.uri} className="bottle-track" onClick={() => { setTrack(t); setResults([]); }}>{t.image ? <img src={t.image} alt="" /> : <i />}<span><b>{t.name}</b><small>{t.artist}{t.durationMs ? ` · ${mmss(t.durationMs / 1000)}` : ''}</small></span></button>)}
          {track && !track.durationMs && <label>How long to play it (minutes)<input type="number" min={0.5} max={15} step={0.5} value={f.mins} onChange={(e) => set({ mins: Number(e.target.value) || 3 })} /></label>}
        </div>
        <label className="wide">Lights during the show<select value={f.lookId ?? ''} onChange={(e) => set({ lookId: e.target.value ? Number(e.target.value) : null })}><option value="">{st.settings.customLookId ? `The usual (${looks.find((l) => l.id === st.settings.customLookId)?.name || 'set in Settings'})` : 'None — just the graphics'}</option>{looks.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      </>}
      <label className="wide">Personal message (shown on the screen)<input value={f.message} onChange={(e) => set({ message: e.target.value })} placeholder="e.g. Congrats Priya & Tom!" maxLength={120} /></label>
      <div className="wide"><span>Pick a time</span><div className="bottle-when"><input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /><input type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} /></div></div>
    </div>
    {err && <p className="bottle-err">{err}</p>}
    <div className="bottle-foot"><Button onClick={() => void save()}>{edit ? 'Save changes' : 'Save to the schedule'}</Button></div>
  </div>;
}

function BottleSettings({ st, refresh }: { st: BottleState; refresh: () => Promise<void> }) {
  const L = useLumen();
  const s = st.settings;
  const [id, setId] = useState(s.spotifyClientId || ''), [secret, setSecret] = useState('');
  const put = async (p: Record<string, unknown>) => { try { await bottleApi('/bottle/settings', p); await refresh(); } catch (e) { L.notify((e as Error).message); } };
  const pieces = allTracks(L.show);
  const looks = L.show.looks.filter((l) => l.showId === L.show.activeShow);
  const bases = st.bases;
  const saveBases = (list: BottleBase[]) => void bottleApi('/bottle/bases', { bases: list }).then(refresh).catch((e: Error) => L.notify(e.message));
  // Keep the names and lengths in step with the pieces on the Shows page.
  useEffect(() => {
    const fresh = bases.map((b) => { const t = pieces.find((p) => p.id === b.id); return t ? { ...b, name: t.name, duration: Math.round(t.duration || 0) } : b; });
    if (JSON.stringify(fresh) !== JSON.stringify(bases)) saveBases(fresh);
  }, [JSON.stringify(pieces.map((p) => [p.id, p.name, p.duration]))]); // eslint-disable-line react-hooks/exhaustive-deps
  const num = (label: string, key: keyof typeof s, min: number, max: number, step: number, unit: string, scale = 1) => <label>{label}<span><input type="number" min={min} max={max} step={step} value={Math.round(Number(s[key]) * scale * 100) / 100} onChange={(e) => void put({ [key]: Number(e.target.value) / scale })} />{unit}</span></label>;
  return <div className="bottle-body bottle-settings">
    <section><h3>Password</h3><p className="muted-note">The bottle girls sign in with it on their phones; it also opens this page. Changing it signs every phone out.</p><SetPassword onDone={() => void refresh()} /></section>
    <section><h3>Bottle shows</h3><p className="muted-note">A bottle show is a piece on the Shows page: its song, video, timeline and cues — program it there like any piece (it has to be in the running order to run). Tick the pieces the bottle girls can pick.</p>
      {pieces.length ? <div className="bottle-bases">{pieces.map((p) => { const b = bases.find((x) => x.id === p.id); return <div key={p.id} className={'bottle-base' + (b ? ' on' : '')}>
        <label className="tick"><input type="checkbox" checked={!!b} onChange={(e) => saveBases(e.target.checked ? [...bases, { id: p.id, name: p.name, duration: Math.round(p.duration || 0), occasion: '', lookId: null }] : bases.filter((x) => x.id !== p.id))} />{p.name}<small>{p.duration ? mmss(p.duration) : 'no track'}</small></label>
        {b && <><input placeholder="Occasion (e.g. Birthday)" value={b.occasion} onChange={(e) => saveBases(bases.map((x) => (x.id === b.id ? { ...x, occasion: e.target.value } : x)))} />
          <select value={b.lookId ?? ''} onChange={(e) => saveBases(bases.map((x) => (x.id === b.id ? { ...x, lookId: e.target.value ? Number(e.target.value) : null } : x)))} title="A look fired as it starts (the piece's own cues take over from there)"><option value="">No starting look</option>{looks.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></>}
      </div>; })}</div> : <p className="bottle-empty">No pieces yet — add one on the Shows page (song, video and cues), then tick it here.</p>}
    </section>
    <section><h3>Custom shows</h3>
      <label>Lights for a custom show<select value={s.customLookId ?? ''} onChange={(e) => void put({ customLookId: e.target.value ? Number(e.target.value) : null })}><option value="">None — just the graphics</option>{looks.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      <p className="muted-note">Spotify search (for the song) uses a Spotify app’s keys: make one at developer.spotify.com › Dashboard › Create app, then copy its Client ID and Client secret here. Without them, paste a song link (Share › Copy song link). The song plays in the Spotify app on this Mac.</p>
      <div className="bottle-keys"><input placeholder="Client ID" value={id} onChange={(e) => setId(e.target.value)} /><input type="password" placeholder={s.spotifySecretSet ? 'Client secret (saved)' : 'Client secret'} value={secret} onChange={(e) => setSecret(e.target.value)} /><Button size="sm" onClick={() => { void put({ spotifyClientId: id, ...(secret ? { spotifySecret: secret } : {}) }); setSecret(''); }}>Save keys</Button></div>
      <p className="muted-note">{s.spotifySearch ? 'Search is on.' : 'Search is off.'}</p>
    </section>
    <section><h3>Fades and timings</h3><div className="bottle-nums">
      {num('Standby: the club fades down to', 'standbyLevel', 0, 100, 5, '%', 100)}
      {num('over', 'standbyFade', 0, 60, 0.5, 's')}
      {num('GO: lights fade to off over', 'goFade', 0, 30, 0.5, 's')}
      {num('The end: lights fade to black over', 'endFade', 0, 30, 0.5, 's')}
      {num('Back to the operator after', 'handBack', 0, 30, 1, 's')}
      {num('fading back in over', 'handBackFade', 0, 30, 0.5, 's')}
      {num('A show flashes red this long before it’s due', 'dueWarn', 1, 120, 1, 'min')}
    </div></section>
  </div>;
}
