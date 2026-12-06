'use client';
/**
 * Disk: the show folder on this Mac, written through the Kinelight bridge (so it works in any browser and survives
 * reloads). Inside it:
 *   Shows/<date>/<name>.kinelight         — Save and Save as
 *   Autosaves/<name> <date time>.kinelight — the autosave (every 15 / 30 / 60 minutes)
 *   Media/<show>/<act>/<piece>/            — the piece's song (named after the song), "Video" (back wall) and
 *                                            "Rehearsal video" — copied in as they're added on Shows, or by Collate
 */
import { useEffect, useRef } from 'react';
import { showName } from './collate';
import { getMedia, localSize } from './media';
import type { Programmer, ShowState, Track } from './types';

const bridge = () => `http://${typeof window !== 'undefined' ? window.location.hostname || '127.0.0.1' : '127.0.0.1'}:8787`;
export type DiskFolder = { path: string | null; exists: boolean; name: string | null };
export type DiskFile = { rel: string; name: string; where: 'shows' | 'autosave'; savedAt: string; bytes: number };
/** Thrown when the bridge is older than the Disk tab (Kinelight needs a restart). */
export class OldBridge extends Error { constructor() { super('Restart Kinelight (double-click Start Kinelight) to use the show folder'); } }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try { r = await fetch(bridge() + path, init); } catch { throw new Error('The Kinelight bridge isn’t running — restart Kinelight'); }
  const j = await r.json().catch(() => ({})) as T & { error?: string };
  if (r.status === 404 && j.error === 'Not found') throw new OldBridge();
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

export const diskFolder = () => call<DiskFolder>('/disk/folder');
export const chooseShowFolder = () => call<{ path?: string; name?: string; cancelled?: boolean }>('/disk/choose', { method: 'POST' });
export const listShowFiles = () => call<{ files: DiskFile[] }>('/disk/list').then((r) => r.files);
export const readShowFile = (rel: string) => call<{ name: string; data: { show?: unknown; programmer?: Programmer } }>(`/disk/file?rel=${encodeURIComponent(rel)}`);
export type ManifestEntry = { rel: string; bytes: number; gone?: boolean };
/** Where each file is in the show folder (and its size), and how many files are in Deleted media. */
export const diskManifest = () => call<{ files: Record<string, ManifestEntry>; deleted: number }>('/disk/manifest');
/** Move one file out of Media into Deleted media. */
export const trashMedia = (id: string) => call(`/disk/trash?id=${encodeURIComponent(id)}`, { method: 'POST' });
export const revealInFinder = (rel?: string) => call('/disk/reveal' + (rel ? `?rel=${encodeURIComponent(rel)}` : ''), { method: 'POST' }).catch(() => {});

const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
const two = (n: number) => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}`; };

/* ---------- what a save holds besides the show: the venue and the app's settings ---------- */
/** Browser-kept data that belongs to the show itself, not to the app's settings. */
const notSettings = new Set(['lumen-show-v2', 'lumen-state', 'lumen-programmer-v2', 'lumen-custom-fixtures']);
/** This Mac's app settings: look, busk, tracking, MIDI, presets, saved venues… (everything Kinelight keeps in the browser). */
export function appSettings(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if ((k.startsWith('kinelight-') || k.startsWith('lumen-')) && !notSettings.has(k)) out[k] = localStorage.getItem(k) || '';
    }
  } catch { /* private window */ }
  return out;
}
export function applyAppSettings(settings: Record<string, string>) {
  try { for (const [k, v] of Object.entries(settings)) if ((k.startsWith('kinelight-') || k.startsWith('lumen-')) && !notSettings.has(k)) localStorage.setItem(k, v); } catch { /* ignore */ }
}
/** The venue: the stage, bars, curtains and video wall in the show, and the output set-up (nodes, universes, protocol). */
export type SaveExtras = { network?: unknown };
export type SavedFile = { kinelight: 2; savedAt: string; show: unknown; programmer?: Programmer; venue?: { stage: unknown; trusses: unknown; curtains: unknown; videoWall: unknown; universes: unknown; network?: unknown }; settings?: Record<string, string> };
export function saveBody(show: ShowState, prog: Programmer, extras: SaveExtras = {}): string {
  const file: SavedFile = {
    kinelight: 2, savedAt: new Date().toISOString(), show, programmer: prog,
    venue: { stage: show.stage, trusses: show.trusses, curtains: show.curtains, videoWall: show.videoWall, universes: show.universes, network: extras.network },
    settings: appSettings(),
  };
  return JSON.stringify(file, null, 2);
}

/** Save the show (with the venue and the app's settings) into the show folder: Shows/<today>/<name>.kinelight, or Autosaves/. */
export async function saveToFolder(show: ShowState, prog: Programmer, opts: { name?: string; autosave?: boolean; network?: unknown } = {}) {
  const name = opts.autosave ? `${clean(showName(show))} ${stamp()}` : clean(opts.name || `${showName(show)} ${stamp().slice(11)}`);
  const body = saveBody(show, prog, { network: opts.network });
  return call<{ ok: boolean; path: string; rel: string }>(`/disk/save?kind=${opts.autosave ? 'autosave' : 'save'}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
}

