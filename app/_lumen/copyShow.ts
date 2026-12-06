/**
 * Copy, paste and duplicate shows, acts, pieces and cues. Every copy gets new ids (so it's independent of the
 * original) and the links inside it — cue marks on a piece's timeline, running-order steps that point at a piece or
 * an act — are pointed at the copies.
 */
import { insertNumbers, withNumbers } from './cueNumbers';
import type { Act, Cue, LxChange, Production, ShowState, Track } from './types';

/** New ids far above the time-based ids used elsewhere, so a copy can never clash with something made later. */
let counter = 0;
const newId = () => Date.now() * 1000 + (counter = (counter + 1) % 1000);

export type Clip =
  | { kind: 'show'; name: string; prod: Production; cues: Cue[] }
  | { kind: 'act'; name: string; act: Act; lx: LxChange[]; cues: Cue[] }
  | { kind: 'piece'; name: string; track: Track; cues: Cue[] }
  | { kind: 'cues'; name: string; cues: Cue[] };

const KEY = 'kinelight-clipboard';
let clip: Clip | null = null;
/** What's on the Kinelight clipboard (kept between reloads, in this browser). */
export function getClip(): Clip | null {
  if (clip) return clip;
  try { const raw = localStorage.getItem(KEY); clip = raw ? (JSON.parse(raw) as Clip) : null; } catch { clip = null; }
  return clip;
}
export function setClip(c: Clip) { clip = c; try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* too big or blocked: kept for this session */ } }

const cuesOfTracks = (show: ShowState, ids: Set<number>) => (show.cues || []).filter((c) => c.trackId != null && ids.has(c.trackId));
const deep = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// ---- copy ----
export function copyShow(show: ShowState, prodId: number): Clip | null {
  const p = (show.productions || []).find((x) => x.id === prodId); if (!p) return null;
  return { kind: 'show', name: p.name, prod: deep({ ...p, deletedPieces: undefined }), cues: deep(cuesOfTracks(show, new Set(p.acts.flatMap((a) => a.tracks.map((t) => t.id))))) };
}
export function copyAct(show: ShowState, prodId: number, actId: number): Clip | null {
  const p = (show.productions || []).find((x) => x.id === prodId), a = p?.acts.find((x) => x.id === actId); if (!p || !a) return null;
  return { kind: 'act', name: a.name, act: deep(a), lx: deep((p.lx || []).filter((l) => l.actId === actId)), cues: deep(cuesOfTracks(show, new Set(a.tracks.map((t) => t.id)))) };
}
export function copyPiece(show: ShowState, track: Track): Clip {
  return { kind: 'piece', name: track.name, track: deep(track), cues: deep(cuesOfTracks(show, new Set([track.id]))) };
}
export function copyCues(cues: Cue[]): Clip {
  return { kind: 'cues', name: cues.length === 1 ? `Q${cues[0].number}` : `${cues.length} cues`, cues: deep(cues) };
}

// ---- making fresh copies ----
/** Copies of pieces with their cues: new ids throughout, and each timeline's cue marks pointing at the new cues. */
function freshPieces(tracks: Track[], cues: Cue[], showId?: number) {
  const trackMap = new Map<number, number>(), cueMap = new Map<number, number>();
  for (const t of tracks) trackMap.set(t.id, newId());
  const newCues: Cue[] = cues.filter((c) => c.trackId != null && trackMap.has(c.trackId)).map((c) => {
    const id = newId(); cueMap.set(c.id, id);
    // A copy has its own life: no link to the original's look, and no history of the original's edits.
    return { ...deep(c), id, showId: showId ?? c.showId, trackId: trackMap.get(c.trackId!)!, lookId: undefined, history: undefined };
  });
  const newTracks: Track[] = tracks.map((t) => ({
    ...deep(t), id: trackMap.get(t.id)!,
    events: t.events.map((e) => ({ ...e, id: newId(), ...(e.kind === 'cue' && e.ref != null && cueMap.has(e.ref) ? { ref: cueMap.get(e.ref)! } : {}) })),
  }));
  return { tracks: newTracks, cues: newCues, trackMap };
}
/** Running-order steps pointed at the copied acts and pieces. */
function freshSteps(lx: LxChange[], actMap: Map<number, number>, trackMap: Map<number, number>): LxChange[] {
  const stepMap = new Map<number, number>(lx.map((l) => [l.id, newId()]));
  return lx.map((l) => {
    const ref = l.fadeOf?.ref;
    const fixedRef = ref?.startsWith('lx:') && stepMap.has(Number(ref.slice(3))) ? `lx:${stepMap.get(Number(ref.slice(3)))}` : ref?.startsWith('p:') && trackMap.has(Number(ref.slice(2))) ? `p:${trackMap.get(Number(ref.slice(2)))}` : ref;
    return { ...deep(l), id: stepMap.get(l.id)!, actId: actMap.get(l.actId) ?? l.actId, after: l.after != null && trackMap.has(l.after) ? trackMap.get(l.after)! : l.after, ...(l.fadeOf ? { fadeOf: { ...l.fadeOf, ref: fixedRef } } : {}) };
  });
}
const freshAct = (act: Act, lx: LxChange[], cues: Cue[], name: string, showId: number) => {
  const pieces = freshPieces(act.tracks, cues, showId), id = newId();
  const steps = freshSteps(lx, new Map([[act.id, id]]), pieces.trackMap);
  return { act: { ...act, id, name: name ?? act.name, tracks: pieces.tracks }, steps, cues: pieces.cues, oldId: act.id };
};
const copyName = (name: string, taken: string[]) => { let n = `${name} (copy)`, i = 2; while (taken.includes(n)) n = `${name} (copy ${i++})`; return n; };

