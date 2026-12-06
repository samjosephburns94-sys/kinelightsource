'use client';
/**
 * Main + Backup: two Macs running the same show (the bridge side is server/peer.mjs).
 *
 * The Mac that is ON AIR sends what it is doing — the piece, the cue (and when it went), the playhead, blackout, the
 * grand master, the place in the running order — every time it changes and a few times a second. The Mac STANDING BY
 * makes itself the same: it loads the same piece, goes to the same cue as if it had gone at the same moment, and keeps
 * its track on the same second. Both work out the lights all the time; only the on-air Mac's bridge sends them.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { Radio, ShieldCheck, TriangleAlert } from 'lucide-react';
import { findTrack } from './acts';
import { useLumen, type Kinelight } from './context';
import type { Programmer } from './types';
import { player } from './player';
import { normaliseShow } from './store';
import { tracker } from './tracking';
import { Button } from './ui';
import { useCan } from './Locked';

export type PeerStatus = {
  enabled: boolean; role: 'main' | 'backup'; ip: string; autoStop: boolean; autoNode: boolean;
  onAir: boolean; since: number; reason: string; decided: boolean;
  other: { role: string; onAir: boolean; heard: boolean; agoMs: number; version?: string } | null;
  link: { heard: boolean; rttMs: number | null; clockMs: number }; offset: number;
  sameShow: boolean; sameVersion: boolean;
  nodes: { id: string; name: string; ip: string; here: boolean; ms: number | null; there: boolean | null }[];
  media: { want: number; have: number; failed: number };
  log: { at: number; text: string }[];
};
type Live = {
  at: number; song: number | null; cue: number | null; cueAt: number; pos: number;
  trackId: number | null; playing: boolean; time: number; blackout: boolean; gm: number;
  /** Group masters, the programmer (sent when it changes, while nothing is fading) and — once a second, while nothing is fading — the DMX being sent, to compare. */
  masters?: Record<number, number>; prog?: Programmer; frames?: Record<string, number[]>; fading?: boolean;
};

const store = { status: null as PeerStatus | null, live: null as Live | null, offset: 0, drift: null as number | null, match: null as { diff: number; of: number; at: number } | null, locked: true, subs: new Set<() => void>() };
const emit = () => store.subs.forEach((f) => f());
const subscribe = (f: () => void) => { store.subs.add(f); return () => { store.subs.delete(f); }; };
export const usePeerStatus = () => useSyncExternalStore(subscribe, () => store.status, () => null);
const usePeerDrift = () => useSyncExternalStore(subscribe, () => store.drift, () => null);
const usePeerMatch = () => useSyncExternalStore(subscribe, () => store.match, () => null);
const usePeerLocked = () => useSyncExternalStore(subscribe, () => store.locked, () => true);
/** This Mac is standing by and following the other one. */
export const peerFollowing = () => !!store.status?.enabled && store.status.decided && !store.status.onAir;

// Each change is asked for once, then given a moment to land (the app's state catches up a frame or two later) —
// so following never asks twice for the same thing and restarts a fade or a track.
const asked = new Map<string, number>();
const once = (key: string, ms: number) => { const now = Date.now(), last = asked.get(key) || 0; if (now - last < ms) return false; asked.set(key, now); if (asked.size > 200) asked.clear(); return true; };