/** Where a piece's media goes: Media/<show>/<act>/<piece>, numbered in running order. Null if the piece isn't in a show. */
export function pieceFolder(show: ShowState, trackId: number): string | null {
  for (const p of show.productions || []) {
    for (let ai = 0; ai < p.acts.length; ai++) {
      const a = p.acts[ai], ti = a.tracks.findIndex((t) => t.id === trackId);
      if (ti < 0) continue;
      const act = /^act\s*\d+$/i.test(a.name.trim()) ? clean(a.name) : `Act ${ai + 1} - ${clean(a.name)}`;
      return ['Media', clean(p.name), act, `${two(ti + 1)} - ${clean(a.tracks[ti].name)}`].join('/');
    }
  }
  return null;
}
export type MediaSlotKind = 'audio' | 'video' | 'rehearsal';
const extOf = (name: string) => name.match(/\.[a-z0-9]{2,5}$/i)?.[0] || '';
/** The file's name in the piece's folder: the song is named after the song; videos are "Video" and "Rehearsal video". */
export function mediaFileName(track: Pick<Track, 'name'>, slot: MediaSlotKind, original: string) {
  const ext = extOf(original);
  return slot === 'audio' ? `${clean(track.name)}${ext}` : slot === 'video' ? `Video${ext}` : `Rehearsal video${ext}`;
}