// ---- paste / duplicate ----
/** A new show from a copied one, added after the others and opened. */
export function pasteShow(show: ShowState, c: Extract<Clip, { kind: 'show' }>): { show: ShowState; id: number } {
  const p = c.prod, id = newId();
  const actMap = new Map<number, number>(), trackMapAll = new Map<number, number>(), allCues: Cue[] = [];
  const acts = p.acts.map((a) => {
    const pieces = freshPieces(a.tracks, c.cues, show.activeShow), aid = newId();
    actMap.set(a.id, aid); pieces.trackMap.forEach((v, k) => trackMapAll.set(k, v)); allCues.push(...pieces.cues);
    return { ...a, id: aid, tracks: pieces.tracks };
  });
  const intervals = p.intervals ? Object.fromEntries(Object.entries(p.intervals).map(([k, v]) => [String(actMap.get(Number(k)) ?? k), { ...v, startedAt: null }])) : undefined;
  const prod: Production = { ...deep(p), id, name: copyName(p.name, (show.productions || []).map((x) => x.name)), acts, lx: freshSteps(p.lx || [], actMap, trackMapAll), intervals, deletedPieces: undefined, checklist: p.checklist?.map((x) => ({ ...x, done: false })) };
  return { show: { ...show, productions: [...(show.productions || []), prod], activeProduction: id, cues: [...(show.cues || []), ...allCues] }, id };
}
export function duplicateShow(show: ShowState, prodId: number) { const c = copyShow(show, prodId); return c && c.kind === 'show' ? pasteShow(show, c) : null; }

/** An act copied in after `afterActId` (or at the end) of a show. */
export function pasteAct(show: ShowState, prodId: number, c: Extract<Clip, { kind: 'act' }>, afterActId?: number): ShowState {
  const p = (show.productions || []).find((x) => x.id === prodId); if (!p) return show;
  const f = freshAct(c.act, c.lx, c.cues, copyName(c.act.name, p.acts.map((a) => a.name)), show.activeShow);
  const at = afterActId != null ? p.acts.findIndex((a) => a.id === afterActId) + 1 : p.acts.length;
  const acts = [...p.acts]; acts.splice(at <= 0 ? acts.length : at, 0, f.act);
  return { ...show, productions: (show.productions || []).map((x) => (x.id === prodId ? { ...x, acts, lx: [...(x.lx || []), ...f.steps] } : x)), cues: [...(show.cues || []), ...f.cues] };
}

/** A piece (with its cues and timeline) copied in after `afterTrackId` in an act (or at the end of it). */
export function pastePiece(show: ShowState, prodId: number, actId: number, c: Extract<Clip, { kind: 'piece' }>, afterTrackId?: number): { show: ShowState; id: number } {
  const pieces = freshPieces([c.track], c.cues, show.activeShow), t = pieces.tracks[0];
  const p = (show.productions || []).find((x) => x.id === prodId);
  const taken = p ? p.acts.flatMap((a) => a.tracks.map((x) => x.name)) : [];
  t.name = copyName(c.track.name, taken);
  const next = { ...show, productions: (show.productions || []).map((x) => (x.id !== prodId ? x : { ...x, acts: x.acts.map((a) => {
    if (a.id !== actId) return a;
    const tracks = [...a.tracks], at = afterTrackId != null ? tracks.findIndex((q) => q.id === afterTrackId) + 1 : tracks.length;
    tracks.splice(at <= 0 ? tracks.length : at, 0, t);
    return { ...a, tracks };
  }) })), cues: [...(show.cues || []), ...pieces.cues] };
  return { show: next, id: t.id };
}

/**
 * Cues pasted into a piece: straight after `afterCueId` (they take the next whole numbers and the cues after them move
 * up to make room), or at the end. Cue marks on the piece's timeline aren't copied — the pasted cues are in the running
 * order and can be placed on the timeline.
 */
export function pasteCues(show: ShowState, trackId: number | null, c: Extract<Clip, { kind: 'cues' }>, afterCueId?: number): { show: ShowState; ids: number[] } {
  const { numbers, bumps } = insertNumbers(show.cues || [], show.activeShow, trackId, afterCueId, c.cues.length);
  const fresh = [...c.cues].sort((a, b) => a.number - b.number).map((q, i) => ({ ...deep(q), id: newId(), showId: show.activeShow, trackId, number: numbers[i], lookId: undefined, history: undefined }));
  return { show: { ...show, cues: [...withNumbers(show.cues || [], bumps), ...fresh] }, ids: fresh.map((q) => q.id) };
}