/** Make this Mac the same as the on-air Mac. Safe to call again and again: it only changes what differs. */
function follow(L: Kinelight, s: Live, posWrongSince: { t: number }) {
  // "Now" on the other Mac's clock.
  const nowThere = Date.now() + store.offset;
  if (s.blackout !== L.blackout && once(`bo${s.blackout}`, 300)) L.setBlackout(s.blackout);
  if (Math.abs((L.show.grandMaster ?? 1) - s.gm) > 0.004 && once(`gm${s.gm}`, 300)) L.setShow((sh) => ({ ...sh, grandMaster: s.gm }));
  // Group masters.
  if (s.masters && L.show.groups.some((g) => s.masters![g.id] != null && Math.abs(g.master - s.masters![g.id]) > 0.004) && once('masters' + JSON.stringify(s.masters), 300)) L.setShow((sh) => ({ ...sh, groups: sh.groups.map((g) => (s.masters![g.id] != null ? { ...g, master: s.masters![g.id] } : g)) }));
  // What is being set by hand on the other Mac (only while nothing is fading on either).
  if (s.prog && !s.fading && !L.engine.fading && s.cue === L.cues.current) { const mine = JSON.stringify(L.prog.levels); const theirs = JSON.stringify(s.prog.levels); if (mine !== theirs && once('prog' + theirs.length + theirs.slice(0, 64), 250)) L.setProg(() => s.prog!); }
  // Is this Mac working out the same DMX? Counted channel by channel (more than two steps apart).
  if (s.frames && !s.fading && !L.engine.fading) {
    const mineF = L.engine.compute(); let diff = 0, of = 0;
    for (const [u, vals] of Object.entries(s.frames)) { const m = mineF.get(Number(u)); for (let i = 0; i < vals.length; i++) { of++; if (Math.abs((m?.[i] ?? 0) - vals[i]) > 2) diff++; } }
    store.match = { diff, of, at: Date.now() }; s.frames = undefined;
  }
  // The piece.
  if (s.song !== L.cues.song && once(`song${s.song}`, 300)) L.cues.setSong(s.song);
  if (s.trackId != null && player.track?.id !== s.trackId) {
    const t = findTrack(L.show, s.trackId);
    if (t && (t.audio || t.video) && once(`track${t.id}`, 1500)) void player.load(t, { dark: false });
  }
  // The cue: go to it as if it had gone when it did over there, so both are at the same point of the fade.
  if (s.cue != null && s.cue !== L.cues.current && L.cues.list.some((c) => c.id === s.cue) && once(`cue${s.cue}`, 400)) {
    L.cues.goTo(s.cue);
    L.engine.backdate(Math.max(0, Math.min(600000, nowThere - s.cueAt)));
  }
  // The running order: give this Mac's own follows a moment to get there by themselves first.
  if (s.pos !== L.steps.pos) {
    if (!posWrongSince.t) posWrongSince.t = Date.now();
    else if (Date.now() - posWrongSince.t > 400 && once(`pos${s.pos}`, 3000)) {
      posWrongSince.t = 0;
      const line = L.steps.lines[s.pos];
      if (line?.kind === 'step') L.steps.run(line.lx);
      else if (line?.kind === 'piece') L.steps.runPiece(line.track.id);
      else if (line?.kind === 'cue' && line.cue.id !== L.cues.current) { L.cues.goTo(line.cue.id); L.engine.backdate(Math.max(0, Math.min(600000, nowThere - s.cueAt))); }
    }
  } else posWrongSince.t = 0;
  // The track: same second.
  const m = player.media;
  if (!m || (s.trackId != null && player.track?.id !== s.trackId)) { store.drift = null; return; }
  const want = s.playing ? s.time + (nowThere - s.at) / 1000 : s.time;
  if (s.playing && !player.playing) { if (m.readyState >= 1) { m.currentTime = Math.max(0, want); void player.play().catch(() => {}); } }
  else if (!s.playing && player.playing) { player.pause(); if (Math.abs(m.currentTime - s.time) > 0.05) player.seek(s.time); }
  else if (!s.playing) { if (Math.abs(m.currentTime - s.time) > 0.05) player.seek(s.time); m.playbackRate = 1; store.drift = 0; }
  else {
    const d = m.currentTime - want;
    store.drift = Math.round(d * 1000);
    // Far out: jump. A little out: run a hair fast or slow until it's back. Otherwise leave it alone.
    if (Math.abs(d) > 0.25) player.seek(Math.max(0, want));
    else m.playbackRate = d > 0.012 ? 0.985 : d < -0.012 ? 1.015 : Math.abs(d) < 0.004 ? 1 : m.playbackRate;
  }
}