/** Copy one file into the show folder (skipped if the same file is already there). */
export async function copyToFolder(dir: string, name: string, blob: Blob) {
  return call<{ ok: boolean; skipped?: boolean; path: string }>(`/disk/media?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
}

/** Where every piece's song and videos should be in the show folder right now (media id → path). */
export function mediaLayout(show: ShowState): { id: string; rel: string; label: string; show: number }[] {
  const out: { id: string; rel: string; label: string; show: number }[] = [];
  for (const p of show.productions || []) for (const a of p.acts) for (const t of a.tracks) {
    const dir = pieceFolder(show, t.id); if (!dir) continue;
    for (const slot of ['audio', 'video', 'rehearsal'] as MediaSlotKind[]) {
      const ref = t[slot]; if (!ref || out.some((o) => o.id === ref.mediaId)) continue;
      out.push({ id: ref.mediaId, show: p.id, rel: `${dir}/${mediaFileName(t, slot, ref.name)}`, label: `${t.name} — ${slot === 'audio' ? 'song' : slot === 'video' ? 'video' : 'rehearsal video'}` });
    }
  }
  // Deleted pieces keep their files in Media / <show> / Deleted pieces / <piece> until they're deleted for good.
  for (const p of show.productions || []) for (const d of p.deletedPieces || []) {
    for (const slot of ['audio', 'video', 'rehearsal'] as MediaSlotKind[]) {
      const ref = d.track[slot]; if (!ref || out.some((o) => o.id === ref.mediaId)) continue;
      out.push({ id: ref.mediaId, show: p.id, rel: `Media/${clean(p.name)}/Deleted pieces/${clean(d.track.name)}/${mediaFileName(d.track, slot, ref.name)}`, label: `${d.track.name} (deleted)` });
    }
  }
  // Audio playback and video steps in the running order: in their act's folder, as "Between - <name>".
  for (const p of show.productions || []) for (const x of p.lx || []) {
    if (!x.media || out.some((o) => o.id === x.media!.mediaId)) continue;
    const ai = p.acts.findIndex((a) => a.id === x.actId);
    const file = `${clean(x.note || x.media.name.replace(/\.[^.]+$/, ''))}${extOf(x.media.name)}`;
    const label = `${x.kind === 'audio' ? 'Audio' : 'Video'} — ${x.media.name}`;
    // Pre-show, interval and post-show steps get folders of their own; steps after a piece go in its act's folder.
    if (x.actId === -1) { out.push({ id: x.media.mediaId, show: p.id, rel: `Media/${clean(p.name)}/Post-show/${file}`, label }); continue; }
    if (ai < 0) continue;
    if (x.after == null) {
      const gap = ai === 0 ? 'Pre-show' : p.acts.length > 2 ? `Interval ${ai}` : 'Interval';
      out.push({ id: x.media.mediaId, show: p.id, rel: `Media/${clean(p.name)}/${gap}/${file}`, label }); continue;
    }
    const a = p.acts[ai], act = /^act\s*\d+$/i.test(a.name.trim()) ? clean(a.name) : `Act ${ai + 1} - ${clean(a.name)}`;
    out.push({ id: x.media.mediaId, show: p.id, rel: `Media/${clean(p.name)}/${act}/Between - ${file}`, label });
  }
  // The soundboard's calls: Media / <show> / Calls, under each call's name.
  for (const p of show.productions || []) for (const c of p.calls || []) {
    if (!c.media || out.some((o) => o.id === c.media.mediaId)) continue;
    out.push({ id: c.media.mediaId, show: p.id, rel: `Media/${clean(p.name)}/Calls/${clean(c.name || c.media.name.replace(/\.[^.]+$/, ''))}${extOf(c.media.name)}`, label: `Call — ${c.name || c.media.name}` });
  }
  // Media added on the Media tab and not given to a piece yet: Media/New, under its own name.
  const names = new Map<string, number>();
  for (const m of show.mediaLibrary || []) {
    if (out.some((o) => o.id === m.mediaId)) continue;
    const base = clean(m.name), n = (names.get(base.toLowerCase()) || 0) + 1; names.set(base.toLowerCase(), n);
    const name = n > 1 ? base.replace(/(\.[a-z0-9]{2,5})?$/i, (e) => ` (${n})${e}`) : base;
    out.push({ id: m.mediaId, show: -1, rel: `Media/New/${name}`, label: m.name });
  }
  return out;
}

export type SyncResult = { moved: number; copied: number; deleted: number; missing: string[]; total: number };
let running: Promise<SyncResult> | null = null;
/**
 * Keep Media/ in step with the show: files already in the folder are moved to where they belong now (a show, act or
 * piece renamed, pieces reordered, a song moved to another piece) — never copied twice; files not there yet are copied
 * in from this browser. Runs one at a time.
 */
export function syncMedia(show: ShowState, onProgress?: (done: number, total: number, what: string) => void): Promise<SyncResult> {
  const job = async (): Promise<SyncResult> => {
    const layout = mediaLayout(show);
    // Each file's size, so the show folder can recognise a copy that's already there (and move it, not copy again).
    const sizes = await Promise.all(layout.map((l) => localSize(l.id).catch(() => 0)));
    const r = await call<{ moved: number; deleted?: number; missing: string[] }>('/disk/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: layout.map(({ id, rel, show: sh }, i) => ({ id, rel, show: sh, bytes: sizes[i] })), shows: (show.productions || []).map((p) => p.id) }) });
    const need = layout.filter((l) => r.missing.includes(l.id));
    let copied = 0; const missing: string[] = [];
    for (let i = 0; i < need.length; i++) {
      const l = need[i]; onProgress?.(i, need.length, l.label);
      const blob = await getMedia(l.id).catch(() => null);
      if (!blob) { missing.push(l.label); continue; }
      const cut = l.rel.lastIndexOf('/');
      await call(`/disk/media?dir=${encodeURIComponent(l.rel.slice(0, cut))}&name=${encodeURIComponent(l.rel.slice(cut + 1))}&id=${encodeURIComponent(l.id)}&show=${l.show}`, { method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
      copied++;
    }
    onProgress?.(need.length, need.length, 'Done');
    return { moved: r.moved, copied, deleted: r.deleted || 0, missing, total: layout.length };
  };
  const next = (running || Promise.resolve(null as unknown as SyncResult)).catch(() => null).then(job);
  running = next.finally(() => { if (running === next) running = null; }) as Promise<SyncResult>;
  return next;
}

/**
 * In the background: whenever a show, act or piece is renamed or moved, or a song or video is added, the show folder's
 * Media follows a moment later. Quiet when no show folder is chosen.
 */
export function useMediaSync(show: ShowState, notify: (m: string) => void, on = true) {
  const key = JSON.stringify(mediaLayout(show));
  const last = useRef('');
  useEffect(() => {
    if (!on || key === last.current) return;
    const t = window.setTimeout(async () => {
      try {
        const f = await diskFolder(); if (!f.path || !f.exists) return;
        const r = await syncMedia(show);
        last.current = key;
        if (r.moved || r.copied || r.deleted) notify(`Show folder updated — ${[r.moved ? `${r.moved} moved` : '', r.copied ? `${r.copied} copied in` : '', r.deleted ? `${r.deleted} to Deleted media` : ''].filter(Boolean).join(', ')}`);
      } catch { /* bridge not running or older: Collate catches up later */ }
    }, 1500);
    return () => window.clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/* ---------- venues: Venues/<name>/<name>.kinelight-venue ---------- */
/** What a venue holds: the stage, bars, curtains, video wall, the lights and their patch, groups, universes, house lights and camera tracking set-up. */
export const venueKeys = ['stage', 'trusses', 'curtains', 'videoWall', 'fixtures', 'groups', 'universes', 'customProfiles', 'house', 'tracking'] as const;
export type VenueData = Partial<Pick<ShowState, (typeof venueKeys)[number]>>;
export type VenueFile = { kinelightVenue: 1; name: string; savedAt: string; data: VenueData; network?: unknown };
export type VenueInfo = { name: string; folder: string; savedAt: string; fixtures: number; universes: number; trusses: number; stage: { width: number; depth: number } | null };
export function venueData(show: ShowState): VenueData {
  const d: Record<string, unknown> = {};
  for (const k of venueKeys) if (show[k] !== undefined) d[k] = show[k];
  return d as VenueData;
}
export async function saveVenue(show: ShowState, name: string, network?: unknown) {
  const file: VenueFile = { kinelightVenue: 1, name, savedAt: new Date().toISOString(), data: venueData(show), network };
  return call<{ ok: boolean; rel: string }>(`/disk/venue?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(file, null, 2) });
}
export const listVenues = () => call<{ venues: VenueInfo[] }>('/disk/venues').then((r) => r.venues);
export const readVenue = (name: string) => call<VenueFile>(`/disk/venue?name=${encodeURIComponent(name)}`);

