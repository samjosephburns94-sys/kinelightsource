'use client';
/**
 * Bottle shows: the bookings (kept by the bridge, made on the bottle girls' phones at /bottle or on the Bottle shows
 * page), and the runner that does the lighting side when one is on:
 *
 *   Standby  → the busking operator gets a warning here and the club (grand master) fades down.
 *   GO       → the lights fade to off; then the bottle show starts (its piece from Shows, or the client's Spotify song
 *              with a look) and the graphics play on the bottle screen.
 *   The end  → the lights fade to black; within half a minute (or on Complete) everything goes back to the operator,
 *              as it was before Standby.
 *
 * Only the Kinelight window that drives the lights runs it (never a second screen).
 */
import { useEffect, useRef, useState } from 'react';
import type { Kinelight } from './context';
import type { Effect, Programmer } from './types';

export type BottleTrack = { uri: string; url: string; name: string; artist: string; image: string; durationMs: number };
export type BottleStatus = 'scheduled' | 'standby' | 'go' | 'running' | 'ended' | 'complete' | 'cancelled';
export type Booking = {
  id: number; kind: 'base' | 'custom'; baseId: number | null; title: string; client: string; celebrating: string; celebratingOther: string;
  interests: string[]; color: string; track: BottleTrack | null; message: string; lookId: number | null; where: string; at: string; by: string;
  status: BottleStatus; made: string; times: Partial<Record<BottleStatus | 'aborted', string>>;
};
/** A bottle show you can pick: a piece on the Shows page (its song, video, timeline and cues). */
export type BottleBase = { id: number; name: string; duration: number; occasion: string; lookId: number | null };
export type BottleRun = { bookingId: number | null; phase: string; at: number; endsAt: number | null; error?: string };
export type BottleSettings = { standbyLevel: number; standbyFade: number; goFade: number; endFade: number; handBack: number; handBackFade: number; dueWarn: number; customLookId: number | null; spotifySearch: boolean; spotifyClientId?: string; spotifySecretSet?: boolean };
export type BottleState = { now: number; passwordSet: boolean; settings: BottleSettings; bookings: Booking[]; bases: BottleBase[]; run: BottleRun | null };

export const CELEBRATE = ['Birthday', 'Hen', 'Stag', 'Engagement', 'Anniversary', 'Graduation', 'Other'];
/** Each one changes the graphics (see BottleScreen). */
export const INTERESTS = ['Dancing', 'Pop', 'R&B', 'House music', 'Football', 'Cocktails', 'Champagne', 'Films', 'Travel', 'Gaming', 'Fashion', 'Cars'];
export const COLOURS = ['#b8f23a', '#ff5da2', '#8fd3ff', '#ffb547', '#ff3b3b', '#a78bfa', '#2dd4bf', '#ffffff', '#ffd700'];
export const LIVE: BottleStatus[] = ['standby', 'go', 'running', 'ended'];

export const celebrating = (b: Booking) => (b.celebrating === 'Other' ? b.celebratingOther || 'Other' : b.celebrating);
export const lengthOf = (b: Booking, st: BottleState | null) => (b.kind === 'base' ? st?.bases.find((x) => x.id === b.baseId)?.duration || 0 : (b.track?.durationMs || 0) / 1000);
export const isDue = (b: Booking, st: BottleState | null, now = Date.now()) => { const d = Date.parse(b.at) - now; return b.status === 'scheduled' && d <= (st?.settings.dueWarn || 10) * 60000 && d > -30 * 60000; };
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;

const bridge = () => `http://${typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1'}:8787`;
export async function bottleApi<T = unknown>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${bridge()}${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(j.error || 'The Kinelight bridge didn’t answer');
  return j;
}

/** The schedule, fresh every second (null until the bridge answers). */
export function useBottleState(every = 1000) {
  const [st, setSt] = useState<BottleState | null>(null);
  const [offline, setOffline] = useState(false);
  const tick = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    let live = true;
    tick.current = async () => { try { const j = await bottleApi<BottleState>('/bottle/state'); if (live) { setSt(j); setOffline(false); } } catch { if (live) setOffline(true); } };
    void tick.current();
    const t = setInterval(() => void tick.current(), every);
    return () => { live = false; clearInterval(t); };
  }, [every]);
  return { st, offline, refresh: () => tick.current() };
}