/** Keeps the two Macs together. Mounted once, in the app. */
export function usePeerLink(ref: React.MutableRefObject<Kinelight>, base: () => string) {
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('screen')) return;
    let es: EventSource | null = null, stop = false, retry = 0;
    let wasOnAir: boolean | null = null, lastCue: number | null = null, cueAt = 0, lastSent = '', lastSentAt = 0, lastProg = '', lastProgAt = 0, lastFramesAt = 0;
    const posWrong = { t: 0 };
    const applyShow = async () => {
      try {
        const r = await fetch(`${base()}/peer/show`); if (!r.ok) return;
        const show = normaliseShow(await r.json());
        ref.current.setShow(() => show);
        ref.current.notify('Show updated from the main Mac');
      } catch { /* next time */ }
    };
    const onStatus = (st: PeerStatus) => {
      store.status = st; store.offset = st.offset || 0; emit();
      const L = ref.current;
      if (st.enabled && st.decided) {
        // Took over: pyro goes safe (it must be armed again by hand, here), and camera tracking is off.
        if (wasOnAir === false && st.onAir) {
          if (L.sfx.armed) L.sfx.setArmed(false);
          try { if (tracker.running) tracker.stop(); } catch { /* not running */ }
          if (player.media) player.media.playbackRate = 1;
          L.notify(`THIS MAC IS NOW ON AIR — ${st.reason}. Pyro is safe; tracking is off.`);
        }
        if (wasOnAir === true && !st.onAir) L.notify(`Standing by — ${st.reason}`);
        wasOnAir = st.onAir;
      }
    };
    const open = () => {
      if (stop) return;
      es = new EventSource(`${base()}/peer/events`);
      es.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data) as { type: string; status?: PeerStatus; live?: Live; offset?: number };
          if (msg.status) onStatus(msg.status);
          if (msg.type === 'live' && msg.live) { store.live = msg.live; if (msg.offset != null) store.offset = msg.offset; if (peerFollowing()) follow(ref.current, msg.live, posWrong); }
          if (msg.type === 'show' && peerFollowing()) void applyShow();
        } catch { /* ignore */ }
      };
      es.onerror = () => { es?.close(); es = null; if (!stop) retry = window.setTimeout(open, 1500); };
    };
    open();
    // Status a few times a second (the link's health moves even when nothing else does), and the two jobs:
    // on air → say what this Mac is doing; standing by → keep matching it between messages.
    const tick = window.setInterval(async () => {
      const L = ref.current, st = store.status;
      if (!st?.enabled) return;
      if (st.onAir) {
        if (L.cues.current !== lastCue) { lastCue = L.cues.current; cueAt = Date.now(); }
        const live: Live = { at: Date.now(), song: L.cues.song, cue: L.cues.current, cueAt, pos: L.steps.pos, trackId: player.track?.id ?? null, playing: player.playing, time: player.time, blackout: L.blackout, gm: L.show.grandMaster ?? 1 };
        live.fading = L.engine.fading;
        live.masters = Object.fromEntries(L.show.groups.map((g) => [g.id, g.master]));
        const pj = JSON.stringify(L.prog.levels);
        const sendProg = !live.fading && (pj !== lastProg || Date.now() - lastProgAt > 2000);
        const key = JSON.stringify({ ...live, at: 0, time: live.playing ? 0 : live.time }) + (sendProg && pj !== lastProg ? pj.length : '');
        if (sendProg) { live.prog = L.prog; lastProg = pj; lastProgAt = Date.now(); }
        if (!live.fading && Date.now() - lastFramesAt > 1000) { lastFramesAt = Date.now(); live.frames = {}; L.engine.compute().forEach((v, u) => { live.frames![String(u)] = Array.from(v); }); }
        // Straight away when something changed; otherwise four times a second (the playhead).
        if (key !== lastSent || live.prog || live.frames || Date.now() - lastSentAt > 240) { lastSent = key; lastSentAt = Date.now(); fetch(`${base()}/peer/live`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(live) }).catch(() => {}); }
      } else if (st.decided && store.live && st.other?.heard) follow(L, store.live, posWrong);
    }, 40);
    // Standing by with the controls locked: keys do nothing here (they would only be put back to match the main).
    const keys = (e: KeyboardEvent) => { if (!peerFollowing() || !store.locked || e.metaKey || e.ctrlKey) return; e.stopImmediatePropagation(); e.preventDefault(); };
    window.addEventListener('keydown', keys, true);
    const poll = window.setInterval(() => { fetch(`${base()}/peer/status`).then((r) => (r.ok ? r.json() : null)).then((st) => { if (st) onStatus(st as PeerStatus); }).catch(() => {}); }, 500);
    return () => { stop = true; es?.close(); clearTimeout(retry); clearInterval(tick); clearInterval(poll); window.removeEventListener('keydown', keys, true); };
  }, [ref, base]);
}

const post = (base: string, path: string, body?: unknown): Promise<{ ok?: boolean; error?: string } | null> => fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json().catch(() => null) as Promise<{ ok?: boolean; error?: string } | null>).catch(() => null);