/* ---------- autosave ---------- */
const AUTO_KEY = 'kinelight-autosave-min';
export function autosaveMinutes(): number { try { const n = Number(localStorage.getItem(AUTO_KEY)); return [15, 30, 60].includes(n) ? n : 0; } catch { return 0; } }
export function setAutosaveMinutes(n: number) { try { localStorage.setItem(AUTO_KEY, String(n)); } catch { /* ignore */ } window.dispatchEvent(new Event('kinelight-autosave')); }
export const autosaveState = { lastAt: 0, lastPath: '', error: '' };

/** Runs the autosave for the whole app: every N minutes, if the show changed since the last one. */
export function useAutosave(get: () => { show: ShowState; prog: Programmer; network?: unknown } | null, notify: (m: string) => void) {
  const last = useRef<ShowState | null>(null);
  useEffect(() => {
    let timer = 0;
    const arm = () => {
      window.clearInterval(timer);
      const min = autosaveMinutes(); if (!min) return;
      timer = window.setInterval(async () => {
        const c = get(); if (!c || c.show === last.current) return;
        try { const r = await saveToFolder(c.show, c.prog, { autosave: true, network: c.network }); last.current = c.show; autosaveState.lastAt = Date.now(); autosaveState.lastPath = r.rel; autosaveState.error = ''; }
        catch (e) { autosaveState.error = e instanceof Error ? e.message : 'Autosave failed'; notify(`Autosave didn’t save: ${autosaveState.error}`); }
      }, min * 60 * 1000);
    };
    arm();
    window.addEventListener('kinelight-autosave', arm);
    return () => { window.clearInterval(timer); window.removeEventListener('kinelight-autosave', arm); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