/** What the operator sees while a bottle show is on (the banner across the top of Kinelight). */
export type BottleAlert = { phase: 'standby' | 'go' | 'playing' | 'ended'; title: string; where: string; client: string; endsAt: number | null } | null;
let alertNow: BottleAlert = null;
const alertSubs = new Set<(a: BottleAlert) => void>();
const setAlert = (a: BottleAlert) => { alertNow = a; alertSubs.forEach((f) => f(a)); };
export function useBottleAlert() {
  const [a, setA] = useState<BottleAlert>(alertNow);
  useEffect(() => { alertSubs.add(setA); return () => { alertSubs.delete(setA); }; }, []);
  return a;
}

/** How the operator had things before Standby: put back when the bottle show hands back. */
type Snap = { grandMaster: number; blackout: boolean; prog: Programmer; effects: Effect[]; buskOn: boolean };
const SNAP_KEY = 'kinelight-bottle-snapshot';

/**
 * The runner. Watches the bookings; acts once on each change of the show that's on. Everything it does to the lights
 * goes through the same calls the operator's own buttons use.
 */
export function useBottleRunner(ref: React.MutableRefObject<Kinelight>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    const done = new Set<string>(); // `${id}:${status}` already acted on
    let snap: Snap | null = null;
    try { snap = JSON.parse(sessionStorage.getItem(SNAP_KEY) || 'null'); } catch { snap = null; }
    let mine: number | null = null; // the booking this window is running
    let gmAnim = 0, endTimer = 0, handTimer = 0, phaseTimer = 0;
    let endsAt: number | null = null;
    const L = () => ref.current;
    const post = (run: BottleRun | null, id?: number, status?: BottleStatus) => bottleApi('/bottle/run', { run, id, status }).catch(() => {});
    const spotify = (body: Record<string, unknown>) => fetch(`${L().bridgeBase()}/spotify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app: L().show.spotifyApp || 'Spotify', ...body }) }).then((r) => r.json() as Promise<{ ok?: boolean; error?: string }>).catch(() => ({ ok: false, error: 'Spotify needs the Kinelight bridge' }));
    /** Grand master from where it is to `to` over `secs` (straight there with 0). */
    const fadeMaster = (to: number, secs: number) => {
      window.clearInterval(gmAnim);
      const from = L().show.grandMaster, t0 = performance.now();
      if (secs <= 0) { L().setShow((s) => ({ ...s, grandMaster: to })); return; }
      gmAnim = window.setInterval(() => {
        const k = Math.min(1, (performance.now() - t0) / (secs * 1000)), v = from + (to - from) * (k * k * (3 - 2 * k));
        L().setShow((s) => ({ ...s, grandMaster: Math.round(v * 1000) / 1000 }));
        if (k >= 1) window.clearInterval(gmAnim);
      }, 50);
    };
    const blackout = (on: boolean, secs: number) => { L().engine.setBlackoutFade(secs); L().setBlackout(on); };
    const takeSnap = () => {
      if (snap) return;
      const k = L();
      snap = { grandMaster: k.show.grandMaster, blackout: k.blackout, prog: JSON.parse(JSON.stringify(k.prog)) as Programmer, effects: JSON.parse(JSON.stringify(k.effects)) as Effect[], buskOn: k.busk.on };
      try { sessionStorage.setItem(SNAP_KEY, JSON.stringify(snap)); } catch { /* ignore */ }
    };
    const clearTimers = () => { window.clearTimeout(endTimer); window.clearTimeout(handTimer); window.clearTimeout(phaseTimer); };

    /** Back to the operator: everything as it was before Standby, faded in. */
    const handBack = (secs: number, say = 'Bottle show over — back to you') => {
      clearTimers(); window.clearInterval(gmAnim);
      const s = snap; snap = null; mine = null; endsAt = null; done.clear();
      try { sessionStorage.removeItem(SNAP_KEY); } catch { /* ignore */ }
      setAlert(null);
      if (!s) { post(null); return; }
      const k = L();
      k.steps.stop(); k.cues.stop();
      // Under the blackout: the operator's lights, effects and busk back as they were; then the blackout lifts.
      k.setProg(() => s.prog); k.setEffects(() => s.effects);
      if (k.busk.on !== s.buskOn) k.busk.setOn(s.buskOn);
      k.setShow((x) => ({ ...x, grandMaster: s.grandMaster }));
      if (!s.blackout) blackout(false, secs);
      k.notify(say);
      post(null);
    };

    /** The end of the show: lights to black, music out, picture off; hand back after `handBack` seconds. */
    const endShow = (b: Booking, st: BottleState) => {
      if (mine !== b.id) return;
      clearTimers();
      const k = L(), set = st.settings;
      blackout(true, set.endFade);
      if (b.kind === 'custom' && b.track) void spotify({ action: 'fadeStop', seconds: Math.max(1, set.endFade) });
      window.setTimeout(() => { if (mine === b.id) { k.steps.stop(); k.cues.stop(); } }, set.endFade * 1000 + 100);
      setAlert({ phase: 'ended', title: b.title, where: b.where, client: b.client, endsAt: null });
      post({ bookingId: b.id, phase: 'ended', at: Date.now(), endsAt: null }, b.id, 'ended');
      handTimer = window.setTimeout(() => handBack(set.handBackFade), Math.min(30, set.handBack) * 1000);
    };

    const onStandby = (b: Booking, st: BottleState) => {
      takeSnap(); mine = b.id;
      const set = st.settings;
      fadeMaster((snap?.grandMaster ?? L().show.grandMaster) * set.standbyLevel, set.standbyFade);
      setAlert({ phase: 'standby', title: b.title, where: b.where, client: b.client, endsAt: null });
      L().notify(`Bottle show standby: ${b.title}${b.where ? ` at ${b.where}` : ''} — the club is fading down`);
      post({ bookingId: b.id, phase: 'standby', at: Date.now(), endsAt: null });
    };

    const onGo = (b: Booking, st: BottleState) => {
      takeSnap(); mine = b.id; clearTimers();
      const set = st.settings, k = L();
      window.clearInterval(gmAnim);
      blackout(true, set.goFade);
      setAlert({ phase: 'go', title: b.title, where: b.where, client: b.client, endsAt: null });
      post({ bookingId: b.id, phase: 'fadeout', at: Date.now(), endsAt: null });
      phaseTimer = window.setTimeout(async () => {
        if (mine !== b.id) return;
        const base = b.kind === 'base' ? st.bases.find((x) => x.id === b.baseId) : null;
        let len = b.kind === 'base' ? base?.duration || 0 : (b.track?.durationMs || 0) / 1000, error = '';
        // In the dark: the busk off, the operator's lights and effects cleared, the master back up.
        if (k.busk.on) k.busk.setOn(false);
        k.setEffects(() => []); k.setProg(() => ({ levels: {}, vdim: {} }));
        k.setShow((x) => ({ ...x, grandMaster: snap?.grandMaster || 1 }));
        if (b.kind === 'base') {
          if (!base) error = 'That bottle show isn’t on the Mac any more';
          else { if (base.lookId) k.fireLook(base.lookId); k.steps.runPiece(base.id); }
        } else {
          const lookId = b.lookId ?? st.settings.customLookId ?? null;
          if (lookId) k.fireLook(lookId);
          if (b.track) { const r = await spotify({ action: 'playUri', uri: b.track.uri }); if (!r.ok) error = r.error || 'Spotify didn’t start'; }
        }
        if (!len) len = 180;
        blackout(false, 0.6);
        endsAt = Date.now() + len * 1000;
        setAlert({ phase: 'playing', title: b.title, where: b.where, client: b.client, endsAt });
        post({ bookingId: b.id, phase: 'playing', at: Date.now(), endsAt, error }, b.id, 'running');
        if (error) k.notify(`Bottle show: ${error}`);
        endTimer = window.setTimeout(async () => { try { const now = await bottleApi<BottleState>('/bottle/state'); const x = now.bookings.find((y) => y.id === b.id); if (x && (x.status === 'running' || x.status === 'go')) endShow(x, now); } catch { handBack(st.settings.handBackFade); } }, len * 1000);
      }, set.goFade * 1000 + 150);
    };

    const tick = async () => {
      if (stop) return;
      let st: BottleState;
      try { st = await bottleApi<BottleState>('/bottle/state'); } catch { return; }
      const on = st.bookings.find((b) => LIVE.includes(b.status));
      // Stood down / stopped from a phone (or the booking went): hand straight back.
      if (mine != null && (!on || on.id !== mine)) {
        const was = st.bookings.find((b) => b.id === mine);
        if (was?.status === 'complete') { if (endsAt && Date.now() < endsAt) { blackout(true, st.settings.endFade); if (was.kind === 'custom' && was.track) void spotify({ action: 'fadeStop', seconds: Math.max(1, st.settings.endFade) }); window.setTimeout(() => handBack(st.settings.handBackFade, 'Bottle show completed — back to you'), st.settings.endFade * 1000 + 300); mine = -1; } else handBack(st.settings.handBackFade, 'Bottle show completed — back to you'); }
        else if (mine !== -1) { if (was?.kind === 'custom' && was.track) void spotify({ action: 'fadeStop', seconds: 2 }); handBack(2, 'Bottle show stopped — back to you'); }
        return;
      }
      if (!on) { if (snap && mine == null) handBack(2, 'Back to you'); return; }
      const key = `${on.id}:${on.status}`;
      if (done.has(key)) return;
      done.add(key);
      if (on.status === 'standby') onStandby(on, st);
      else if (on.status === 'go') onGo(on, st);
      else if ((on.status === 'running') && mine !== on.id) { mine = on.id; takeSnap(); endShow(on, st); } // restarted mid-show: end it cleanly
      else if (on.status === 'ended' && mine !== on.id && snap) { mine = on.id; handTimer = window.setTimeout(() => handBack(st.settings.handBackFade), 3000); }
    };
    const t = window.setInterval(() => void tick(), 1000);
    void tick();
    return () => { stop = true; window.clearInterval(t); window.clearInterval(gmAnim); clearTimers(); };
  }, [ref, enabled]);
}

/** The page and the menu bar ask the Bottle shows page for a tab this way. */
export const BOTTLE_EVENT = 'kinelight-bottle';
export function askBottlePage(what: 'schedule' | 'create' | 'settings' | 'lock') { window.dispatchEvent(new CustomEvent(BOTTLE_EVENT, { detail: what })); }

/**
 * Standby / GO / Complete from the Mac's menu bar: on the show that's on, else the next one due (the soonest today).
 * Says what it did (or why it couldn't).
 */
export async function bottleMenuAction(action: 'standby' | 'go' | 'complete', notify: (m: string) => void) {
  let st: BottleState;
  try { st = await bottleApi<BottleState>('/bottle/state'); } catch { notify('Bottle shows: the bridge isn’t answering'); return; }
  const on = st.bookings.find((b) => LIVE.includes(b.status));
  const now = Date.now();
  const next = st.bookings.filter((b) => b.status === 'scheduled' && Date.parse(b.at) > now - 30 * 60000 && new Date(b.at).toDateString() === new Date().toDateString()).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  const target = action === 'standby' ? (on ? null : next) : action === 'go' ? (on?.status === 'standby' ? on : null) : on;
  if (!target) { notify(action === 'standby' ? (on ? `${on.title} is already on` : 'No bottle show left today') : action === 'go' ? 'Stand a bottle show by first' : 'No bottle show is on'); return; }
  try { await bottleApi('/bottle/action', { id: target.id, action }); notify(`${target.title}: ${action === 'standby' ? 'standing by' : action === 'go' ? 'GO' : 'completed'}`); }
  catch (e) { notify((e as Error).message); }
}