/** The bar across the top of the app whenever Main + Backup is on: who is on air. */
export function PeerBanner() {
  const L = useLumen(), st = usePeerStatus(), drift = usePeerDrift(), locked = usePeerLocked();
  if (!st?.enabled) return null;
  const took = st.onAir && /took over|stopped|lost|take over/i.test(st.reason) && st.role === 'backup';
  const alone = !st.other?.heard;
  const following = st.decided && !st.onAir;
  return (
    <>
      {following && locked && L.view !== 'monitor' && <div className="peer-lock" onClick={() => L.notify('Standing by: this Mac follows the other one, so its controls are locked. Unlock from the bar at the top.')} />}
      <div className={'peer-banner' + (st.onAir ? ' on' : ' by') + (took ? ' took' : '') + (alone ? ' alone' : '')}>
        <button className="peer-banner-main" onClick={() => L.go('monitor')} title="Main + Backup — open the Network page">
          <Radio size={13} />
          <b>{!st.decided ? 'STARTING…' : st.onAir ? (took ? 'ON AIR — TOOK OVER' : 'ON AIR') : 'STANDING BY'}</b>
          <span>{st.role === 'main' ? 'Main Mac' : 'Backup Mac'} · {!st.decided ? 'looking for the other Mac' : alone ? 'the other Mac is not answering' : st.onAir ? (st.sameShow ? 'the other Mac is following' : 'the other Mac is following · sending the show') : `following the ${st.other?.role === 'backup' ? 'backup' : 'main'} Mac${drift != null && player.playing ? ` · sound ${Math.abs(drift)} ms ${drift > 0 ? 'ahead' : 'behind'}` : ''}`}</span>
          {took && <i>{st.reason}</i>}
        </button>
        {following && <button className="peer-banner-btn" onClick={() => { store.locked = !locked; emit(); }} title={locked ? 'Let this Mac\'s controls be used (anything the main Mac also sets is put back to match it)' : 'Lock this Mac\'s controls again'}>{locked ? 'Unlock controls' : 'Lock controls'}</button>}
        {following && <button className="peer-banner-btn take" onClick={() => { if (window.confirm('Put THIS Mac on air now? The other Mac stands by.')) void post(L.bridgeBase(), '/peer/take'); }}>Take over</button>}
      </div>
    </>
  );
}

/** Network page: set up the pair, see the link and the nodes from both Macs, take over and hand over. */
export function PeerCard() {
  const L = useLumen(), st = usePeerStatus(), match = usePeerMatch(), auto = useCan('backup_auto');
  const base = L.bridgeBase();
  const save = (patch: Partial<Pick<PeerStatus, 'enabled' | 'role' | 'ip' | 'autoStop' | 'autoNode'>>) => void post(base, '/peer/settings', patch);
  if (!st) return <section className="panel nm-section peer-card"><div className="nm-head"><h2>Main + Backup</h2><span>Restart Kinelight once to switch this on (the bridge needs the new version).</span></div></section>;
  const heard = !!st.other?.heard;
  const myIps = (L.status?.interfaces || []).map((i) => `${i.address} (${i.name})`).join(' · ');
  return (
    <section className={'panel nm-section peer-card' + (st.enabled ? (st.onAir ? ' on' : ' by') : '')} id="nm-peer">
      <div className="nm-head"><h2>{st.enabled && st.onAir ? <Radio size={15} /> : <ShieldCheck size={15} />} Main + Backup</h2>
        <span>Two Macs run the same show. Only the one on air sends to the lights; the other follows it and takes over by itself.</span></div>
      <div className="peer-setup">
        <label className="check"><input type="checkbox" checked={st.enabled} onChange={(e) => save({ enabled: e.target.checked })} />Use a second Mac</label>
        <label>This Mac is<select value={st.role} onChange={(e) => save({ role: e.target.value as 'main' | 'backup' })}><option value="main">Main</option><option value="backup">Backup</option></select></label>
        <label>The other Mac&apos;s address<input defaultValue={st.ip} placeholder="2.0.0.11" onBlur={(e) => { if (e.target.value.trim() !== st.ip) save({ ip: e.target.value.trim() }); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></label>
        <span className="muted-note">This Mac: {myIps || 'no network'}</span>
      </div>
      {st.enabled && <>
        <div className="peer-state">
          <span className={'peer-pill ' + (st.onAir ? 'on' : 'by')}>{!st.decided ? 'Starting…' : st.onAir ? 'ON AIR' : 'STANDING BY'}</span>
          <span className="peer-why">{st.reason}</span>
          <span className="peer-btns">
            {!st.onAir && <Button variant="danger" onClick={() => { if (window.confirm('Put THIS Mac on air now? The other Mac stands by.')) void post(base, '/peer/take'); }}>Take over now</Button>}
            {st.onAir && <Button variant="outline" disabled={!heard} title={heard ? 'The other Mac goes on air; this one stands by' : 'The other Mac is not answering'} onClick={() => { if (window.confirm('Hand the show to the other Mac? This Mac stands by.')) void post(base, '/peer/hand').then((r) => { if (r?.error) L.notify(r.error); }); }}>Hand over to the other Mac</Button>}
            {st.onAir && <Button variant="ghost" disabled={!heard} onClick={() => void post(base, '/peer/send-show').then((r) => L.notify(r?.ok ? 'Show sent to the other Mac' : 'Couldn\'t send the show'))}>Send show now</Button>}
          </span>
        </div>
        <div className="peer-checks">
          <span className={heard ? 'ok' : 'bad'}><small>The other Mac</small><b>{heard ? `Answering · ${st.other?.role}${st.other?.onAir ? ' · on air' : ''}` : st.other ? `No answer for ${Math.round(st.other.agoMs / 100) / 10} s` : 'Not found yet'}</b></span>
          <span className={heard ? 'ok' : ''}><small>Link</small><b>{heard && st.link.rttMs != null ? `${st.link.rttMs} ms there and back` : '—'}</b></span>
          <span><small>Clocks</small><b>{heard ? `${Math.abs(st.link.clockMs) < 1000 ? `${st.link.clockMs} ms apart` : `${Math.round(st.link.clockMs / 100) / 10} s apart`} (allowed for)` : '—'}</b></span>
          <span className={st.sameShow ? 'ok' : heard ? 'warn' : ''}><small>Show</small><b>{!heard ? '—' : st.sameShow ? 'The same on both' : 'Different — sending'}</b></span>
          <span className={st.sameVersion ? 'ok' : 'bad'}><small>Kinelight version</small><b>{st.sameVersion ? 'The same' : `Different (${st.other?.version || '?'})`}</b></span>
          {!st.onAir && match && <span className={match.diff ? 'warn' : 'ok'}><small>Lights worked out here</small><b>{match.diff ? `${match.diff} of ${match.of} channels differ` : 'The same as on air'}</b></span>}
          {!st.onAir && st.media.want > 0 && <span className={st.media.failed ? 'bad' : st.media.have >= st.media.want ? 'ok' : 'warn'}><small>Media on this Mac</small><b>{st.media.have} of {st.media.want}{st.media.failed ? ` · ${st.media.failed} failed` : ''}</b></span>}
        </div>
        {st.nodes.length > 0 && <div className="nm-table peer-nodes">
          <div className="nm-row head"><span>Node</span><span>Address</span><span>This Mac</span><span>The other Mac</span></div>
          {st.nodes.map((n) => <div className="nm-row" key={n.id}><span>{n.name}</span><span className="mono">{n.ip}</span>
            <span className={n.here ? 'ok' : 'bad'}>{n.here ? `Answering${n.ms != null ? ` · ${n.ms} ms` : ''}` : 'No answer'}</span>
            <span className={n.there == null ? '' : n.there ? 'ok' : 'bad'}>{n.there == null ? '—' : n.there ? 'Answering' : 'No answer'}</span></div>)}
        </div>}
        {st.nodes.length === 0 && <p className="muted-note"><TriangleAlert size={12} /> No nodes with their own address (unicast) are set up, so there is nothing to ping. Broadcast nodes can&apos;t be checked one by one.</p>}
        <div className="peer-auto">
          <label className="check"><input type="checkbox" checked={st.autoStop} disabled={!auto} onChange={(e) => save({ autoStop: e.target.checked })} />Take over when the on-air Mac stops (about 0.4 s)</label>
          <label className="check"><input type="checkbox" checked={st.autoNode} disabled={!auto} onChange={(e) => save({ autoNode: e.target.checked })} />Take over when the on-air Mac can&apos;t reach a node this Mac can (about 2 s)</label>
          {!auto && <p className="muted-note">Taking over by itself is part of Kinelight Venue. On this plan you switch to the backup by hand.</p>}
        </div>
        {st.log.length > 0 && <ul className="peer-log">{st.log.map((l, i) => <li key={i}><time>{new Date(l.at).toLocaleTimeString()}</time>{l.text}</li>)}</ul>}
      </>}
    </section>
  );
}
